import type { Deployment, Prisma } from '@prisma/client'
import { claimRecovery, inspectRecovery, RecoveryConflict, releaseRecovery } from '../deployment-recovery'

const failed = {
  id: 'run', customerId: 'org', appId: 'app', canvasId: 'cfg', historyId: 'v4',
  environmentId: 'prod', strategy: 'ROLLING', status: 'FAILED', startedAt: new Date(),
} as Deployment
const paused = { ...failed, status: 'PAUSED' } as Deployment

function fixture(run: Deployment = failed) {
  const db = {
    deployment: {
      findFirst: jest.fn().mockResolvedValue({ id: run.id }),
      create: jest.fn().mockResolvedValue({ id: 'next' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    configurationCanvas: {
      findFirst: jest.fn().mockResolvedValue({ version: 4, status: 'DEPLOYMENT_' + run.status }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    configurationCanvasHistory: { findFirst: jest.fn().mockResolvedValue({ version: 4 }) },
    environmentPolicy: { findFirst: jest.fn().mockResolvedValue(null) },
    deploymentLog: { findFirst: jest.fn(), create: jest.fn(), delete: jest.fn() },
  }
  const tx = db as unknown as Prisma.TransactionClient
  return { db, tx, claim: () => claimRecovery(tx, run, 'operator') }
}

describe('deployment recovery', () => {
  it('creates a new run pinned to the source version, strategy and environment', async () => {
    const { db, claim } = fixture()
    const result = await claim()
    expect(result.id).toBe('next')
    expect(db.deployment.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      historyId: 'v4', environmentId: 'prod', customerId: 'org', canvasId: 'cfg',
      triggeredById: 'operator', strategy: 'ROLLING', status: 'QUEUED',
    }) })
  })

  it('directs the operator to a more recent attempt', async () => {
    const { db, tx, claim } = fixture()
    db.deployment.findFirst.mockResolvedValue({ id: 'newer' })
    expect(await inspectRecovery(tx, failed)).toMatchObject({ newerRunId: 'newer' })
    await expect(claim()).rejects.toThrow(RecoveryConflict)
    expect(db.deployment.create).not.toHaveBeenCalled()
  })

  it('blocks changed versions and concurrent claims', async () => {
    const { db, claim } = fixture()
    db.configurationCanvasHistory.findFirst.mockResolvedValueOnce({ version: 3 })
    await expect(claim()).rejects.toThrow(/changed/)
    db.configurationCanvas.updateMany.mockResolvedValueOnce({ count: 0 })
    await expect(claim()).rejects.toThrow(/in progress/)
    expect(db.deployment.create).not.toHaveBeenCalled()
  })

  it('respects rollback and promotion policies', async () => {
    const { db, claim } = fixture({ ...failed, previousDeploymentId: 'previous' })
    db.environmentPolicy.findFirst.mockResolvedValueOnce({ autoRollbackOnError: true })
    await expect(claim()).rejects.toThrow(/rollback/)
    db.environmentPolicy.findFirst.mockResolvedValueOnce({ requirePreviousEnv: true, previousEnvTagId: 'test' })
    db.deployment.findFirst.mockResolvedValueOnce({ id: 'run' }).mockResolvedValueOnce(null)
    await expect(claim()).rejects.toThrow(/previous environment/)
  })

  it('resumes the same run only after the worker acknowledges the pause', async () => {
    const { db, claim } = fixture(paused)
    await expect(claim()).rejects.toThrow(/worker/)
    db.deploymentLog.findFirst.mockResolvedValue({ message: 'Deployment paused' })
    expect((await claim()).id).toBe('run')
    expect(db.deployment.create).not.toHaveBeenCalled()
  })

  it('restores the pause on queue failure without undoing work already claimed', async () => {
    const { db, tx } = fixture(paused)
    db.deployment.updateMany.mockResolvedValueOnce({ count: 0 })
    await releaseRecovery(tx, paused, 'run', 'log')
    expect(db.configurationCanvas.updateMany).not.toHaveBeenCalled()
    await releaseRecovery(tx, paused, 'run', 'log')
    expect(db.deploymentLog.delete).toHaveBeenCalledWith({ where: { id: 'log' } })
    expect(db.configurationCanvas.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { status: 'DEPLOYMENT_PAUSED' },
    }))
  })

  it('records a failed queue submission against the new attempt', async () => {
    const { db, tx } = fixture()
    await releaseRecovery(tx, failed, 'next', 'log')
    expect(db.deploymentLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      deploymentId: 'next', level: 'error',
    }) })
  })
})
