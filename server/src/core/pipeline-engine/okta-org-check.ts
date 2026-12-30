import type { Credential, PrismaClient } from '@prisma/client'
export class OrgCheckError extends Error {}
export type ResolveCredential = (row: Credential) => Promise<Credential>

// Only compare IDs returned by the vendor. Distinct component records, hostnames
// or environment labels alone do not prove tenant isolation.
export async function compareOktaOrgs(
  db: PrismaClient,
  customerId: string,
  source: string,
  target: string,
  resolve: ResolveCredential,
) {
  if (!customerId || !source || !target || target === source)
    throw new OrgCheckError('Choose two different environments.')
  const read = async (tagId: string) => {
    const components = await db.component.findMany({
      where: {
        customerId,
        type: { has: 'okta-org' },
        tags: { some: { tagId, tag: { customerId } } },
        tool: { name: 'Okta' },
      },
      select: { id: true, hostname: true, credentialId: true, toolId: true },
      take: 2,
    })
    const item = components[0]
    if (components.length !== 1 || !item.credentialId)
      throw new OrgCheckError('Each environment needs exactly one connected Okta organization.')
    const issuer = 'https://' + item.hostname
    if (!/^https:\/\/[a-z0-9-]+\.(okta|oktapreview|okta-emea)\.com$/.test(issuer))
      throw new OrgCheckError('Use a canonical Okta org domain.')
    const row = await db.credential.findFirst({
      where: { id: item.credentialId, customerId, toolId: item.toolId, tags: { some: { tagId } } },
    })
    return { item, issuer, row: row?.endpoint?.replace(/\/$/, '') === issuer ? row : null }
  }
  const [a, b] = await Promise.all([read(source), read(target)])
  if (!a.row || !b.row) {
    if (a.item.id === b.item.id) return { shared: true, verified: false, source: a.item, target: b.item }
    throw new OrgCheckError('Check the credential and org domain assigned to each environment.')
  }
  const identify = async ({ item, issuer, row }: typeof a) => {
    if (!row) throw Error()
    const c = await resolve(row)
    const token = c.apiToken || c.password
    if (!token || /\s/.test(token)) throw Error()
    let authorization = 'SSWS ' + token
    if (token.startsWith('okta-oauth:')) {
      const [, host, expiry, access] = token.split(':')
      if (host !== item.hostname || !(Number(expiry) > Date.now()) || !access) throw Error()
      authorization = 'Bearer ' + access
    }
    const response = await fetch(issuer + '/api/v1/org', {
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: authorization, Accept: 'application/json' },
    })
    if (!response.ok) throw Error()
    const data = (await response.json()) as { id?: unknown }
    if (typeof data?.id !== 'string' || !data.id.trim()) throw Error()
    return data.id.trim()
  }
  try {
    const first = identify(a)
    const [from, to] = await Promise.all([first, a.item.id === b.item.id ? first : identify(b)])
    return { verified: true, shared: from === to, source: a.item, target: b.item }
  } catch {
    throw new OrgCheckError(
      'Could not verify both Okta organization IDs. Check sign-in and organization read access.',
    )
  }
}
