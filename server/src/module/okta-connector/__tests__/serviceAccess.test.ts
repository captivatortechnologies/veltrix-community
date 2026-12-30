import { generateKeyPairSync, verify } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { serviceAccess } from '../serviceAccess'
jest.mock('node:fs/promises', () => ({ readFile: jest.fn() }))
const issuer = 'https://test.okta.com'
const row = { id: 'id', customerId: 'tenant', toolId: 'tool', endpoint: issuer, username: 'client' }
const env = {
  OKTA_SERVICE_ISSUER: issuer,
  OKTA_SERVICE_CLIENT_ID: 'client',
  OKTA_SERVICE_CREDENTIAL_ID: 'id',
  OKTA_SERVICE_CUSTOMER_ID: 'tenant',
  OKTA_SERVICE_TOOL_ID: 'tool',
  OKTA_SERVICE_KEY_ID: 'kid',
  OKTA_SERVICE_PRIVATE_KEY_FILE: resolve('test.pem'),
  OKTA_SERVICE_SCOPES: 'okta.groups.read',
}
test('rejects mismatched tenants, endpoints, invalid scopes and other credentials', async () => {
  expect(await serviceAccess({ ...row, id: 'different' }, env)).toBeUndefined()
  await expect(serviceAccess({ ...row, customerId: 'other' }, env)).rejects.toThrow()
  await expect(serviceAccess({ ...row, endpoint: 'https://other.okta.com' }, env)).rejects.toThrow()
  await expect(serviceAccess(row, { ...env, OKTA_SERVICE_SCOPES: '*' })).rejects.toThrow()
})
test('uses one short-lived signed client assertion and shares the token across concurrent callers', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  ;(readFile as jest.Mock).mockResolvedValue(privateKey.export({ type: 'pkcs8', format: 'pem' }))
  const original = global.fetch
  const call = jest.fn(async (url: string, init: RequestInit) => {
    const parts = (init.body as URLSearchParams).get('client_assertion')!.split('.')
    expect(
      verify(
        'RSA-SHA256',
        Buffer.from(parts.slice(0, 2).join('.')),
        publicKey,
        Buffer.from(parts[2], 'base64url'),
      ),
    ).toBe(true)
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString())
    expect(payload.aud).toBe(issuer + '/oauth2/v1/token')
    expect(url).toBe(payload.aud)
    expect(payload.exp - payload.iat).toBe(120)
    expect(init.redirect).toBe('error')
    return new Response(
      JSON.stringify({
        access_token: 'synthetic',
        token_type: 'bearer',
        scope: 'okta.groups.read',
        expires_in: 3600,
      }),
    )
  })
  global.fetch = call as unknown as typeof fetch
  try {
    const results = await Promise.all([serviceAccess(row, env), serviceAccess(row, env)])
    expect(results[0]).toMatch(/^okta-oauth:test\.okta\.com:\d+:synthetic$/)
    expect(results[1]).toBe(results[0])
    expect(await serviceAccess(row, env)).toBe(results[0])
    expect(call).toHaveBeenCalledTimes(1)
  } finally {
    global.fetch = original
  }
})
