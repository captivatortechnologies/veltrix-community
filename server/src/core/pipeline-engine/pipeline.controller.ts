import {PlanConflict} from './deployment-plan'
import { readJournal } from './rollback-journal'
import { creationRollback, canRemoveCreatedLinks, canRemoveCreatedGroups, isCreatedGroupJournal } from './first-deployment-rollback'
import { RecoveryConflict } from './deployment-recovery'
import { canvasSearch } from './queue-filters'
import { FastifyRequest, FastifyReply } from 'fastify'
import prisma from '../../db'
import { ACTIVE_DEPLOYMENT_STATUSES } from './deployment-statuses'
import { loggerService } from '../../module/logger/logger.service'
import { getPipelineService, getDriftDetector, getJobRunner } from '../platform-bootstrap'
import { DRIFT_CANVAS_QUEUE } from './drift.jobs'
import {
  DRIFT_FREQUENCIES,
  DEFAULT_DRIFT_FREQUENCY,
  TENANT_DEFAULT_SCOPE,
  isDriftFrequency,
} from './drift-schedule'
import type { DeploymentStrategy } from '../../../../shared/types/pipeline'

/**
 * Attach a lightweight `component { id, hostname }` onto drift records. The
 * DriftRecord model stores only a bare `componentId` (no relation), so the client
 * — which renders `drift.component.hostname` — would otherwise see it undefined.
 * Batched to one query regardless of record count.
 */
async function withComponents<T extends { componentId: string | null }>(
  records: T[],
): Promise<Array<T & { component: { id: string; hostname: string } | null }>> {
  const ids = [...new Set(records.map((r) => r.componentId).filter((v): v is string => Boolean(v)))]
  const byId = new Map<string, { id: string; hostname: string }>()
  if (ids.length > 0) {
    const comps = await prisma.component.findMany({
      where: { id: { in: ids } },
      select: { id: true, hostname: true },
    })
    for (const c of comps) byId.set(c.id, c)
  }
  return records.map((r) => ({
    ...r,
    component: r.componentId ? byId.get(r.componentId) ?? null : null,
  }))
}

/** Only explicitly scoped incidents belong to a configuration. */
async function driftRecordsForCanvas(customerId: string, canvasId: string) {
  const canvas = await prisma.configurationCanvas.findFirst({
    where: { id: canvasId, customerId },
    select: { toolType: true, entityType: true },
  })
  if (!canvas) return null

  const records = await prisma.driftRecord.findMany({
    where: {
      customerId,
      canvasId,
      appId: canvas.toolType,
      configTypeId: canvas.entityType,
    },
    orderBy: { detectedAt: 'desc' },
    include: { environment: { select: { id: true, name: true } } },
  })
  return withComponents(records)
}

// --- Request Types ---

interface IdParams {
  id: string
}

interface DeploymentIdParams {
  deploymentId: string
}

interface DeployBody {
  environmentId: string
  strategy?: DeploymentStrategy
}

interface RollbackBody {
  reason: string
}

interface PromoteBody {
  targetEnvironmentId: string
}

export interface DeploymentQuery {
  search?: string
  environmentId?: string
  scope: 'active' | 'failed' | 'paused'
  days?: 7
  page?: number
  limit?: number
}

interface DriftQuery {
  severity?: 'critical' | 'warning' | 'info'
  environmentId?: string
  isResolved?: boolean
  page?: number
  limit?: number
}

function listEnvironments(customerId: string) {
  return prisma.tag.findMany({
    where: { customerId },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  })
}

function recoveryHandler(action: 'retry' | 'resume') {
  return async (request: FastifyRequest<{ Params: DeploymentIdParams }>, reply: FastifyReply) => {
    const user = request.user
    if (!user?.id || !user.customerId) return reply.status(401).send({ error: 'Authentication required' })
    try {
      const deploymentId = await getPipelineService().recoverDeployment(
        request.params.deploymentId, user.customerId, user.id, action,
      )
      if (action === 'resume') return reply.send({ message: 'Deployment resumed' })
      return reply.status(201).send({ deploymentId })
    } catch (error) {
      if (error instanceof RecoveryConflict) return reply.status(409).send({ error: error.message })
      loggerService.error('Deployment recovery failed', error)
      return reply.status(500).send({ error: 'Could not confirm recovery. Refresh the run to check its status.' })
    }
  }
}

