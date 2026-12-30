import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { compareDriftExport, usesDriftExport } from '../drift-export'

describe('Scheduled drift exports', () => {
  const env = process.env.VELTRIX_DRIFT_EXPORT_DIR
  const dir = mkdtempSync(join(tmpdir(), 'vx-export-'))
  const scope = {
    customerId: 'tenant',
    appId: 'security-onion',
    configTypeId: 'soc-users',
    componentId: 'node',
    environmentId: 'env',
    canvasId: 'canvas',
    targetHostname: 'target',
  }
  const deployment = { id: 'deployment', completedAt: new Date(Date.now() - 60000) }
  const expected = { email: 'staff@example.invalid', action: 'enable' }
  const sections = [
    { name: 'user', fields: Object.entries(expected).map(([key, value]) => ({ key, value })) },
  ]
  const observed = new Date(Date.now() - 1000).toISOString()
  function check(patch: Record<string, unknown> = {}) {
    writeFileSync(
      join(dir, 'deployment.node.json'),
      JSON.stringify({
        ...scope,
        deploymentId: deployment.id,
        complete: true,
        observedAt: observed,
        rows: [expected],
        ...patch,
      }),
    )
    return compareDriftExport(scope, deployment, sections)
  }
  beforeEach(() => {
    process.env.VELTRIX_DRIFT_EXPORT_DIR = dir
  })
  afterAll(() => {
    if (env === undefined) delete process.env.VELTRIX_DRIFT_EXPORT_DIR
    else process.env.VELTRIX_DRIFT_EXPORT_DIR = env
    rmSync(dir, { recursive: true, force: true })
  })
  it('opts in only the six unsupported reads', () => {
    expect(usesDriftExport(scope.appId, scope.configTypeId)).toBe(true)
    expect(usesDriftExport('hashicorp-vault', 'policies')).toBe(false)
    delete process.env.VELTRIX_DRIFT_EXPORT_DIR
    expect(usesDriftExport(scope.appId, scope.configTypeId)).toBe(false)
  })
  it('compares deployed identities and ignores unrelated accounts', async () => {
    expect(
      await check({
        rows: [
          { ...expected, email: 'STAFF@example.invalid' },
          { ...expected, email: 'other@example.invalid' },
        ],
      }),
    ).toEqual([])
    expect(await check({ rows: [{ ...expected, action: 'disable' }] })).toMatchObject([
      { expected: 'enable', actual: 'disable' },
    ])
  })
  it.each([
    'customerId',
    'deploymentId',
    'canvasId',
    'environmentId',
    'componentId',
    'targetHostname',
    'appId',
    'configTypeId',
  ])('rejects mismatched %s', async (key) => {
    await expect(check({ [key]: 'other' })).rejects.toThrow()
  })
  it.each([
    { complete: false },
    { rows: [] },
    { rows: [expected, expected] },
    { rows: [{ ...expected, email: 'other@example.invalid' }] },
    { rows: [{ ...expected, action: 'unknown' }] },
    { rows: [{ ...expected, extra: 'unexpected' }] },
    { observedAt: 'bad' },
    { observedAt: new Date(Date.now() + 60000).toISOString() },
    { observedAt: new Date(Date.now() - 120000).toISOString() },
  ])('rejects invalid exports %#', async (patch) => {
    await expect(check(patch)).rejects.toThrow()
  })
  it('rejects stale, repeated or malformed files and absent deployment context', async () => {
    await expect(check({ observedAt: new Date(Date.now() - 910000).toISOString() })).rejects.toThrow()
    await expect(
      compareDriftExport(scope, { ...deployment, completedAt: new Date(1) }, sections),
    ).rejects.toThrow(/fresh/)
    await check()
    await expect(
      compareDriftExport(scope, { ...deployment, lastDriftCheckAt: new Date(observed) }, sections),
    ).rejects.toThrow(/fresh/)
    await expect(compareDriftExport(scope, deployment, undefined)).rejects.toThrow()
    await expect(
      compareDriftExport(scope, { ...deployment, id: '../deployment' }, sections),
    ).rejects.toThrow()
    writeFileSync(join(dir, 'deployment.node.json'), '{')
    await expect(compareDriftExport(scope, deployment, sections)).rejects.toThrow(/unavailable/)
  })
})
