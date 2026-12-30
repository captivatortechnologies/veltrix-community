// ========================================================================
// Platform Data API
//
// Tenant-scoped, read-only data access handed to app pipeline handlers
// as `ctx.platform`. This is the supported boundary between apps and
// platform data: apps must never import the platform's Prisma client.
// Keep this surface narrow — every addition becomes a public app contract.
// ========================================================================

import { PrismaClient, DeploymentStatus } from '@prisma/client'
import type { PlatformDataApi, DeploymentSummary, ComponentRef } from './types'

import { componentPayload } from './rollback-journal'

export function createPlatformDataApi(db: PrismaClient, customerId: string, componentId?: string, environmentId?: string, hostname?: string): PlatformDataApi {
  return {
    async getLatestDeployment(
      canvasId: string,
      opts?: { status?: string },
    ): Promise<DeploymentSummary | null> {
      const deployment = await db.deployment.findFirst({
        where: {
          canvasId,
          customerId,
          ...(environmentId ? { environmentId } : {}),
          ...(opts?.status ? { status: opts.status as DeploymentStatus } : {}),
        },
        orderBy: { completedAt: 'desc' },
        include: {
          environment: { select: { id: true, name: true } },
        },
      })

      if (!deployment) return null

      return {
        id: deployment.id,
        canvasId: deployment.canvasId,
        status: deployment.status,
        healthScore: deployment.healthScore,
        startedAt: deployment.startedAt.toISOString(),
        completedAt: deployment.completedAt?.toISOString() ?? null,
        environment: { id: deployment.environment.id, name: deployment.environment.name },
        // The app's own rollback/identity payload from that deploy, so a handler
        // can read the external ids it assigned per item and match by id next time.
        rollbackData: componentPayload(deployment.rollbackData, componentId, hostname),
      }
    },

    async listComponents(filter?: { types?: string[] }): Promise<ComponentRef[]> {
      const components = await db.component.findMany({
        where: {
          customerId,
          ...(filter?.types?.length ? { type: { hasSome: filter.types } } : {}),
        },
        select: { id: true, hostname: true, port: true, type: true, toolId: true },
      })

      return components
    },
  }
}
