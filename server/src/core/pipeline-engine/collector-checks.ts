import { publishObservation } from './collector-broker'
import type { PrismaClient } from '@prisma/client'
import { collectorKeys } from './drift-export'

const message = (key: string) => 'Drift collector · ' + key
export type CollectorSource = 'graph' | 'soc' | 'feed' | 'file' | 'unknown'

// Report the last individual target check. Do not expose the URL, tenant IDs, or observed values.
export async function latestCollectorChecks(db: PrismaClient, customerId: string) {
  if (!customerId) throw new Error('Missing tenant')
  const results = await Promise.all(
    collectorKeys.map(async (key) => {
      const last = await db.deploymentLog.findFirst({
        where: { deployment: { customerId }, message: message(key) },
        select: { metadata: true, timestamp: true },
        orderBy: [{ timestamp: 'desc' }, { id: 'desc' }],
      })
      if (!last) return null
      const data = last.metadata as Record<string, unknown> | null
      const source = data?.source
      const state = data?.state
      return {
        key,
        at: last.timestamp.toISOString(),
        source: source === 'graph' || source === 'soc' || source === 'feed' || source === 'file' ? source : 'unknown',
        state: state === 'changed' || state === 'matched' ? state : 'failed',
      }
    }),
  )
  return results.filter(Boolean)
}

export async function saveCollectorCheck(
  db: PrismaClient,
  customerId: string,
  deploymentId: string,
  key: string,
  source: CollectorSource,
  state: 'changed' | 'matched' | 'failed',
) {
  await db.deploymentLog.create({
    data: {
      deploymentId,
      level: state === 'failed' ? 'error' : 'info',
      message: message(key),
      metadata: { source, state },
    },
  })
  void publishObservation('target', [{ key, state }])
}
