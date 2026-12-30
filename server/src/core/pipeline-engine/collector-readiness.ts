import type { PrismaClient } from '@prisma/client'
import { collectorKeys } from './drift-export'
import { collectorProfile } from './drift-collector'
import { narrowToEnvironment } from './environment-scope'

// Inspect the latest successful deployment per type, without calling a vendor or changing incidents.
export async function collectorReadiness(db: PrismaClient, customerId: string) {
  if (!customerId) throw new Error('Missing tenant')
  return Promise.all(
    collectorKeys.map(async (key) => {
      const [appId, configTypeId] = key.split('/')
      const deployment = await db.deployment.findFirst({
        where: { customerId, appId, status: 'SUCCEEDED', canvas: { customerId, entityType: configTypeId } },
        orderBy: [{ completedAt: 'desc' }, { id: 'desc' }],
        select: { canvasId: true, environmentId: true },
      })
      if (!deployment) return { key, state: 'undeployed', targets: 0, profiles: 0 }
      const { canvasId, environmentId } = deployment
      const config = await db.appConfigurationType.findFirst({
        where: { app: { appId }, configTypeId },
        select: { componentTypes: true },
      })
      if (!config) return { key, state: 'unregistered', targets: 0, profiles: 0 }
      const types = config.componentTypes
      const found = await db.component.findMany({
        where: { customerId, ...(types.length ? { type: { hasSome: types } } : {}) },
        select: { id: true, hostname: true, tags: { select: { tagId: true } } },
      })
      const targets = narrowToEnvironment(found, environmentId)
      let profiles = 0
      let invalid = false
      for (const component of targets) {
        try {
          const profile = await collectorProfile({
            customerId,
            appId,
            configTypeId,
            environmentId,
            canvasId,
            componentId: component.id,
            targetHostname: component.hostname,
          })
          if (profile) profiles++
        } catch {
          invalid = true
        }
      }
      const state = !targets.length
        ? 'noTarget'
        : invalid
          ? 'invalid'
          : profiles === targets.length
            ? 'configured'
            : 'missing'
      return { key, state, targets: targets.length, profiles }
    }),
  )
}