export const pipelineController = {
  getEnvironments: async (request: FastifyRequest, reply: FastifyReply) => {
    const customerId = request.user?.customerId
    if (!customerId) return reply.status(401).send({ error: 'Authentication required' })
    return reply.send(await listEnvironments(customerId))
  },

  validate: async (
    request: FastifyRequest<{ Params: IdParams }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.id) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const result = await getPipelineService().validate(request.params.id, request.user.id)
      reply.send(result)
    } catch (error) {
      loggerService.error('Error validating canvas:', error)
      if (error instanceof Error && error.message.includes('must be in DRAFT')) {
        return reply.status(400).send({
          error: error.message.endsWith('Current: DEPLOYED')
            ? 'This configuration is already deployed. Duplicate it to validate a new draft.'
            : 'This configuration changed. Only drafts and failed validations can be validated.',
        })
      }
      reply.status(500).send({ error: 'Error validating canvas' })
    }
  },

  deploy: async (
    request: FastifyRequest<{ Params: IdParams; Body: DeployBody }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.id) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const { environmentId, strategy } = request.body
      const deploymentId = await getPipelineService().deploy(
        request.params.id,
        environmentId,
        request.user.id,
        strategy,
      )

      reply.status(201).send({ deploymentId })
    } catch (error) {
      loggerService.error('Error deploying canvas:', error)
      if (error instanceof Error) {
        if (
          error.message.includes('must be APPROVED') ||
          error.message.includes('must be successfully deployed') ||
          error.message.includes('no version history')
        ) {
          return reply.status(400).send({ error: error.message })
        }
      }
      reply.status(500).send({ error: 'Error deploying canvas' })
    }
  },

  rollback: async (
    request: FastifyRequest<{ Params: DeploymentIdParams; Body: RollbackBody }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.id) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const rollbackId = await getPipelineService().rollback(
        request.params.deploymentId,
        request.user.id,
        request.body.reason,
      )

      reply.status(201).send({ deploymentId: rollbackId })
    } catch (error) {
      loggerService.error('Error rolling back deployment:', error)
      if (error instanceof Error && error.message.includes('No previous deployment')) {
        return reply.status(400).send({ error: error.message })
      }
      reply.status(500).send({ error: 'Error rolling back deployment' })
    }
  },

  pauseDeployment: async (
    request: FastifyRequest<{ Params: DeploymentIdParams }>,
    reply: FastifyReply,
  ) => {
    try {
      await getPipelineService().pauseDeployment(request.params.deploymentId)
      reply.send({ message: 'Deployment paused' })
    } catch (error) {
      loggerService.error('Error pausing deployment:', error)
      reply.status(500).send({ error: 'Error pausing deployment' })
    }
  },

  retryDeployment: recoveryHandler('retry'),
  resumeDeployment: recoveryHandler('resume'),

  promote: async (
    request: FastifyRequest<{ Params: DeploymentIdParams; Body: PromoteBody }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.id || !request.user.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const deploymentId = await getPipelineService().promote(
        request.params.deploymentId,
        request.body.targetEnvironmentId,
        request.user.id,
        request.user.customerId,
      )

      reply.status(201).send({ deploymentId })
    } catch (error) {
      loggerService.error('Error promoting deployment:', error)
      if (error instanceof PlanConflict) {
        return reply.status(400).send({ error: error.message })
      }
      reply.status(500).send({ error: 'Error promoting deployment' })
    }
  },

  getDeploymentStatus: async (
    request: FastifyRequest<{ Params: DeploymentIdParams }>,
    reply: FastifyReply,
  ) => {
    try {
      const customerId = request.user?.customerId
      if (!customerId) return reply.status(401).send({ error: 'Authentication required' })
      const deployment = await getPipelineService().getDeploymentStatus(request.params.deploymentId, customerId)
      if (!deployment) return reply.status(404).send({ error: 'Deployment not found' })
      reply.send(deployment)
    } catch (error) {
      loggerService.error('Error fetching deployment status:', error)
      reply.status(500).send({ error: 'Error fetching deployment status' })
    }
  },

  getDeployments: async (
    request: FastifyRequest<{ Params: IdParams; Querystring: { limit?: number } }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const deployments = await prisma.deployment.findMany({
        where: {
          canvasId: request.params.id,
          customerId: request.user.customerId,
        },
        orderBy: { startedAt: 'desc' },
        take: request.query.limit || 20,
        include: {
          canvas: { select: { entityType: true } },
          environment: { select: { id: true, name: true } },
          triggeredBy: { select: { id: true, name: true, email: true } },
        },
      })

      reply.send(deployments.map(run => {
        const { canvas, rollbackData, ...summary } = run
        return { ...summary, canRemoveCreatedGroups: canRemoveCreatedGroups(run), canRemoveCreatedLinks: canRemoveCreatedLinks(run), creationRollback: creationRollback(run) }
      }))
    } catch (error) {
      loggerService.error('Error fetching deployments:', error)
      reply.status(500).send({ error: 'Error fetching deployments' })
    }
  },

  listDeployments: async (
    request: FastifyRequest<{ Querystring: DeploymentQuery }>,
    reply: FastifyReply,
  ) => {
    const customerId = request.user?.customerId
    if (!customerId) return reply.status(401).send({ error: 'Authentication required' })
    const { scope, days, search, environmentId, page = 1, limit = 10 } = request.query
    const statuses = {
      active: ACTIVE_DEPLOYMENT_STATUSES,
      failed: ['FAILED'],
      paused: ['PAUSED'],
    } as const
    const where = {
      customerId,
      status: { in: [...statuses[scope]] },
      ...(environmentId && { environmentId }),
      ...(search?.trim() && { canvas: canvasSearch(search) }),
      ...(days && scope === 'failed' && { startedAt: { gte: new Date(Date.now() - days * 86400000) } }),
    }
    try {
      const [data, total] = await Promise.all([
        prisma.deployment.findMany({
          where,
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
          select: {
            id: true, canvasId: true, startedAt: true, status: true,
            canvas: { select: { name: true, toolType: true, entityType: true } },
            environment: { select: { name: true } },
          },
        }),
        prisma.deployment.count({ where }),
      ])
      return reply.send({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } })
    } catch (error) {
      loggerService.error('Error listing pipeline deployments:', error)
      return reply.status(500).send({ error: 'Could not load deployment attempts' })
    }
  },

  getPipelineSummary: async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const summary = await getPipelineService().getPipelineSummary(request.user.customerId)
      reply.send(summary)
    } catch (error) {
      loggerService.error('Error fetching pipeline summary:', error)
      reply.status(500).send({ error: 'Error fetching pipeline summary' })
    }
  },

  getDriftRecords: async (
    request: FastifyRequest<{ Querystring: DriftQuery }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const { environmentId, isResolved, severity, page = 1, limit = 20 } = request.query

      const where: Record<string, unknown> = { customerId: request.user.customerId }
      if (environmentId) where.environmentId = environmentId
      if (isResolved !== undefined) where.isResolved = isResolved

      // Count the entire status/environment scope, even when one severity is selected.
      const [records, groups] = await Promise.all([
        prisma.driftRecord.findMany({
          where: { ...where, severity },
          orderBy: [{ detectedAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
          include: {
            environment: { select: { id: true, name: true } },
          },
        }),
        prisma.driftRecord.groupBy({ by: ['severity'], where, _count: { _all: true } }),
      ])
      const counts = new Map(groups.map(g => [g.severity, g._count._all]))
      const severityCounts = {
        critical: counts.get('critical') ?? 0,
        warning: counts.get('warning') ?? 0,
        info: counts.get('info') ?? 0,
      }
      const total = severity ? severityCounts[severity] : groups.reduce((sum, g) => sum + g._count._all, 0)

      reply.send({
        severityCounts,
        data: await withComponents(records),
        pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
      })
    } catch (error) {
      loggerService.error('Error fetching drift records:', error)
      reply.status(500).send({ error: 'Error fetching drift records' })
    }
  },

  /**
   * On-demand drift detection ("Check drift now"). Runs inline (no queue) so the
   * caller gets fresh records back immediately. With an environmentId, checks that
   * environment; otherwise every environment the tenant has deployed to.
   */
  detectDrift: async (
    request: FastifyRequest<{ Body: { environmentId?: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }
      const customerId = request.user.customerId
      const environmentId = request.body?.environmentId

      if (environmentId) await getDriftDetector().detectAll(customerId, environmentId)
      else await getDriftDetector().detectForCustomer(customerId)

      const where: Record<string, unknown> = { customerId, isResolved: false }
      if (environmentId) where.environmentId = environmentId
      const [records, unresolved] = await Promise.all([
        prisma.driftRecord.findMany({
          where,
          orderBy: { detectedAt: 'desc' },
          take: 50,
          include: { environment: { select: { id: true, name: true } } },
        }),
        prisma.driftRecord.count({ where }),
      ])
      reply.send({ checked: true, unresolved, data: await withComponents(records) })
    } catch (error) {
      loggerService.error('Error running drift detection:', error)
      reply.status(500).send({ error: 'Error running drift detection' })
    }
  },

  /** Drift records for a single configuration (used by the config view modal's Drift tab). */
  getCanvasDrift: async (
    request: FastifyRequest<{ Params: { canvasId: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }
      const customerId = request.user.customerId
      const canvasId = request.params.canvasId
      const records = await driftRecordsForCanvas(customerId, canvasId)
      if (records === null) return reply.status(404).send({ error: 'Configuration not found' })
      // Surface the async check state so the client can poll "checking → done".
      const canvas = await prisma.configurationCanvas.findFirst({
        where: { id: canvasId, customerId },
        select: { driftCheckState: true, lastDriftCheckAt: true, lastDriftCheckError: true },
      })
      const deployments = await prisma.deployment.findMany({
        where: { customerId, canvasId, status: 'SUCCEEDED' },
        orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
        distinct: ['environmentId'],
        select: { lastDriftCheckAt: true, lastDriftCheckError: true },
      })
      const verified = deployments.length > 0 && deployments.every(d => d.lastDriftCheckAt && !d.lastDriftCheckError)
      const checkErrors = deployments.map(d => d.lastDriftCheckError).filter(Boolean)
      reply.send({ data: records, checkState: canvas?.driftCheckState ?? 'IDLE',
        lastDriftCheckAt: verified ? canvas?.lastDriftCheckAt ?? null : null,
        lastDriftCheckError: checkErrors.length ? checkErrors.join('; ') : canvas?.lastDriftCheckError ?? null,
      })
    } catch (error) {
      loggerService.error('Error fetching canvas drift:', error)
      reply.status(500).send({ error: 'Error fetching canvas drift' })
    }
  },

  /** On-demand drift check for a single configuration, then return its drift records. */
  checkCanvasDrift: async (
    request: FastifyRequest<{ Params: { canvasId: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }
      const customerId = request.user.customerId
      const { canvasId } = request.params
      const canvas = await prisma.configurationCanvas.findFirst({
        where: { id: canvasId, customerId },
        select: { id: true },
      })
      if (!canvas) return reply.status(404).send({ error: 'Configuration not found' })

      // Run the check ASYNCHRONOUSLY: a managed-ZTNA check hashes files over SSH
      // and can run audit searches — too slow for a synchronous request (it 504'd
      // at the gateway). Mark CHECKING, enqueue, and return immediately; the
      // client polls the drift status (checkState → IDLE) for the result.
      try {
        await prisma.configurationCanvas.update({ where: { id: canvasId }, data: { driftCheckState: 'CHECKING' } })
        await getJobRunner().enqueue(DRIFT_CANVAS_QUEUE, { customerId, canvasId })
        return reply.status(202).send({ queued: true, checkState: 'CHECKING' })
      } catch (enqueueError) {
        // No JobRunner/Redis — fall back to an inline check so the feature still
        // works in a single-process/dev setup (may be slow, but never lost).
        loggerService.warn('Drift check could not be queued; running inline:', enqueueError)
        await getDriftDetector().detectForCanvasAndFinalize(customerId, canvasId)
        const records = await driftRecordsForCanvas(customerId, canvasId)
        return reply.send({ checked: true, data: records ?? [] })
      }
    } catch (error) {
      loggerService.error('Error checking canvas drift:', error)
      reply.status(500).send({ error: 'Error checking canvas drift' })
    }
  },

  /** GET /pipeline/drift/schedule — the tenant default + per-app drift-check frequencies. */
  getDriftSchedule: async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      if (!request.user?.customerId) return reply.status(401).send({ error: 'Authentication required' })
      const rows = await prisma.driftSchedule.findMany({
        where: { customerId: request.user.customerId },
        select: { appId: true, frequency: true },
      })
      const tenantDefault = rows.find((r) => r.appId === TENANT_DEFAULT_SCOPE)?.frequency ?? DEFAULT_DRIFT_FREQUENCY
      const perApp: Record<string, string> = {}
      for (const r of rows) if (r.appId !== TENANT_DEFAULT_SCOPE) perApp[r.appId] = r.frequency
      reply.send({ tenantDefault, perApp, options: DRIFT_FREQUENCIES, defaultFrequency: DEFAULT_DRIFT_FREQUENCY })
    } catch (error) {
      loggerService.error('Error fetching drift schedule:', error)
      reply.status(500).send({ error: 'Error fetching drift schedule' })
    }
  },

  /**
   * PUT /pipeline/drift/schedule — set the tenant default (omit appId) or a
   * per-app override (set appId). frequency ∈ off | hourly | daily | weekly.
   */
  setDriftSchedule: async (
    request: FastifyRequest<{ Body: { appId?: string | null; frequency?: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) return reply.status(401).send({ error: 'Authentication required' })
      const { appId, frequency } = request.body ?? {}
      if (!isDriftFrequency(frequency)) {
        return reply.status(400).send({ error: `frequency must be one of: ${DRIFT_FREQUENCIES.join(', ')}` })
      }
      const scope = typeof appId === 'string' && appId.trim() ? appId.trim() : TENANT_DEFAULT_SCOPE
      const customerId = request.user.customerId
      await prisma.driftSchedule.upsert({
        where: { customerId_appId: { customerId, appId: scope } },
        create: { customerId, appId: scope, frequency },
        update: { frequency },
      })
      reply.send({ ok: true, scope: scope === TENANT_DEFAULT_SCOPE ? 'tenant' : scope, frequency })
    } catch (error) {
      loggerService.error('Error setting drift schedule:', error)
      reply.status(500).send({ error: 'Error setting drift schedule' })
    }
  },

  /** DELETE /pipeline/drift/schedule/:appId — clear a per-app override (revert to the tenant default). */
  clearDriftSchedule: async (
    request: FastifyRequest<{ Params: { appId: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) return reply.status(401).send({ error: 'Authentication required' })
      const appId = request.params.appId
      if (!appId || appId === TENANT_DEFAULT_SCOPE) {
        return reply.status(400).send({ error: 'A per-app appId is required (the tenant default cannot be cleared)' })
      }
      await prisma.driftSchedule.deleteMany({ where: { customerId: request.user.customerId, appId } })
      reply.send({ ok: true, appId })
    } catch (error) {
      loggerService.error('Error clearing drift schedule:', error)
      reply.status(500).send({ error: 'Error clearing drift schedule' })
    }
  },

  getEnvironmentMatrix: async (
    request: FastifyRequest,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const customerId = request.user.customerId

      const environments = await listEnvironments(customerId)

      // Get all canvases with their latest deployment per environment
      const canvases = await prisma.configurationCanvas.findMany({
        where: { customerId },
        select: {
          id: true,
          name: true,
          toolType: true,
          entityType: true,
          status: true,
          version: true,
        },
        orderBy: { updatedAt: 'desc' },
      })

      // Get latest deployment for each canvas+environment combination
      const deployments = await prisma.deployment.findMany({
        where: { customerId },
        orderBy: { startedAt: 'desc' },
        select: {
          id: true,
          canvasId: true,
          environmentId: true,
          status: true,
          strategy: true,
          healthScore: true,
          startedAt: true,
          completedAt: true,
          appId: true,
        },
      })

      // Build the matrix: for each canvas, find its latest deployment per environment
      const latestByCanvasEnv = new Map<string, typeof deployments[0]>()
      for (const d of deployments) {
        const key = `${d.canvasId}:${d.environmentId}`
        if (!latestByCanvasEnv.has(key)) {
          latestByCanvasEnv.set(key, d)
        }
      }

      const matrix = canvases.map((canvas) => ({
        canvas: {
          id: canvas.id,
          name: canvas.name,
          toolType: canvas.toolType,
          entityType: canvas.entityType,
          status: canvas.status,
          version: canvas.version,
        },
        environments: environments.map((env) => {
          const dep = latestByCanvasEnv.get(`${canvas.id}:${env.id}`)
          return {
            environmentId: env.id,
            environmentName: env.name,
            deployment: dep
              ? {
                  id: dep.id,
                  status: dep.status,
                  strategy: dep.strategy,
                  healthScore: dep.healthScore,
                  startedAt: dep.startedAt,
                  completedAt: dep.completedAt,
                }
              : null,
          }
        }),
      }))

      reply.send({ environments, matrix })
    } catch (error) {
      loggerService.error('Error fetching environment matrix:', error)
      reply.status(500).send({ error: 'Error fetching environment matrix' })
    }
  },

  resolveDrift: async (
    request: FastifyRequest<{ Params: { driftId: string }; Body: { action: string } }>,
    reply: FastifyReply,
  ) => {
    try {
      if (!request.user?.customerId) {
        return reply.status(401).send({ error: 'Authentication required' })
      }

      const where = { id: request.params.driftId, customerId: request.user.customerId }
      const action = request.body.action
      if (request.body.action === 'rolled_back') {
        const tenantId = request.user.customerId
        const operatorId = request.user.id
        const resolved = await prisma.$transaction(async tx => {
          const incident = await tx.driftRecord.findFirst({
            where: { id: request.params.driftId, customerId: tenantId, isResolved: false },
          })
          if (!incident?.canvasId || !incident.componentId || incident.configTypeId !== 'groups') return null
          const scope = { customerId: tenantId, canvasId: incident.canvasId, environmentId: incident.environmentId }
          const latest = await tx.deployment.findFirst({
            where: scope, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
          })
          if (!latest?.previousDeploymentId || latest.status !== 'ROLLED_BACK' || !latest.completedAt ||
              latest.startedAt < incident.detectedAt) return null
          const source = await tx.deployment.findFirst({
            where: { ...scope, id: latest.previousDeploymentId, status: 'ROLLED_BACK', appId: incident.appId },
            include: { canvas: { select: { entityType: true } } },
          })
          if (!source?.completedAt || source.completedAt > incident.detectedAt ||
              !isCreatedGroupJournal(source) || !readJournal(source.rollbackData)?.steps.some(step => step.componentId === incident.componentId)) return null
          const resolvedAt = new Date()
          const changed = await tx.driftRecord.updateMany({
            where: { id: incident.id, customerId: tenantId, isResolved: false, detectedAt: incident.detectedAt },
            data: { isResolved: true, resolvedAt, resolvedById: operatorId, resolvedAction: 'rolled_back' },
          })
          if (!changed.count) return null
          return tx.driftRecord.findUnique({ where: { id: incident.id } })
        }, { isolationLevel: 'Serializable' })
        if (!resolved) return reply.status(409).send({ error: 'No matching completed first-deployment rollback. Refresh and check the deployment history.' })
        return reply.send(resolved)
      }
      if (action === 'redeployed') {
        const incident = await prisma.driftRecord.findUnique({ where })
        if (!incident) return reply.status(404).send({ error: 'Drift record not found' })
        if (!incident.canvasId) return reply.status(409).send({ error: 'This incident has no verified configuration. Run a fresh drift check.' })
        try {
          await getDriftDetector().verifyIncident(request.user.customerId, incident.canvasId, incident.environmentId)
        } catch {
          return reply.status(409).send({ error: 'Could not verify the correction. Check drift again.' })
        }
        const verified = await prisma.driftRecord.findUnique({ where })
        if (!verified?.isResolved || verified.resolvedAction !== 'drift_cleared') {
          return reply.status(409).send({ error: 'Drift is still present. Review the latest check.' })
        }
        return reply.send(verified)
      }
      // Record an acknowledgment without reopening or closing an incident.
      await prisma.driftRecord.updateMany({
        where: { ...where, isResolved: false },
        data: action === 'acknowledged'
          ? { resolvedAction: action }
          : { isResolved: true, resolvedAt: new Date(), resolvedAction: action },
      })
      const record = await prisma.driftRecord.findUnique({ where })
      if (!record) return reply.status(404).send({ error: 'Drift record not found' })
      reply.send(record)
    } catch (error) {
      loggerService.error('Error resolving drift record:', error)
      reply.status(500).send({ error: 'Error resolving drift record' })
    }
  },
}
