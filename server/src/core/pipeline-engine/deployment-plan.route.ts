import { compareOktaOrgs, OrgCheckError } from './okta-org-check'
import { resolveAppCredential } from '../../module/okta-connector/renewal'
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify'
import prisma from '../../db'
import { hasAppPermission } from '../app-engine/app-route-registrar'
import { verifyAuthOrApiKey } from '../../middlewares/apiKeyMiddleware'
import { hasPermission } from '../../middlewares/authMiddleware'
import {
  ensureDeploymentOwnership,
  tenantPipelineRateLimit,
} from '../../middlewares/tenant-ownership.middleware'
import { reviewPlan, reviewPromotion, PlanConflict, type Pin } from './deployment-plan'

async function authorize(req: FastifyRequest, reply: FastifyReply, appId: string) {
  const customerId = req.user?.customerId
  if (!customerId || !req.user?.id) return reply.code(401).send({ error: 'Authentication required' })
  const installation = await prisma.appInstallation.findFirst({
    where: { customerId, app: { appId }, enabled: true },
    select: { appId: true },
  })
  if (!installation) return reply.code(404).send({ error: 'App unavailable.' })
  await hasAppPermission(installation.appId, 'configuration-canvas', 'write')(req, reply)
}
export async function authorizePromotion(req: FastifyRequest, reply: FastifyReply) {
  const { deploymentId } = req.params as { deploymentId: string }
  if (!req.user?.customerId) return reply.code(401).send({ error: 'Authentication required' })
  const source = await prisma.deployment.findFirst({
    where: { id: deploymentId, customerId: req.user.customerId },
    select: { appId: true },
  })
  if (!source) return reply.code(404).send({ error: 'Deployment unavailable.' })
  await authorize(req, reply, source.appId)
}
const uuid = { type: 'string', format: 'uuid' }
export function registerPlans(fastify: FastifyInstance) {
  const gates = [verifyAuthOrApiKey, hasPermission('configuration-canvas', 'write')]
  fastify.get<{ Querystring: { source: string; target: string } }>(
    '/okta/organization-check',
    {
      preHandler: [...gates, hasPermission('credential', 'read'), tenantPipelineRateLimit(30)],
      schema: {
        querystring: {
          type: 'object',
          required: ['source', 'target'],
          properties: { source: uuid, target: uuid },
        },
      },
    },
    async (req, reply) => {
      await authorize(req, reply, 'okta-identity')
      if (reply.sent) return
      try {
        const { source, target } = req.query
        const pair = await compareOktaOrgs(
          prisma,
          req.user!.customerId!,
          source,
          target,
          resolveAppCredential,
        )
        reply.header('Cache-Control', 'no-store')
        return { shared: pair.shared, verified: pair.verified }
      } catch (err) {
        return reply.code(409).send({
          error: err instanceof OrgCheckError ? err.message : 'Could not verify the Okta organizations.',
        })
      }
    },
  )
  fastify.post<{ Body: { appId: string; environmentId: string; steps: Pin[] } }>(
    '/plans',
    {
      preHandler: [...gates, tenantPipelineRateLimit(30)],
      schema: {
        body: {
          type: 'object',
          required: ['appId', 'environmentId', 'steps'],
          properties: {
            appId: { type: 'string', minLength: 1, maxLength: 150 },
            environmentId: uuid,
            steps: {
              type: 'array',
              minItems: 1,
              maxItems: 50,
              items: {
                type: 'object',
                required: ['id', 'version'],
                properties: { id: uuid, version: { type: 'integer', minimum: 1 }, deploymentId: uuid },
              },
            },
          },
        },
      },
    },
    async (req, reply) => {
      const { appId, environmentId, steps } = req.body
      await authorize(req, reply, appId)
      if (reply.sent) return
      const plan = {
        appId,
        environmentId,
        customerId: req.user!.customerId!,
        userId: req.user!.id,
        steps: steps.map(({ id, version, deploymentId }) => ({ id, version, deploymentId })),
      }
      try {
        await reviewPlan(prisma, plan)
      } catch (e) {
        if (e instanceof PlanConflict) return reply.code(409).send({ error: e.message })
        throw e
      }
      const { getJobRunner } = await import('../platform-bootstrap')
      const id = await getJobRunner().enqueuePlan(plan)
      return reply.code(202).send({ id })
    },
  )
  fastify.get<{ Params: { id: string }; Querystring: { appId?: string; environmentId?: string } }>(
    '/plans/:id',
    {
      preHandler: gates,
      schema: {
        params: {
          type: 'object',
          required: ['id'],
          properties: { id: { type: 'string', pattern: '^[0-9]{1,20}$' } },
        },
      },
    },
    async (req, reply) => {
      const { getJobRunner } = await import('../platform-bootstrap')
      const job = await getJobRunner().getPlan(req.params.id)
      if (
        !job ||
        !req.user?.customerId ||
        job.data.customerId !== req.user.customerId ||
        job.data.userId !== req.user.id ||
        (req.query.appId !== undefined && req.query.appId !== job.data.appId) ||
        (req.query.environmentId !== undefined && req.query.environmentId !== job.data.environmentId)
      )
        return reply.code(404).send({ error: 'Plan unavailable.' })
      await authorize(req, reply, job.data.appId)
      if (reply.sent) return
      const progress = typeof job.progress === 'object' ? job.progress : { state: 'Queued', outcomes: [] }
      if (await job.isFailed())
        return {
          ...progress,
          state: 'Review required',
          note: 'Worker stopped. Check deployment history before continuing.',
        }
      return progress
    },
  )
  fastify.get<{ Params: { deploymentId: string }; Querystring: { targetEnvironmentId: string } }>(
    '/deployments/:deploymentId/promotion-check',
    {
      preHandler: [...gates, ensureDeploymentOwnership, authorizePromotion],
      schema: {
        params: { type: 'object', required: ['deploymentId'], properties: { deploymentId: uuid } },
        querystring: {
          type: 'object',
          required: ['targetEnvironmentId'],
          properties: { targetEnvironmentId: uuid },
        },
      },
    },
    async (req, reply) => {
      try {
        return await reviewPromotion(
          prisma,
          req.user!.customerId!,
          req.params.deploymentId,
          req.query.targetEnvironmentId,
          resolveAppCredential,
        )
      } catch (e) {
        if (e instanceof PlanConflict) return reply.code(409).send({ error: e.message })
        throw e
      }
    },
  )
}
