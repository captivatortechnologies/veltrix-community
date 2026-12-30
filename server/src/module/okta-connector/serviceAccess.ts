import { createPrivateKey, randomUUID, sign } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { encodeToken } from './tokens'

type Connection = {
  id: string
  customerId: string
  toolId: string
  endpoint?: string | null
  username: string
}
let pending: { binding: string; request: Promise<string> } | undefined
let cached: { binding: string; token: string } | undefined
const part = (object: unknown) => Buffer.from(JSON.stringify(object)).toString('base64url')

// An operator explicitly binds a dedicated credential to an org and tenant.
// Never switch to SSWS or another credential when a configured service grant fails.
export async function serviceAccess(row: Connection, env = process.env) {
  const id = env.OKTA_SERVICE_CREDENTIAL_ID
  if (!id || row.id !== id) return
  const {
    OKTA_SERVICE_ISSUER: issuer,
    OKTA_SERVICE_CLIENT_ID: client,
    OKTA_SERVICE_KEY_ID: kid,
    OKTA_SERVICE_PRIVATE_KEY_FILE: file,
    OKTA_SERVICE_SCOPES: scope,
  } = env
  if (
    !issuer ||
    !/^https:\/\/[a-z0-9-]+\.(okta|oktapreview|okta-emea)\.com$/.test(issuer) ||
    !client ||
    !kid ||
    !file ||
    !isAbsolute(file) ||
    !scope ||
    !scope.split(' ').every((s) => /^okta\.[a-zA-Z0-9.]+\.(read|manage)$/.test(s)) ||
    env.OKTA_SERVICE_CUSTOMER_ID !== row.customerId ||
    env.OKTA_SERVICE_TOOL_ID !== row.toolId ||
    row.endpoint?.replace(/\/$/, '') !== issuer ||
    row.username !== client
  )
    throw Error('Invalid Okta service binding')
  const binding = JSON.stringify([issuer, client, kid, file, scope, id, row.customerId, row.toolId])
  if (cached?.binding === binding && Number(cached.token.split(':')[2]) > Date.now() + 120000)
    return cached.token
  if (pending?.binding === binding) return pending.request
  const request = (async () => {
    const key = createPrivateKey(await readFile(file))
    if (key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
      throw Error('Invalid service key')
    const url = issuer + '/oauth2/v1/token',
      now = Math.floor(Date.now() / 1000)
    const body =
      part({ alg: 'RS256', typ: 'JWT', kid }) +
      '.' +
      part({ iss: client, sub: client, aud: url, iat: now, exp: now + 120, jti: randomUUID() })
    const assertion = body + '.' + sign('RSA-SHA256', Buffer.from(body), key).toString('base64url')
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        scope,
        client_assertion_type: 'urn:ietf:params:oauth:client-assertion-type:jwt-bearer',
        client_assertion: assertion,
      }),
    })
    if (!res.ok) throw Error('Service grant failed')
    const token = encodeToken(
      await res.json(),
      { issuer, client, scope, toolId: row.toolId, customerId: row.customerId },
      false,
    )
    if (!token) throw Error('Invalid service grant')
    cached = { binding, token }
    return token
  })()
  pending = { binding, request }
  try {
    return await request
  } finally {
    if (pending?.request === request) pending = undefined
  }
}
