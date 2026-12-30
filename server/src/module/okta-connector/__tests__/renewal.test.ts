import { resolveAppCredential, RenewalError } from '../renewal'
import { encodeToken, accessOnly, parseGrant } from '../tokens'
import { encrypt, decrypt } from '../../../utils/encryption'
import { decryptCredentialSecrets } from '../../credential/credential.service'
import prisma from '../../../db'

jest.mock('../../../db', () => ({ $transaction: jest.fn() }))
jest.mock('../../../services/cache.service', () => ({ cacheService: {} }))
jest.mock('../../logger/logger.service', () => ({ loggerService: {} }))

describe('Okta automatic renewal', () => {
  const env = process.env
  const original = global.fetch
  const client = 'native'
  const issuer = 'https://qa.okta.com'
  const binding = { issuer, client, customerId: 'tenant', toolId: 'tool', scope: 'okta.orgs.read' }
  const token = {
    token_type: 'Bearer',
    access_token: 'one',
    refresh_token: 'private',
    scope: 'offline_access okta.orgs.read',
    expires_in: 60,
  }
  const row = {
    id: 'id',
    username: client,
    endpoint: issuer,
    customerId: 'tenant',
    toolId: 'tool',
    apiToken: encrypt(encodeToken(token, binding, true)!),
  }
  const http = jest.fn()
  const update = jest.fn()
  const read = jest.fn()
  beforeEach(() => {
    jest.resetAllMocks()
    process.env = {
      ...env,
      OKTA_CONNECTOR_AUTO_REFRESH: 'true',
      OKTA_CONNECTOR_CLIENT_ID: client,
      OKTA_CONNECTOR_ISSUER: issuer,
    }
    global.fetch = http
    read.mockResolvedValue([row])
    ;(prisma.$transaction as jest.Mock).mockImplementation((fn) =>
      fn({ $queryRaw: read, credential: { update } }),
    )
  })
  afterAll(() => {
    global.fetch = original
    process.env = env
  })

  it('requires explicit opt-in and exact operator scopes for a deployment grant', async () => {
    const scope = 'okta.orgs.read okta.groups.manage'
    const scopedToken = { ...token, scope: scope + ' offline_access' }
    const scoped = { ...row, apiToken: encrypt(encodeToken(scopedToken, { ...binding, scope }, true)!) }
    read.mockResolvedValue([scoped])
    process.env.OKTA_CONNECTOR_SCOPES = 'okta.groups.manage'
    delete process.env.OKTA_CONNECTOR_RENEW_SCOPED_GRANTS
    await expect(resolveAppCredential(scoped)).rejects.toThrow(RenewalError)
    process.env.OKTA_CONNECTOR_RENEW_SCOPED_GRANTS = 'true'
    process.env.OKTA_CONNECTOR_SCOPES = 'okta.users.manage'
    await expect(resolveAppCredential(scoped)).rejects.toThrow(RenewalError)
    expect(http).not.toHaveBeenCalled()
    process.env.OKTA_CONNECTOR_SCOPES = 'okta.groups.manage'
    http.mockResolvedValue(Response.json({ ...scopedToken, access_token:'short', expires_in:3600 }))
    expect((await resolveAppCredential(scoped)).apiToken).toMatch(/:short$/)
  })

  it.each(['rotated', undefined])(
    'persists a new access token and handles refresh replacement %s',
    async (replacement) => {
      http.mockResolvedValue(
        Response.json({ ...token, expires_in: 3600, access_token: 'two', refresh_token: replacement }),
      )
      expect(decryptCredentialSecrets(row).apiToken).toMatch(/^okta-oauth:qa.okta.com:\d+:one$/)
      const result = await resolveAppCredential(row)
      expect(http.mock.calls[0][0]).toBe(issuer + '/oauth2/v1/token')
      expect(http.mock.calls[0][1].body.get('refresh_token')).toBe('private')
      expect(http.mock.calls[0][1].body.get('client_id')).toBe(client)
      expect(http.mock.calls[0][1].redirect).toBe('error')
      const encrypted = update.mock.calls[0][0].data.apiToken
      expect(encrypted).toMatch(/^v2:/)
      expect(parseGrant(decrypt(encrypted))?.refresh).toBe(replacement ?? 'private')
      expect(result.apiToken).toMatch(/^okta-oauth:qa.okta.com:\d+:two$/)
      read.mockResolvedValue([{ ...row, apiToken: encrypted }])
      expect((await resolveAppCredential(row)).apiToken).toBe(result.apiToken)
      expect((await resolveAppCredential({ ...row, apiToken: encrypted })).apiToken).toBe(result.apiToken)
      expect(http).toHaveBeenCalledTimes(1)
      expect(update).toHaveBeenCalledTimes(1)
    },
  )
  it('keeps SSWS and access-only credentials out of renewal', async () => {
    for (const value of ['manual', 'okta-oauth:qa.okta.com:1:legacy']) {
      expect((await resolveAppCredential({ ...row, apiToken: encrypt(value) })).apiToken).toBe(value)
    }
    expect(prisma.$transaction).not.toHaveBeenCalled()
  })
  it('fails closed on another tenant, registration, disabled rotation or deleted connection', async () => {
    for (const changed of [
      { ...row, customerId: 'other' },
      { ...row, endpoint: 'https://else.okta.com' },
      { ...row, username: 'changed' },
    ]) {
      await expect(resolveAppCredential(changed)).rejects.toThrow(RenewalError)
    }
    read.mockResolvedValueOnce([])
    await expect(resolveAppCredential(row)).rejects.toThrow(RenewalError)
    process.env.OKTA_CONNECTOR_AUTO_REFRESH = 'false'
    await expect(resolveAppCredential(row)).rejects.toThrow(RenewalError)
    expect(http).not.toHaveBeenCalled()
  })
  it('rejects invalid grants, network errors and unexpected scopes without writing or exposing secrets', async () => {
    http
      .mockResolvedValueOnce(Response.json({ error: 'private' }, { status: 400 }))
      .mockRejectedValueOnce(new Error('private'))
      .mockResolvedValueOnce(Response.json({ ...token, scope: 'okta.orgs.read okta.users.manage' }))
    for (let i = 0; i < 3; i++) await expect(resolveAppCredential(row)).rejects.toThrow(/^((?!private).)*$/)
    expect(update).not.toHaveBeenCalled()
    expect(() => accessOnly('okta-renew:private')).toThrow('Reconnect')
  })
})
