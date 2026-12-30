import { connect } from 'amqplib'
import { EventEmitter } from 'node:events'
import { brokerStatus, closeBroker, publishObservation } from '../collector-broker'
import { collectorRuntime, runCollectorDiagnostics } from '../collector-runtime'
import { compareDriftExport } from '../drift-export'

jest.mock('amqplib', () => ({ connect: jest.fn() }))
jest.mock('../drift-export', () => ({
  collectorKeys: ['security-onion/soc-users', 'security-onion/zeek-config'],
  compareDriftExport: jest.fn(),
}))

const env = process.env
const broker = connect as jest.Mock
const compare = compareDriftExport as jest.Mock
function fakeChannel() {
  const sendToQueue = jest.fn((_queue, _body, _opts, callback) => callback(null))
  const channel = Object.assign(new EventEmitter(), { assertQueue: jest.fn(), sendToQueue })
  const conn = Object.assign(new EventEmitter(), { createConfirmChannel: async () => channel, close: async () => {} })
  broker.mockResolvedValue(conn)
  return channel
}
beforeEach(() => {
  process.env = { ...env, VELTRIX_COLLECTOR_AMQP_URL: 'amqp://test.invalid' }
  jest.clearAllMocks()
})
afterEach(() => {
  closeBroker()
  process.env = env
  jest.useRealTimers()
})

it('keeps the broker optional', async () => {
  delete process.env.VELTRIX_COLLECTOR_AMQP_URL
  await publishObservation('heartbeat', [])
  expect(broker).not.toHaveBeenCalled()
  expect(brokerStatus().state).toBe('off')
})
it('confirms a bounded queue, excludes target details, and expires old confirmations', async () => {
  jest.useFakeTimers()
  const channel = fakeChannel()
  const result = { key: 'security-onion/soc-users', state: 'matched' as const, token: 'private', customerId: 'private' }
  await publishObservation('target', [result])
  expect(channel.assertQueue).toHaveBeenCalledWith('veltrix.drift.observations', expect.objectContaining({ durable: true }))
  expect(JSON.parse(channel.sendToQueue.mock.calls[0][1].toString()).checks).toEqual([{ key: result.key, state: 'matched' }])
  expect(brokerStatus().state).toBe('confirmed')
  jest.advanceTimersByTime(126000)
  expect(brokerStatus().state).toBe('stale')
})
it('recovers after broker failure and notices disconnects', async () => {
  broker.mockRejectedValueOnce(new Error('offline'))
  await publishObservation('target', [])
  expect(brokerStatus().state).toBe('unavailable')
  const channel = fakeChannel()
  await publishObservation('heartbeat', [])
  expect(brokerStatus().state).toBe('confirmed')
  channel.emit('close')
  expect(brokerStatus().state).toBe('unavailable')
})
it('isolates synthetic failures and never runs lab profiles in production', async () => {
  fakeChannel()
  process.env.VELTRIX_COLLECTOR_LAB = 'true'
  process.env.NODE_ENV = 'production'
  await runCollectorDiagnostics()
  expect(compare).not.toHaveBeenCalled()
  expect(collectorRuntime().lab).toEqual([])
  process.env.NODE_ENV = 'development'
  compare.mockResolvedValueOnce([{}]).mockRejectedValueOnce(new Error('offline'))
  await runCollectorDiagnostics()
  expect(collectorRuntime().lab.map((p) => p.state)).toEqual(['changed', 'failed'])
  expect(compare.mock.calls[0][0].customerId).toBe('localdemo')
})
