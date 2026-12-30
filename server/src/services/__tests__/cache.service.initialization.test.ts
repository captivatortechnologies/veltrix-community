import Redis from 'ioredis';

jest.mock('ioredis', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ on: jest.fn() })),
}));
jest.mock('../../module/logger/logger.service', () => ({
  loggerService: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

describe('cache connection initialization', () => {
  const originalUrl = process.env.REDIS_TEST_URL;
  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.REDIS_TEST_URL;
  });
  afterEach(() => {
    if (originalUrl === undefined) delete process.env.REDIS_TEST_URL;
    else process.env.REDIS_TEST_URL = originalUrl;
  });

  it('does not connect to real Redis during unit-test imports', () => {
    jest.isolateModules(() => {
      const { cacheService } = require('../cache.service');
      expect(cacheService.getClient()).toBeNull();
      expect(cacheService.isReady()).toBe(false);
    });
    expect(Redis).not.toHaveBeenCalled();
  });

  it('allows Redis integration tests to opt in explicitly', () => {
    process.env.REDIS_TEST_URL = 'redis://localhost:6381';
    jest.isolateModules(() => {
      const { cacheService } = require('../cache.service');
      expect(cacheService.getClient()).not.toBeNull();
    });
    expect(Redis).toHaveBeenCalledWith('redis://localhost:6381', expect.objectContaining({ enableOfflineQueue: false }));
  });
});
