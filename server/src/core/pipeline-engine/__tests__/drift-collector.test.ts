import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { compareDriftExport } from '../drift-export'
import { collectDrift } from '../drift-collector'

describe('Scheduled collector transport', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vx-feed-'))
  const old = process.env.VELTRIX_DRIFT_COLLECTOR_DIR
  const savedFetch = global.fetch
  const mock = jest.fn()
  const file = join(dir, 't.e.c.a')
  const scope = {
    customerId: 't',
    canvasId: 'c',
    environmentId: 'e',
    componentId: 'a',
    appId: 'security-onion',
    configTypeId: 'soc-users',
    targetHostname: 'host',
  }
  const source = { ...scope, source: 'feed', auth: 'bearer', url: 'https://feed.invalid/check' }
  const email = 'user@example.invalid'
  const observed = {
    ...scope,
    observedAt: new Date().toISOString(),
    complete: true,
    items: [{ email, enabled: false }],
  }
  function install(data: unknown) {
    writeFileSync(file + '.json', JSON.stringify(data))
  }
  function read() {
    return compareDriftExport(scope, { id: 'run', completedAt: new Date(1) }, [
      { name: 'a', fields: { email, action: 'enable' } },
    ])
  }
  beforeEach(() => {
    process.env.VELTRIX_DRIFT_COLLECTOR_DIR = dir
    global.fetch = mock
    mock.mockReset()
    install(source)
    writeFileSync(file + '.token', 'example-token')
  })
  afterAll(() => {
    global.fetch = savedFetch
    if (old === undefined) delete process.env.VELTRIX_DRIFT_COLLECTOR_DIR
    else process.env.VELTRIX_DRIFT_COLLECTOR_DIR = old
    rmSync(dir, { recursive: true, force: true })
  })
  it('binds the response to a target and reads fresh values, including rotated tokens', async () => {
    mock.mockResolvedValueOnce(Response.json(observed))
    expect(await read()).toMatchObject([{ expected: 'enable', actual: 'disable' }])
    writeFileSync(file + '.token', 'rotated')
    mock.mockResolvedValueOnce(Response.json({ ...observed, items: [{ email, enabled: true }] }))
    expect(await read()).toEqual([])
    expect(mock.mock.calls[1][1]).toMatchObject({
      redirect: 'error',
      headers: { Authorization: 'Bearer rotated' },
    })
  })
  it.each([
    { customerId: 'other' },
    { url: 'http://feed.invalid/' },
    { url: 'https://feed.invalid/?token=x' },
    { url: 'https://user@feed.invalid/' },
    { source: 'graph' },
  ])('rejects unsafe profile %# before fetching', async (change) => {
    install({ ...source, ...change })
    await expect(read()).rejects.toThrow()
    expect(mock).not.toHaveBeenCalled()
  })
  it.each([
    { customerId: 'other' },
    { complete: false },
    { observedAt: new Date(1).toISOString() },
    { items: [{ email, enabled: 'false' }] },
    { next: 'page' },
  ])('rejects untrusted feed %#', async (change) => {
    mock.mockResolvedValueOnce(Response.json({ ...observed, ...change }))
    await expect(read()).rejects.toThrow()
  })
  it.each([302, 401, 403, 429, 503])(
    'does not fall back or include error bodies on HTTP %i',
    async (status) => {
      mock.mockResolvedValueOnce(new Response('do-not-display', { status }))
      await expect(read()).rejects.toThrow('Collector could not verify the target (HTTP ' + status + ').')
      expect(mock).toHaveBeenCalledTimes(1)
    },
  )
  it('rejects oversized content', async () => {
    mock.mockResolvedValueOnce(new Response(' '.repeat(1048577)))
    await expect(read()).rejects.toThrow(/too large/)
  })
  const soc = { ...scope, auth: 'bearer', source: 'soc' }
  it('reads the scoped SOC over TLS and compares explicit login status only', async () => {
    install(soc)
    mock.mockResolvedValueOnce(
      Response.json([{ email: email.toUpperCase(), status: '', oidcStatus: 'disabled' }]),
    )
    expect(await read()).toEqual([])
    expect(mock.mock.calls[0][0].href).toBe('https://host/connect/users')
    expect(mock.mock.calls[0][1]).toMatchObject({
      redirect: 'error',
      headers: { Authorization: 'Bearer example-token' },
    })
    mock.mockResolvedValueOnce(Response.json([{ email, status: 'locked', note: 'private' }]))
    expect(await read()).toMatchObject([{ expected: 'enable', actual: 'disable' }])
    mock.mockResolvedValueOnce(Response.json([{ email, status: 'locked', roles: ['admin'] }]))
    expect(await collectDrift(scope, 'run')).toMatchObject({
      source: 'soc',
      rows: [{ email, action: 'disable' }],
    })
  })
  it.each([
    { users: [] },
    { users: [{ email }] },
    { users: [{ email, status: 'active' }] },
    { users: [{ email: 'else@example.invalid', status: '' }] },
    {
      users: [
        { email, status: '' },
        { email: email.toUpperCase(), status: 'locked' },
      ],
    },
    { users: { items: [{ email, status: '' }] } },
  ])('never clears drift with an ambiguous SOC response %#', async ({ users }) => {
    install(soc)
    mock.mockResolvedValueOnce(Response.json(users))
    await expect(read()).rejects.toThrow()
  })
  it.each([
    { auth: 'none' },
    { url: 'https://other.invalid/' },
    { targetHostname: 'other@host' },
    { targetHostname: 'host/path' },
    { targetHostname: '127.1' },
    { configTypeId: 'zeek-config' },
    { appId: 'other' },
  ])('refuses invalid SOC profile %# before sending a token', async (change) => {
    install({ ...soc, ...change })
    await expect(collectDrift({ ...scope, ...change }, 'run')).rejects.toThrow()
    expect(mock).not.toHaveBeenCalled()
  })
  it('limits delegated credentials to the agreements endpoint across pagination', async () => {
    const graph = { ...scope, appId: 'microsoft-entra-id', configTypeId: 'terms-of-use-agreements' }
    install({ ...graph, auth: 'bearer', source: 'graph' })
    const next = 'https://graph.microsoft.com/v1.0/identityGovernance/termsOfUse/agreements?$skip=1'
    mock.mockResolvedValueOnce(Response.json({ value: [], '@odata.nextLink': next })).mockResolvedValueOnce(
      Response.json({
        value: [
          {
            displayName: 'Terms',
            isViewingBeforeAcceptanceRequired: true,
            isPerDeviceAcceptanceRequired: false,
          },
        ],
      }),
    )
    const result = await collectDrift(graph, 'run')
    expect(result?.rows).toEqual([
      { name: 'Terms', viewingBeforeAcceptanceRequired: true, perDeviceAcceptanceRequired: false },
    ])
    mock.mockResolvedValueOnce(Response.json({ value: [], '@odata.nextLink': 'https://other.invalid/' }))
    await expect(collectDrift(graph, 'run')).rejects.toThrow()
    expect(mock).toHaveBeenCalledTimes(3)
  })
})
