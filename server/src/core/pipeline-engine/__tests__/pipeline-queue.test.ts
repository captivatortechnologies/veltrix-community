import prisma from '../../../db'
import { pipelineController } from '../pipeline.controller'
import { ACTIVE_DEPLOYMENT_STATUSES } from '../deployment-statuses'

jest.mock('../../../db', () => ({ __esModule: true, default: {
  deployment: { findMany: jest.fn(), count: jest.fn() },
  driftRecord: { findMany: jest.fn(), groupBy: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn() },
} }))
jest.mock('../../platform-bootstrap', () => ({}))
jest.mock('../drift.jobs', () => ({}))
jest.mock('../../../module/logger/logger.service', () => ({ loggerService: { error: jest.fn() } }))

const db = prisma as unknown as Record<string, Record<string, jest.Mock>>
const user = { id: 'operator', customerId: 'org' }
function response() {
  return { status: jest.fn().mockReturnThis(), send: jest.fn() } as any
}

describe('pipeline dashboard', () => {
  beforeEach(() => { jest.clearAllMocks() })

  it.each([
    ['active', [...ACTIVE_DEPLOYMENT_STATUSES]],
    ['failed', ['FAILED']],
    ['paused', ['PAUSED']],
  ])('pages %s runs within one organization', async (scope, statuses) => {
    db.deployment.findMany.mockResolvedValue([])
    db.deployment.count.mockResolvedValue(14)
    const reply = response()
    await pipelineController.listDeployments({ user, query: { scope, page: 2 } } as any, reply)
    const where = { customerId: 'org', status: { in: statuses } }
    expect(db.deployment.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where, skip: 10, take: 10, orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    }))
    expect(db.deployment.count).toHaveBeenCalledWith({ where })
    expect(reply.send).toHaveBeenCalledWith({ data: [], pagination: { page: 2, limit: 10, total: 14, totalPages: 2 } })
  })

  it('applies the seven-day cutoff to both failed-run queries', async () => {
    await pipelineController.listDeployments({ user, query: { scope: 'failed', days: 7 } } as any, response())
    const { where } = db.deployment.findMany.mock.calls[0][0]
    expect(where.startedAt.gte).toBeInstanceOf(Date)
    expect(db.deployment.count).toHaveBeenCalledWith({ where })
  })

  it('filters incidents before paging and counts all severities in the same status scope', async () => {
    db.driftRecord.findMany.mockResolvedValue([])
    db.driftRecord.groupBy.mockResolvedValue([
      { severity: 'critical', _count: { _all: 21 } }, { severity: 'warning', _count: { _all: 9 } },
    ])
    const reply = response()
    await pipelineController.getDriftRecords({ user, query: { page: 2, severity: 'critical', isResolved: false } } as any, reply)
    const where = { customerId: 'org', isResolved: false }
    expect(db.driftRecord.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { ...where, severity: 'critical' }, skip: 20 }))
    expect(db.driftRecord.groupBy).toHaveBeenCalledWith(expect.objectContaining({ where }))
    expect(reply.send).toHaveBeenCalledWith({
      data: [], severityCounts: { critical: 21, warning: 9, info: 0 },
      pagination: { page: 2, limit: 20, total: 21, totalPages: 2 },
    })
  })

  it('acknowledges only open incidents without marking them resolved', async () => {
    const reply = response()
    const record = { id: 'incident', isResolved: false, resolvedAction: 'acknowledged' }
    db.driftRecord.findUnique.mockResolvedValue(record)
    await pipelineController.resolveDrift({ user, params: { driftId: record.id }, body: { action: 'acknowledged' } } as any, reply)
    expect(db.driftRecord.updateMany).toHaveBeenCalledWith({
      where: { customerId: 'org', id: record.id, isResolved: false }, data: { resolvedAction: 'acknowledged' },
    })
    expect(reply.send).toHaveBeenCalledWith(record)
  })
})
