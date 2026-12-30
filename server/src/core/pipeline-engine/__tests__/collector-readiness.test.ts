import type { PrismaClient } from '@prisma/client'
import { collectorProfile } from '../drift-collector'
import { collectorReadiness } from '../collector-readiness'

jest.mock('../drift-collector', () => ({ collectorProfile: jest.fn() }))
const profile = collectorProfile as jest.Mock
const deployment = jest.fn()
const db = {
  deployment: { findFirst: deployment },
  appConfigurationType: { findFirst: jest.fn(async () => ({ componentTypes: ['sensor'] })) },
  component: {
    findMany: jest.fn(async () => [
      { id: 'other', hostname: 'wrong', tags: [{ tagId: 'prod' }] },
      { id: 'test', hostname: 'private.invalid', tags: [{ tagId: 'stage' }] },
    ]),
  },
} as unknown as PrismaClient

beforeEach(() => {
  jest.clearAllMocks()
  deployment.mockResolvedValue(null)
})

it('requires a tenant and never counts development probes as deployments', async () => {
  await expect(collectorReadiness(db, '')).rejects.toThrow()
  const result = await collectorReadiness(db, 'tenant')
  expect(result).toHaveLength(6)
  expect(result.every((x) => x.state === 'undeployed')).toBe(true)
  for (const [query] of deployment.mock.calls) {
    expect(query.where).toMatchObject({
      customerId: 'tenant',
      status: 'SUCCEEDED',
      canvas: { customerId: 'tenant' },
    })
  }
  expect(profile).not.toHaveBeenCalled()
})

it.each(['configured', 'missing', 'invalid'])('reports %s without disclosing the profile', async (state) => {
  deployment.mockResolvedValueOnce({
    canvas: { targetComponentIds: [], targetTypes: [] },
    canvasId: 'canvas',
    environmentId: 'stage',
  })
  if (state === 'invalid') profile.mockRejectedValueOnce(new Error('private'))
  else profile.mockResolvedValueOnce(state === 'missing' ? null : { token: 'private' })
  const result = await collectorReadiness(db, 'tenant')
  expect(profile).toHaveBeenCalledTimes(1)
  expect(profile).toHaveBeenCalledWith(
    expect.objectContaining({ customerId: 'tenant', componentId: 'test', environmentId: 'stage' }),
  )
  expect(result[0]).toEqual({
    key: expect.any(String),
    state,
    targets: 1,
    profiles: state === 'configured' ? 1 : 0,
  })
  expect(JSON.stringify(result)).not.toContain('private')
})
