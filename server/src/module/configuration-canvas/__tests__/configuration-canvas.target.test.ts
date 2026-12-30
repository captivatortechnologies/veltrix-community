import Fastify from 'fastify'
import prisma from '../../../db'
import {
  normalizeCanvasTarget,
  publicIdFields,
  checkCanvasTarget,
  publicCanvas,
} from '../configuration-canvas.target'

jest.mock('../../../db', () => ({ __esModule: true, default: { appInstallation: { findFirst: jest.fn() } } }))
const find = prisma.appInstallation.findFirst as jest.Mock
const target = { appId: 'microsoft-entra-id', configTypeId: 'groups' }
const legacy = { toolType: target.appId, entityType: target.configTypeId }
const server = Fastify()
const seen = jest.fn()
server.post(
  '/',
  {
    schema: {
      body: {
        type: 'object',
        required: ['toolType', 'entityType'],
        properties: { ...publicIdFields, toolType: { type: 'string' }, entityType: { type: 'string' } },
      },
    },
    preValidation: normalizeCanvasTarget,
    preHandler: [
      async (request) => {
        Object.assign(request, { user: { customerId: 'tenant-1' } })
        seen((request.body as typeof legacy).toolType)
      },
      checkCanvasTarget,
    ],
  },
  async (request) => publicCanvas(request.body as typeof legacy),
)
server.get('/', { preValidation: normalizeCanvasTarget }, async (request) => request.query)
beforeEach(() => {
  jest.clearAllMocks()
  find.mockResolvedValue({ id: 'installation' })
})
afterAll(() => server.close())
test('resolves the exact slug before RBAC and checks the tenant installation and type', async () => {
  const response = await server.inject({ method: 'POST', url: '/', payload: target })
  expect(response.statusCode).toBe(200)
  expect(response.json()).toEqual({ ...target, ...legacy })
  expect(seen).toHaveBeenCalledWith(target.appId)
  expect(find).toHaveBeenCalledWith(
    expect.objectContaining({
      where: expect.objectContaining({
        customerId: 'tenant-1',
        enabled: true,
        app: { appId: target.appId, configTypes: { some: { configTypeId: target.configTypeId } } },
      }),
    }),
  )
})
test('rejects unknown or disabled target without creating a draft', async () => {
  find.mockResolvedValueOnce(null)
  expect((await server.inject({ method: 'POST', url: '/', payload: target })).statusCode).toBe(400)
})
test('rejects conflicting aliases and display names', async () => {
  for (const payload of [
    { ...target, toolType: 'other' },
    { ...target, entityType: 'other' },
    { ...target, appId: 'Microsoft Entra ID' },
  ]) {
    expect((await server.inject({ method: 'POST', url: '/', payload })).statusCode).toBe(400)
  }
  expect(find).not.toHaveBeenCalled()
})
test('legacy requests are still readable and filters resolve exactly', async () => {
  expect((await server.inject({ method: 'POST', url: '/', payload: legacy })).json()).toEqual({
    ...target,
    ...legacy,
  })
  expect((await server.inject({ method: 'GET', url: '/', query: target })).json()).toEqual({
    ...target,
    ...legacy,
  })
  expect(
    (await server.inject({ method: 'GET', url: '/', query: { ...target, entityType: 'other' } })).statusCode,
  ).toBe(400)
})
