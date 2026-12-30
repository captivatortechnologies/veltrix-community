jest.mock('../../../db', () => ({ __esModule: true, default: {} }))
jest.mock('../../../module/logger/logger.service', () => ({
  loggerService: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}))
jest.mock('../../../module/ticketing/ticketing.service', () => ({
  ticketingService: { reflectDeployStatus: jest.fn() },
}))

import { DeploymentOrchestrator } from '../deployment.orchestrator'
import { appendStep, componentPayload, rollbackPlan } from '../rollback-journal'
import { createPlatformDataApi } from '../platform-data-api'

const hosts = ['a', 'b', 'untouched'].map((id) => ({
  id,
  hostname: id,
  type: ['test'],
  port: '443',
  toolId: 'tool',
}))
const deploy = {
  deploymentId: 'current',
  customerId: 'tenant',
  canvasId: 'canvas',
  environmentId: 'qa',
  historyId: 'v2',
  configTypeId: 'policy',
  triggeredById: 'actor',
  appId: 'app',
  strategy: 'DIRECT',
}
const job = { deploymentId: 'current', reason: 'Test', automatic: true, triggeredById: 'actor' }
function fixture() {
  const row: any = {
    ...deploy,
    id: 'current',
    status: 'FAILED',
    previousDeploymentId: 'prior',
    rollbackData: null,
    canvas: { entityType: 'policy', version: 2 },
    startedAt: new Date(),
  }
  const db: any = {
    deployment: {
      findUniqueOrThrow: jest.fn(async () => ({ ...row })),
      findFirst: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update: jest.fn(async ({ data }) => Object.assign(row, data)),
    },
    configurationCanvas: { update: jest.fn() },
    deploymentLog: { create: jest.fn() },
  }
  db.$transaction = jest.fn((fn) => fn(db))
  const handlers = { deploy: jest.fn(), rollback: jest.fn().mockResolvedValue({ success: true }) }
  const enqueue = jest.fn()
  const runner: any = new DeploymentOrchestrator(db, () => handlers as any, enqueue)
  Object.assign(runner, {
    addLog: jest.fn(),
    getTargetComponents: jest.fn().mockResolvedValue(hosts),
    getCanvasSnapshot: jest.fn().mockResolvedValue({ version: 2 }),
    getPolicy: jest.fn().mockResolvedValue({ autoRollbackOnError: true }),
    buildRollbackContext: jest.fn(async (_run, component, _snapshot, payload) => ({
      component,
      rollbackData: payload,
    })),
    buildDeployContext: jest.fn().mockResolvedValue({}),
    runHealthChecks: jest.fn().mockResolvedValue({ healthy: false, score: 0 }),
    persistArtifacts: jest.fn(),
    succeedDeployment: jest.fn(),
  })
  return { db, row, runner, handlers, enqueue }
}

