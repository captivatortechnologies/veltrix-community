import { createHash } from 'node:crypto'
import Fastify from 'fastify'
import type cookiePlugin from '@fastify/cookie'
import { oktaConnectionRoutes } from '../routes'
import { credentialService } from '../../credential/credential.service'
import { snapshotGrants } from '../../../lib/permissions'
import prisma from '../../../db'

jest.mock('../../../db', () => ({
  credential: { findMany: jest.fn(async () => []) },
  appInstallation: { findFirst: jest.fn(async () => ({ app: { name: 'Okta' } })) },
  tag: { findFirst: jest.fn(async () => ({ id: 'env' })) },
  tool: { findFirst: jest.fn(async () => ({ id: 'tool' })) },
  user: { findFirst: jest.fn(async () => ({ id: 'user' })) },
}))
jest.mock('../../../middlewares/authMiddleware', () => ({
  verifyToken: async (req: any) => {
    req.user = { customerId: 'tenant', id: 'user' }
  },
  hasPermission: () => async () => undefined,
}))
jest.mock('../../../lib/permissions', () => ({
  resolvePermissionSnapshotForUser: async () => ({}),
  snapshotGrants: jest.fn(() => true),
}))
jest.mock('../../credential/credential.service', () => ({
  credentialService: {
    getCredentialById: jest.fn(),
    updateCredential: jest.fn(async () => ({ id: 'existing' })),
    createCredential: jest.fn(async () => ({ id: 'saved' })),
  },
}))
jest.mock('../../oauth/oauth-state.store', () => {
  const records = new Map()
  let n = 0
  return {
    createOAuthFlowState: async (type: string, customerId: string, metadata: unknown) => {
      const state = 'test-' + ++n
      records.set(type + state, { customerId, metadata })
      return { state }
    },
    consumeOAuthState: async (state: string, type: string) => {
      const record = records.get(type + state)
      records.delete(type + state)
      return record
    },
  }
})

// Load the real plugin through Node so its dynamic ESM cookie dependency
// works under Jest's CommonJS runner as well.
const cookie: typeof cookiePlugin = process.getBuiltinModule('node:module').createRequire(__filename)(
  '@fastify/cookie',
)

