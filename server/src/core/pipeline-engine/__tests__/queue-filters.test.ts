import prisma from '../../../db'
import { configurationCanvasService } from '../../../module/configuration-canvas/configuration-canvas.service'
import { pipelineController } from '../pipeline.controller'

jest.mock('../../../db', () => ({ __esModule: true, default: {
  configurationCanvas: { findMany: jest.fn(), count: jest.fn() },
  deployment: { findMany: jest.fn(), count: jest.fn() },
  tag: { findMany: jest.fn() },
} }))
jest.mock('../../platform-bootstrap', () => ({}))
jest.mock('../../../module/ticketing/ticketing.service', () => ({}))
jest.mock('../../../module/configuration-history/configuration-history.service', () => ({}))
jest.mock('../../../module/logger/logger.service', () => ({ loggerService: { info: jest.fn(), error: jest.fn() } }))

const user = { id: 'reviewer', customerId: 'org' }
const query = { page: 2, limit: 10, sortBy: 'updatedAt', sortOrder: 'desc', environmentId: 'prod', search: ' Edge_10% ' } as const
const match = { contains: 'Edge\\_10\\%', mode: 'insensitive' }
const search = { OR: [{ name: match }, { toolType: match }] }
const reply = () => ({ status: jest.fn().mockReturnThis(), send: jest.fn() }) as any

describe('pipeline queue filters', () => {
  beforeEach(() => jest.clearAllMocks())

  it('scopes pending reviews to the signed-in reviewer, environment and literal search before paging', async () => {
    ;(prisma.configurationCanvas.findMany as jest.Mock).mockResolvedValue([])
    ;(prisma.configurationCanvas.count as jest.Mock).mockResolvedValue(12)
    const result = await configurationCanvasService.getAll(user.customerId, { ...query, mine: true }, user.id)
    const where = {
      customerId: 'org', status: 'PENDING_APPROVAL', ...search,
      tags: { some: { tagId: 'prod' } },
      approvals: { some: { approverId: user.id, status: 'PENDING' } },
    }
    expect(prisma.configurationCanvas.findMany).toHaveBeenCalledWith(expect.objectContaining({ where, skip: 10, take: 10 }))
    expect(prisma.configurationCanvas.count).toHaveBeenCalledWith({ where })
    expect(result.pagination.totalPages).toBe(2)
  })

  it('never falls back to all reviews if the reviewer identity is missing', async () => {
    await expect(configurationCanvasService.getAll('org', { ...query, mine: true })).rejects.toThrow('Reviewer identity required')
    expect(prisma.configurationCanvas.findMany).not.toHaveBeenCalled()
  })

  it('uses the deployment environment even if the configuration tags have changed', async () => {
    ;(prisma.deployment.findMany as jest.Mock).mockResolvedValue([])
    ;(prisma.deployment.count as jest.Mock).mockResolvedValue(13)
    await pipelineController.listDeployments({ user, query: { ...query, scope: 'failed', days: 7 } } as any, reply())
    const where = {
      customerId: 'org', status: { in: ['FAILED'] }, environmentId: 'prod',
      canvas: search, startedAt: { gte: expect.any(Date) },
    }
    expect(prisma.deployment.findMany).toHaveBeenCalledWith(expect.objectContaining({ where, skip: 10 }))
    expect(prisma.deployment.count).toHaveBeenCalledWith({ where })
  })

  it('only lists environment names and IDs belonging to this organization', async () => {
    ;(prisma.tag.findMany as jest.Mock).mockResolvedValue([])
    await pipelineController.getEnvironments({ user } as any, reply())
    expect(prisma.tag.findMany).toHaveBeenCalledWith({
      where: { customerId: 'org' }, select: { id: true, name: true }, orderBy: { name: 'asc' },
    })
  })
})
