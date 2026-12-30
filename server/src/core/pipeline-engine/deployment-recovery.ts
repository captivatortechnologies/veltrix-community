import { randomUUID } from 'node:crypto'
import type { Deployment, Prisma } from '@prisma/client'
import { ACTIVE_DEPLOYMENT_STATUSES } from './deployment-statuses'

export class RecoveryConflict extends Error {}

export type Recovery = {
  version?: number
  blockedReason?: string
  newerRunId?: string
}

/** Shared by the read-only preview and the transaction that claims a recovery. */
export async function inspectRecovery(db: Prisma.TransactionClient, run: Deployment): Promise<Recovery> {
  const { id, canvasId, customerId, environmentId, historyId } = run
  const latest = await db.deployment.findFirst({
    where: { canvasId, customerId, environmentId },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  })
  if (latest && latest.id !== id) {
    return { blockedReason: 'A newer run exists in this environment.', newerRunId: latest.id }
  }

  const [history, canvas] = await Promise.all([
    db.configurationCanvasHistory.findFirst({ where: { id: historyId, canvasId }, select: { version: true } }),
    db.configurationCanvas.findFirst({
      where: { id: canvasId, customerId, toolType: run.appId },
      select: { version: true, status: true },
    }),
  ])
  const paused = run.status === 'PAUSED'
  if (!history || !canvas || canvas.version !== history.version ||
      canvas.status !== (paused ? 'DEPLOYMENT_PAUSED' : 'DEPLOYMENT_FAILED')) {
    return { blockedReason: 'The configuration or its approval status has changed. Review the current version before deploying.' }
  }
  const { version } = history
  const policy = await db.environmentPolicy.findFirst({
    where: { tagId: environmentId, customerId, appId: { in: [run.appId, ''] } },
    orderBy: { appId: 'desc' },
  })
  if (!paused && run.previousDeploymentId && policy?.autoRollbackOnError) {
    return { version, blockedReason: 'Automatic rollback is enabled. Verify the environment before starting a new deployment.' }
  }
  if (policy?.requirePreviousEnv && policy.previousEnvTagId) {
    const promoted = await db.deployment.findFirst({
      where: { customerId, canvasId, environmentId: policy.previousEnvTagId, status: 'SUCCEEDED' },
      select: { id: true },
    })
    if (!promoted) return { version, blockedReason: 'Deploy successfully to the previous environment first.' }
  }
  if (paused) {
    const last = await db.deploymentLog.findFirst({
      where: { deploymentId: id }, orderBy: { timestamp: 'desc' }, select: { message: true },
    })
    if (last?.message !== 'Deployment paused') {
      return { version, blockedReason: 'Waiting for the deployment worker to confirm the pause.' }
    }
  }
  if (run.previousDeploymentId) {
    const previous = await db.deployment.findFirst({
      where: { id: run.previousDeploymentId, canvasId, customerId, environmentId },
      select: { rolledBackAt: true },
    })
    if (!previous || previous.rolledBackAt) {
      return { version, blockedReason: 'Check the rollback result before starting a new deployment.' }
    }
  }
  return { version }
}

/** Claim once, even if a second browser confirms the same action at the same time. */
export async function claimRecovery(
  tx: Prisma.TransactionClient, run: Deployment, userId: string,
) {
  const { id, canvasId, customerId, environmentId, historyId, appId, strategy, previousDeploymentId } = run
  const { version, blockedReason } = await inspectRecovery(tx, run)
  if (blockedReason || version == null) throw new RecoveryConflict(blockedReason)
  const paused = run.status === 'PAUSED'
  const claimed = await tx.configurationCanvas.updateMany({
    where: {
      id: canvasId, customerId, version, status: paused ? 'DEPLOYMENT_PAUSED' : 'DEPLOYMENT_FAILED',
      deployments: {
        some: { id, status: run.status },
        none: { id: { not: id }, status: { in: [...ACTIVE_DEPLOYMENT_STATUSES, 'ROLLING_BACK', 'PAUSED'] } },
      },
    },
    data: { status: 'DEPLOYMENT_QUEUED' },
  })
  if (!claimed.count) throw new RecoveryConflict('Another deployment or configuration change is in progress.')
  const recoveryLogId = randomUUID()
  const log = {
    id: recoveryLogId, metadata: { requestedBy: userId },
    level: 'info',
    message: paused ? 'Resume queued' : 'Retry of run ' + id,
  }
  if (paused) {
    const changed = await tx.deployment.updateMany({
      where: { id, customerId, status: 'PAUSED' }, data: { status: 'QUEUED', startedAt: new Date() },
    })
    if (!changed.count) throw new RecoveryConflict('This deployment is no longer paused.')
    await tx.deploymentLog.create({ data: { deploymentId: id, ...log } })
    return { id, recoveryLogId }
  }
  const created = await tx.deployment.create({
    data: {
      canvasId, historyId, environmentId, customerId, appId, strategy, previousDeploymentId,
      triggeredById: userId, status: 'QUEUED', logs: { create: log },
    },
  })
  return { id: created.id, recoveryLogId }
}

// A queue timeout can occur after delivery. Cancel only a claim the worker has
// not started. A delayed delivery must never execute a cancelled resume.
export async function releaseRecovery(
  tx: Prisma.TransactionClient, run: Deployment, id: string, recoveryLogId: string,
) {
  const paused = run.status === 'PAUSED'
  const released = await tx.deployment.updateMany({
    where: { id, status: 'QUEUED', logs: { some: { id: recoveryLogId } } },
    data: paused
      ? { status: 'PAUSED', startedAt: run.startedAt }
      : { status: 'FAILED', completedAt: new Date() },
  })
  if (!released.count) return
  await tx.configurationCanvas.updateMany({
    where: { id: run.canvasId, status: 'DEPLOYMENT_QUEUED' },
    data: { status: paused ? 'DEPLOYMENT_PAUSED' : 'DEPLOYMENT_FAILED' },
  })
  if (paused) {
    await tx.deploymentLog.delete({ where: { id: recoveryLogId } })
  } else {
    await tx.deploymentLog.create({
      data: {
        deploymentId: id, level: 'error',
        message: 'Deployment failed: Could not queue the retry. Check the deployment service.',
      },
    })
  }
}
