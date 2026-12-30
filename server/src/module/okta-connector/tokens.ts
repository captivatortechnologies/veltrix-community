// This envelope is always encrypted as a single Credential.apiToken value.
// Only the short-lived host-bound access marker may reach a handler.
const prefix = 'okta-renew:'
export interface Binding {
  issuer: string
  client: string
  customerId: string
  toolId: string
  scope: string
}
export interface Grant extends Binding {
  access: string
  refresh: string
}

export function parseGrant(value?: string | null): Grant | undefined {
  if (!value?.startsWith(prefix)) return
  try {
    const grant: Grant = JSON.parse(value.slice(prefix.length))
    if (
      /^okta-oauth:[\w.-]+:\d+:[\w.~+/-]+=*$/.test(grant.access) &&
      typeof grant.refresh === 'string' &&
      grant.refresh
    )
      return grant
  } catch {
    /* Never surface the input of a JSON parsing error. */
  }
  throw new Error('Reconnect this Okta connection.')
}

export function accessOnly(value?: string | null) {
  return parseGrant(value)?.access ?? value
}

export function encodeToken(body: unknown, binding: Binding, renewable: boolean, previous?: string) {
  const token = body as Record<string, unknown> | null
  const scopes = typeof token?.scope === 'string' ? token.scope.split(/\s+/) : []
  const allowed = binding.scope.split(' ')
  if (renewable) allowed.push('offline_access')
  if (
    !token ||
    typeof token.access_token !== 'string' ||
    !/^[\w.~+/-]+=*$/.test(token.access_token) ||
    typeof token.token_type !== 'string' ||
    token.token_type.toLowerCase() !== 'bearer' ||
    typeof token.expires_in !== 'number' ||
    !Number.isSafeInteger(token.expires_in) ||
    token.expires_in < 1 ||
    token.expires_in > 86400 ||
    !binding.scope.split(' ').every((s) => scopes.includes(s)) ||
    scopes.some((s) => !allowed.includes(s))
  )
    return
  const expires = Date.now() + token.expires_in * 1000
  const access = 'okta-oauth:' + new URL(binding.issuer).hostname + ':' + expires + ':' + token.access_token
  if (!renewable) return access
  const refresh = token.refresh_token === undefined ? previous : token.refresh_token
  if (typeof refresh !== 'string' || !/^[\w.~+/-]+=*$/.test(refresh)) return
  return prefix + JSON.stringify({ ...binding, access, refresh })
}

// Management renewal is opt-in and restricted to the operator's exact scope set.
// A deployment client cannot silently expand an existing read-only grant.
export function allowsRenewal(scope:string){
 if (process.env.OKTA_CONNECTOR_AUTO_REFRESH !== 'true') return false
 if(scope==='okta.orgs.read')return true
 const configured=[...new Set(['okta.orgs.read',...(process.env.OKTA_CONNECTOR_SCOPES??'').split(/\s+/).filter(Boolean)])]
 return process.env.OKTA_CONNECTOR_RENEW_SCOPED_GRANTS==='true' &&
   configured.every(s=>/^okta\.[\w.]+\.(read|manage)$/.test(s))&&configured.join(' ')===scope
}
