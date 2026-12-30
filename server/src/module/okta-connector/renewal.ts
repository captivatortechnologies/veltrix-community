import { serviceAccess } from './serviceAccess'
import { decryptCredentialSecrets } from '../credential/credential.service'
import { parseGrant, encodeToken, allowsRenewal } from './tokens'
import { decrypt, encrypt } from '../../utils/encryption'
import prisma from '../../db'

const due = (access: string) => Number(access.split(':')[2]) <= Date.now() + 120_000
type Row = {
  id: string
  customerId: string
  toolId: string
  username: string
  endpoint?: string | null
  apiToken?: string | null
  password?: string | null
  certificate?: string | null
}

export class RenewalError extends Error {}

// No background polling. Serialize refresh across API and worker processes,
// rechecking expiry under the row lock to avoid reuse of a rotated grant.
export async function resolveAppCredential<T extends Row>(row: T): Promise<T> {
  const visible = decryptCredentialSecrets(row)
  if (row.id && row.id === process.env.OKTA_SERVICE_CREDENTIAL_ID) {
    try {
      const token = await serviceAccess(row)
      if (!token) throw Error()
      return { ...visible, apiToken: token, password: '', certificate: null }
    } catch {
      throw new RenewalError('Okta service authentication failed. Check the organization, key and granted scopes.')
    }
  }
  const access = visible.apiToken
  if (!access?.startsWith('okta-oauth:') || !due(access) || !row.apiToken?.startsWith('v2:')) return visible
  const original = parseGrant(decrypt(row.apiToken))
  if (!original) return visible
  const reconnect = () =>
    new RenewalError('Reconnect Okta with the same name and environment to renew access.')
  try {
    visible.apiToken = await prisma.$transaction(
      async (tx) => {
        const [current] = await tx.$queryRaw<
          Row[]
        >`SELECT id, "customerId", "toolId", username, endpoint, "apiToken"
        FROM "Credential" WHERE id = ${row.id} AND "customerId" = ${row.customerId} FOR UPDATE`
        const grant = current?.apiToken && parseGrant(decrypt(current.apiToken))
        if (
          !grant ||
          grant.customerId !== row.customerId ||
          grant.toolId !== row.toolId ||
          current.toolId !== row.toolId ||
          current.username !== grant.client ||
          current.endpoint !== grant.issuer ||
          row.username !== grant.client ||
          row.endpoint !== grant.issuer ||
          grant.client !== process.env.OKTA_CONNECTOR_CLIENT_ID?.trim() ||
          grant.issuer !== process.env.OKTA_CONNECTOR_ISSUER?.trim().toLowerCase().replace(/\/$/, '') ||
          !/^https:\/\/[a-z0-9-]+\.(?:okta|oktapreview|okta-emea)\.com$/.test(grant.issuer) ||
          process.env.OKTA_CONNECTOR_AUTO_REFRESH !== 'true' ||
          !allowsRenewal(grant.scope)
        )
          throw reconnect()
        if (!due(grant.access)) return grant.access
        const response = await fetch(grant.issuer + '/oauth2/v1/token', {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10_000),
          headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            client_id: grant.client,
            refresh_token: grant.refresh,
          }),
        })
        if (response.status === 400 || response.status === 401) throw reconnect()
        if (!response.ok) throw new RenewalError('Okta renewal is temporarily unavailable. Try again.')
        const { issuer, client, customerId, toolId, scope } = grant
        const next = encodeToken(
          await response.json(),
          { issuer, client, customerId, toolId, scope },
          true,
          grant.refresh,
        )
        if (!next) throw reconnect()
        await tx.credential.update({ where: { id: row.id, customerId }, data: { apiToken: encrypt(next) } })
        return parseGrant(next)!.access
      },
      { timeout: 18000, maxWait: 5000 },
    )
    return visible
  } catch (error) {
    if (error instanceof RenewalError) throw error
    throw new RenewalError('Unable to renew Okta access. Retry or reconnect this connection.')
  }
}

export function hasAutomaticRenewal(raw: Row, visible: Row) {
  return (
    process.env.OKTA_CONNECTOR_AUTO_REFRESH === 'true' &&
    visible.apiToken?.startsWith('okta-oauth:') &&
    raw.apiToken?.startsWith('v2:') &&
    allowsRenewal(parseGrant(decrypt(raw.apiToken))?.scope ?? '')
  )
}
