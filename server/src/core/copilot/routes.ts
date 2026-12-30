import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import db from '../../db'
import { ensureAdmin, verifyToken } from '../../middlewares/authMiddleware'
import { ensureCanvasPermission } from '../../module/configuration-canvas/configuration-canvas.auth'
import { decrypt } from '../../utils/encryption'
import { community } from './edition'
import { context } from './context'
import { answer, instruction, outputLimit } from './provider'
import {
  connection,
  displayPolicy,
  isUnconfigured,
  month,
  orgInput,
  readOrg,
  readPolicy,
  reserve,
  saveOrg,
  settle,
  usage,
} from './settings'

const promptInput = z
  .object({
    expectedModel: z.string().max(140),
    expectedVendor: z.string().max(24),
    entryId: z.string().uuid().optional(),
    question: z.string().trim().min(1).max(1200),
    previousQuestions: z.array(z.string().max(1200)).max(3).optional(),
  })
  .strict()

export function registerCopilot(
  server: FastifyInstance,
  throttle: import('fastify').preHandlerAsyncHookHandler,
) {
  const manage = [verifyToken, ensureAdmin]
  server.get('/copilot/settings', { preHandler: manage }, async (req, reply) => {
    const id = req.user?.customerId
    if (!id) return reply.code(403).send()
    const { key, ...org } = await readOrg(id)
    const managed = community ? null : await readPolicy()
    const apps = await db.appInstallation.findMany({
      where: { customerId: id, enabled: true },
      select: { app: { select: { appId: true, name: true } } },
    })
    return {
      org: { ...org, configured: !!key },
      apps: apps.map((row) => row.app),
      community,
      policy: managed && !isUnconfigured(managed) ? displayPolicy(managed) : null,
      used: community ? 0 : await usage(id),
    }
  })
  server.put('/copilot/settings', { preHandler: manage }, async (req, reply) => {
    const id = req.user?.customerId
    if (!id) return reply.code(403).send()
    const body = orgInput.safeParse(req.body)
    if (!body.success || !(await saveOrg(id, body.data))) {
      return reply
        .code(400)
        .send({ error: 'Choose an available model, valid credentials and at least one app.' })
    }
    return { saved: true }
  })
  const preHandler = [verifyToken, ensureCanvasPermission('read'), throttle]
  type Canvas = { Params: { id: string } }
  server.get<Canvas>('/copilot/:id/context', { preHandler }, async (req, reply) => {
    const id = req.user!.customerId!
    const query = promptInput.pick({ entryId: true }).safeParse(req.query)
    if (!query.success) return reply.code(400).send({ error: 'Invalid history selection.' })
    const org = await readOrg(id)
    const info = await context(id, req.params.id, query.data.entryId)
    if (!info) return reply.code(404).send({ error: 'This version or app is unavailable.' })
    const active = connection(org, await readPolicy(), info.app)
    return { info, model: active?.model, vendor: active?.vendor }
  })

  server.post<Canvas>('/copilot/:id/ask', { preHandler }, async (req, reply) => {
    const id = req.user!.customerId!
    const body = promptInput.safeParse(req.body)
    if (!body.success)
      return reply.code(400).send({ error: 'Check the question and history selection.' })
    const { question, previousQuestions, entryId } = body.data
    const info = await context(id, req.params.id, entryId)
    if (!info) return reply.code(404).send({ error: 'Configuration or version unavailable.' })
    const policy = await readPolicy()
    const active = connection(await readOrg(id), policy, info.app)
    if (!active)
      return reply.code(403).send({ error: 'AI is unavailable for this app. Check Settings → AI.' })
    if (body.data.expectedModel !== active.model || body.data.expectedVendor !== active.vendor) {
      return reply
        .code(409)
        .send({ error: 'The model changed. Reopen Copilot to review the new destination.' })
    }
    const prompt = JSON.stringify({ evidence: info, previousQuestions, question })
    let key: string
    try {
      key = decrypt(active.key)
    } catch {
      return reply
        .code(502)
        .send({ error: 'Could not open the saved provider key. Contact your administrator.' })
    }
    const period = month()
    const hold = Buffer.byteLength(prompt + instruction) + outputLimit + 256
    if (active.included && !(await reserve(id, period, hold, policy.limit))) {
      return reply.code(429).send({
        error:
          'Not enough included tokens for this request. Use an organization key or wait for the monthly reset.',
      })
    }
    let result
    try {
      result = await answer({ ...active, key }, prompt)
    } catch {
      if (active.included) await settle(id, period, hold, 0)
      return reply
        .code(502)
        .send({ error: 'Could not get an answer. Check provider access, model and key.' })
    }
    if (active.included && result.tokens !== null) await settle(id, period, hold, result.tokens)
    return result
  })
}