describe('Okta PKCE connector', () => {
  const server = Fastify()
  const path = '/api/apps/okta-identity/connections/onboard'
  const issuer = 'https://qa.okta.com'
  const redirect = 'http://localhost:5173' + path + '/callback'
  const originalFetch = global.fetch
  const originalEnv = process.env
  const http = jest.fn()
  const token = { token_type: 'Bearer', scope: 'okta.orgs.read', access_token: 'fixture', expires_in: 3600 }
  const start = (org = 'qa.okta.com') =>
    server.inject({
      method: 'POST',
      url: path + '/start',
      payload: {
        provider: 'oauth2-auth-code',
        connectionName: 'QA',
        environmentId: 'env',
        settings: { okta_org: org },
      },
    })

  beforeAll(async () => {
    await server.register(cookie)
    await server.register(oktaConnectionRoutes, { prefix: '/api/apps' })
    await server.ready()
  })
  beforeEach(() => {
    jest.clearAllMocks()
    http.mockReset()
    global.fetch = http
    process.env = {
      ...originalEnv,
      OKTA_CONNECTOR_AUTO_REFRESH: 'false',
      OKTA_CONNECTOR_CLIENT_ID: 'client',
      OKTA_CONNECTOR_ISSUER: issuer,
      OKTA_CONNECTOR_SCOPES: '',
      OKTA_CONNECTOR_REDIRECT_URI: redirect,
    }
  })
  afterAll(async () => {
    await server.close()
    process.env = originalEnv
    global.fetch = originalFetch
  })

  async function session(scope = 'okta.orgs.read') {
    const res = await start()
    expect(res.statusCode).toBe(200)
    const url = new URL(res.json().authorizeUrl)
    const { name, value, httpOnly, sameSite, path: cookiePath } = res.cookies[0]
    expect(httpOnly).toBe(true)
    expect(sameSite).toBe('Lax')
    expect(cookiePath).toBe(path + '/callback')
    expect(url.origin).toBe(issuer)
    expect(url.searchParams.get('scope')).toBe(scope)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(value).digest('base64url'),
    )
    const callback = (verifier = value, query = 'code=example') =>
      server.inject({
        method: 'GET',
        url: path + '/callback?state=' + url.searchParams.get('state') + '&' + query,
        cookies: verifier ? { [name]: verifier } : {},
      })
    return { callback, name, value }
  }

  it('verifies the org, stores an expiring host-bound token and rejects replay', async () => {
    const { callback, value, name } = await session()
    expect((await session()).name).not.toBe(name)
    http.mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(Response.json({ id: 'org' }))
    const res = await callback()
    expect(res.headers.location).toContain('onboarded=ok')
    expect(res.headers.location).not.toContain('fixture')
    expect(res.headers.location).toContain('access=read-only')
    expect(res.headers.location).not.toContain('connectionId=')
    expect(http.mock.calls[0][0]).toBe(issuer + '/oauth2/v1/token')
    expect(http.mock.calls[0][1].body.get('code_verifier')).toBe(value)
    expect(http.mock.calls[0][1].body.get('redirect_uri')).toBe(redirect)
    expect(http.mock.calls[1][0]).toBe(issuer + '/api/v1/org')
    expect(http.mock.calls[1][1].headers.Authorization).toBe('Bearer fixture')
    expect(credentialService.createCredential).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: 'tenant',
        toolId: 'tool',
        endpoint: issuer,
        tagIds: ['env'],
        apiToken: expect.stringMatching(/^okta-oauth:qa\.okta\.com:\d+:fixture$/),
      }),
    )
    expect((await callback()).headers.location).toContain('onboarded=error')
    expect(credentialService.createCredential).toHaveBeenCalledTimes(1)
  })

  it('renews a matching read-only connection without duplicating it', async () => {
    for (let i = 0; i < 2; i++) {
      ;(prisma.credential.findMany as jest.Mock).mockResolvedValueOnce([{ id: 'existing', components: [] }])
      ;(credentialService.getCredentialById as jest.Mock).mockResolvedValueOnce({
        id: 'existing',
        type: 'TOKEN',
        username: 'client',
        endpoint: issuer,
        tags: [{ id: 'env' }],
        apiToken: 'okta-oauth:qa.okta.com:1:old',
      })
    }
    const { callback } = await session()
    http.mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(Response.json({ id: 'org' }))
    expect((await callback()).headers.location).toContain('renewed=yes')
    expect(credentialService.updateCredential).toHaveBeenCalledWith(
      'existing',
      { apiToken: expect.stringContaining('okta-oauth:qa.okta.com:') },
      'tenant',
    )
    expect(credentialService.createCredential).not.toHaveBeenCalled()
  })

  it('protects an existing deployment credential and rejects name collisions during consent', async () => {
    const taken = [{ id: 'existing', components: [{ id: 'target' }] }]
    ;(prisma.credential.findMany as jest.Mock).mockResolvedValueOnce(taken)
    expect((await start()).statusCode).toBe(409)
    const { callback } = await session()
    ;(prisma.credential.findMany as jest.Mock).mockResolvedValueOnce(taken)
    expect((await callback()).headers.location).toContain('onboarded=error')
    expect(http).not.toHaveBeenCalled()
    expect(credentialService.updateCredential).not.toHaveBeenCalled()
  })

  it('requests offline access only when configured and requires a refresh grant', async () => {
    process.env.OKTA_CONNECTOR_AUTO_REFRESH = 'true'
    const scope = 'okta.orgs.read offline_access'
    http.mockResolvedValueOnce(Response.json({ ...token, scope }))
    expect((await (await session(scope)).callback()).headers.location).toContain('onboarded=error')
    expect(credentialService.createCredential).not.toHaveBeenCalled()
    http
      .mockResolvedValueOnce(Response.json({ ...token, scope, refresh_token: 'private' }))
      .mockResolvedValueOnce(Response.json({ id: 'org' }))
    const res = await (await session(scope)).callback()
    expect(res.headers.location).toContain('autoRefresh=yes')
    expect(res.headers.location).not.toContain('private')
    expect(res.headers.location).not.toContain('connectionId=')
  })

  it('offers deployment registration only for explicit management scopes', async () => {
    process.env.OKTA_CONNECTOR_SCOPES = 'okta.groups.manage'
    const { callback } = await session('okta.orgs.read okta.groups.manage')
    http
      .mockResolvedValueOnce(Response.json({ ...token, scope: 'okta.orgs.read okta.groups.manage' }))
      .mockResolvedValueOnce(Response.json({ id: 'org' }))
    expect((await callback()).headers.location).toContain('connectionId=saved')
  })

  it('rejects a different org, missing environment and unsafe callback URL', async () => {
    expect((await start('other.okta.com')).statusCode).toBe(400)
    ;(prisma.tag.findFirst as jest.Mock).mockResolvedValueOnce(null)
    expect((await start()).statusCode).toBe(404)
    process.env.OKTA_CONNECTOR_REDIRECT_URI = 'http://example.org' + path + '/callback'
    expect((await start()).statusCode).toBe(409)
    expect(http).not.toHaveBeenCalled()
  })

  it('requires the initiating browser and consent', async () => {
    const { callback } = await session()
    expect((await callback('')).headers.location).toContain('onboarded=error')
    expect((await callback('wrong')).headers.location).toContain('onboarded=error')
    expect((await (await session()).callback(undefined, 'error=access_denied')).headers.location).toContain(
      'onboarded=error',
    )
    expect(http).not.toHaveBeenCalled()
  })

  it('rechecks the user and write permission before exchanging a code', async () => {
    ;(prisma.user.findFirst as jest.Mock).mockResolvedValueOnce(null)
    expect((await (await session()).callback()).headers.location).toContain('onboarded=error')
    ;(snapshotGrants as jest.Mock).mockReturnValueOnce(false)
    expect((await (await session()).callback()).headers.location).toContain('onboarded=error')
    expect(http).not.toHaveBeenCalled()
  })

  it('does not store an insufficient token or an unverified organization', async () => {
    for (const invalid of [{ scope: 'okta.users.read' }, { expires_in: 0 }, { token_type: 'Basic' }]) {
      http.mockResolvedValueOnce(Response.json({ ...token, ...invalid }))
      expect((await (await session()).callback()).headers.location).toContain('onboarded=error')
    }
    http.mockResolvedValueOnce(Response.json(token)).mockResolvedValueOnce(Response.json({}))
    expect((await (await session()).callback()).headers.location).toContain('onboarded=error')
    expect(credentialService.createCredential).not.toHaveBeenCalled()
  })
})