describe('Deployment recovery by target', () => {
  it('unwinds only touched targets, including partial writes, without undoing the last good run', async () => {
    const { db, row, runner, handlers, enqueue } = fixture()
    handlers.deploy
      .mockResolvedValueOnce({ success: true, rollbackData: { prior: 'a1' } })
      .mockResolvedValueOnce({ success: false, rollbackData: { prior: 'b1' }, message: 'Partial' })
    await expect(runner.executeDirect(deploy, handlers, hosts)).rejects.toThrow('Partial')
    expect(handlers.deploy).toHaveBeenCalledTimes(2)
    await runner.checkAutoRollback(deploy)
    expect(enqueue).toHaveBeenCalledWith(
      'pipeline-rollback',
      expect.objectContaining({ automatic: true, deploymentId: row.id }),
    )
    await runner.executeRollback(job)
    expect(handlers.rollback.mock.calls.map(([ctx]) => [ctx.component.id, ctx.rollbackData.prior])).toEqual([
      ['b', 'b1'],
      ['a', 'a1'],
    ])
    expect(row.status).toBe('ROLLED_BACK')
    expect(db.deployment.findFirst).not.toHaveBeenCalled()
    expect(db.deployment.update.mock.calls.every(([args]: any[]) => args.where.id === 'current')).toBe(true)
    await runner.executeRollback(job)
    expect(handlers.rollback).toHaveBeenCalledTimes(2)
  })

  it('blocks a direct deployment after a failed health gate and supports a first deployment undo', async () => {
    const { row, runner, handlers, enqueue } = fixture()
    row.previousDeploymentId = null
    handlers.deploy.mockResolvedValue({ success: true, rollbackData: { created: true } })
    await expect(runner.executeDirect(deploy, handlers, hosts.slice(0, 1))).rejects.toThrow(
      /health check failed/,
    )
    expect(runner.succeedDeployment).not.toHaveBeenCalled()
    await runner.checkAutoRollback(deploy)
    expect(enqueue).toHaveBeenCalledTimes(1)
    await runner.executeRollback(job)
    expect(handlers.rollback).toHaveBeenCalledTimes(1)
  })

  it('keeps canary stages in order and limits identity lookup to the current component and environment', async () => {
    const { db, row } = fixture()
    const steps = appendStep(appendStep(appendStep(null, 'a', 1), 'b', 2), 'a', 3)
    expect(rollbackPlan(steps, hosts, true).map((s) => s.payload)).toEqual([3, 2, 1])
    expect(componentPayload(steps, 'untouched')).toBeUndefined()
    expect(componentPayload(steps, 'b')).toBe(2)
    db.deployment.findFirst.mockResolvedValue({ ...row, environment: { id: 'qa' }, rollbackData: steps })
    expect(
      (await createPlatformDataApi(db, 'tenant', 'a', 'qa').getLatestDeployment('canvas'))?.rollbackData,
    ).toBe(3)
    expect(db.deployment.findFirst.mock.calls[0][0].where).toMatchObject({
      customerId: 'tenant',
      environmentId: 'qa',
    })
  })

  it('keeps different domains using the same account separate during recovery', () => {
    const domains = ['one.test', 'two.test'].map((hostname) => ({ ...hosts[0], hostname }))
    const journal = appendStep(appendStep(null, 'a', 1, 'one.test'), 'a', 2, 'two.test')
    expect(rollbackPlan(journal, domains, true).map((s) => [s.component.hostname, s.payload])).toEqual([
      ['two.test', 2],
      ['one.test', 1],
    ])
    expect(componentPayload(journal, 'a', 'one.test')).toBe(1)
    expect(componentPayload(journal, 'a')).toBeUndefined()
    expect(componentPayload(journal, 'a', 'unrelated.test')).toBeUndefined()
    expect(() => rollbackPlan(journal, domains.slice(0, 1), true)).toThrow(/no longer available/)
    expect(() => rollbackPlan(appendStep(null, 'a', 1), domains, true)).toThrow(/Ambiguous/)
  })

  it('will not apply stale or ambiguous recovery data', async () => {
    const { db, row, runner, handlers, enqueue } = fixture()
    await runner.checkAutoRollback(deploy)
    expect(enqueue).not.toHaveBeenCalled()
    row.rollbackData = appendStep(null, 'a', 1)
    db.deployment.updateMany.mockResolvedValueOnce({ count: 0 })
    await runner.executeRollback(job)
    expect(handlers.rollback).not.toHaveBeenCalled()
    expect(db.deployment.updateMany.mock.calls[0][0].where.canvas.deployments.none.environmentId).toBe('qa')
    expect(() => rollbackPlan(row.rollbackData, hosts.slice(1), true)).toThrow(/no longer available/)
    expect(() => rollbackPlan({ old: true }, hosts, false)).toThrow(/legacy/)
    expect(rollbackPlan({ old: true }, hosts.slice(0, 1), false)[0].payload).toEqual({ old: true })
  })

  it('keeps manual rollback separate and takes data from the requested deployment', async () => {
    const { row, db, handlers, runner } = fixture()
    row.status = 'QUEUED'
    db.deployment.findFirst.mockResolvedValue({
      id: 'prior',
      historyId: 'v1',
      rollbackData: appendStep(null, 'b', { value: 'old' }),
    })
    await runner.executeRollback({ ...job, automatic: false })
    expect(handlers.rollback.mock.calls[0][0]).toEqual({
      component: hosts[1],
      rollbackData: { value: 'old' },
    })
    expect(db.deployment.findFirst.mock.calls[0][0].where).toMatchObject({
      customerId: 'tenant',
      id: 'prior',
      environmentId: 'qa',
    })
  })
})

describe('Current run identity during health checks', () => {
  it.each(['Direct', 'Rolling', 'Canary', 'BlueGreen'])('isolates %s target payloads before success', async strategy => {
    const { runner, handlers } = fixture()
    delete runner.runHealthChecks
    runner.buildHealthCheckContext = jest.fn(async (_data, component) => ({ component }))
    runner.buildDeployContext = jest.fn(async (_data, component) => ({ component }))
    runner.getPolicy = jest.fn().mockResolvedValue({ canarySteps: [50, 100] })
    runner.updateDeployment = jest.fn()
    const visits: string[] = []
    const seen = new Map<string, number>()
    handlers.deploy.mockImplementation(async ({ component, currentRollbackData }) => {
      const n = seen.get(component.hostname) ?? 0
      expect(currentRollbackData).toEqual(n ? { host: component.hostname, n } : undefined)
      seen.set(component.hostname, n + 1)
      return { success: true, rollbackData: { host: component.hostname, n: n + 1 } }
    })
    const healthCheck = jest.fn(async ({ component, currentRollbackData }) => {
      expect(currentRollbackData).toEqual({ host: component.hostname, n: seen.get(component.hostname) })
      visits.push(component.hostname)
      return { healthy: true, score: 100, checks: [] }
    })
    const targets = [hosts[0], { ...hosts[0], hostname: 'second' }]
    await runner['execute' + strategy](deploy, { ...handlers, healthCheck }, targets)
    expect(visits).toEqual(strategy === 'Canary' ? ['a', 'a', 'second'] : ['a', 'second'])
    expect(runner.succeedDeployment).toHaveBeenCalledTimes(1)
  })
})
