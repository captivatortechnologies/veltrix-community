import type { FastifyRequest, FastifyReply } from 'fastify'
import prisma from '../../db'

// Public IDs are manifest slugs. App.id is an internal UUID used by RBAC.
// Resolve both names before the permission middleware sees the request.
export const publicIdFields = {
  appId: {
    type: 'string',
    pattern: '^[a-z0-9][a-z0-9-]*$',
    description: 'Exact app manifest ID, e.g. microsoft-entra-id',
  },
  configTypeId: {
    type: 'string',
    pattern: '^[a-z0-9][a-z0-9_-]*$',
    description: 'Configuration type ID within this app, e.g. groups',
  },
}

export async function normalizeCanvasTarget(request: FastifyRequest, reply: FastifyReply) {
  const value = request.method === 'POST' ? request.body : request.query
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const input = value as Record<string, unknown>
  for (const [key, legacy] of [
    ['appId', 'toolType'],
    ['configTypeId', 'entityType'],
  ]) {
    if (!Object.prototype.hasOwnProperty.call(input, key)) continue
    if (
      typeof input[key] !== 'string' ||
      !input[key] ||
      (input[legacy] !== undefined && input[legacy] !== input[key])
    ) {
      return reply.code(400).send({ error: 'Invalid or conflicting ' + key + ' and ' + legacy })
    }
    input[legacy] = input[key]
  }
}

// Never infer a target from a display name or another tenant's installation.
// Historical toolType/entityType values can predate the app catalog.
export async function checkCanvasTarget(request: FastifyRequest, reply: FastifyReply) {
  const { appId, configTypeId, toolType, entityType } = request.body as Record<string, string>
  if (appId === undefined && configTypeId === undefined) return
  const customerId = request.user?.customerId
  if (!customerId) return reply.code(401).send({ error: 'Authentication required' })
  const active = await prisma.appInstallation.findFirst({
    where: {
      customerId,
      enabled: true,
      status: { in: ['INSTALLED', 'ENABLED'] },
      app: { appId: toolType, configTypes: { some: { configTypeId: entityType } } },
    },
    select: { id: true },
  })
  if (!active)
    return reply.code(400).send({ error: 'Use an enabled appId and one of its configuration type IDs.' })
}

export function publicCanvas<T extends { toolType: string; entityType: string }>(row: T) {
  return { ...row, appId: row.toolType, configTypeId: row.entityType }
}
