// The job runner must carry every credential the REDIS_URL holds into the
// BullMQ connection options; a host/port-only translation silently fails
// against any Redis with requirepass.

jest.mock('bullmq', () => ({ Queue: jest.fn(), Worker: jest.fn() }))

import { redisConnectionFromUrl } from '../index'

describe('redisConnectionFromUrl', () => {
  it('keeps host and default port for a bare url', () => {
    expect(redisConnectionFromUrl('redis://localhost')).toEqual({ host: 'localhost', port: 6379 })
  })

  it('carries password-only, user+password, db index and TLS', () => {
    expect(redisConnectionFromUrl('redis://:s3cr%40t@192.168.1.50:6379')).toEqual({ host: '192.168.1.50', port: 6379, password: 's3cr@t' })
    expect(redisConnectionFromUrl('rediss://app:pw@cache.internal:6380/2')).toEqual({
      host: 'cache.internal', port: 6380, username: 'app', password: 'pw', db: 2, tls: {},
    })
  })
})
