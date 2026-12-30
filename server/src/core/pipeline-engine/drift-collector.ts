import { lstat, readFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { DriftExportScope } from './drift-export'

type Entry = Record<string, unknown>
const graph = 'https://graph.microsoft.com/v1.0/identityGovernance/termsOfUse/agreements'
const limit = 1024 * 1024

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Collector returned invalid data or the profile does not match the target.')
}

function row(item: Entry, type: string): Entry {
  check(item && typeof item === 'object' && !Array.isArray(item))
  function state(value: unknown) {
    check(typeof value === 'boolean')
    return value ? 'enable' : 'disable'
  }
  switch (type) {
    case 'hash-exceptions':
      check(
        typeof item.allowlisted === 'boolean' &&
          typeof item.blocklisted === 'boolean' &&
          item.allowlisted !== item.blocklisted,
      )
      return { hash: item.sha256, list_type: item.allowlisted ? 'allowlist' : 'blocklist' }
    case 'firewall-access':
      check(typeof item.included === 'boolean')
      return { group: item.group, host: item.host, action: item.included ? 'include' : 'exclude' }
    case 'soc-users':
      return { email: item.email, action: state(item.enabled) }
    case 'suricata-rules':
      return { sid: item.sid, action: state(item.enabled) }
    case 'zeek-config':
      return { logType: item.logType, action: state(item.enabled) }
    case 'terms-of-use-agreements':
      return {
        name: item.displayName,
        viewingBeforeAcceptanceRequired: item.isViewingBeforeAcceptanceRequired,
        perDeviceAcceptanceRequired: item.isPerDeviceAcceptanceRequired,
      }
    default:
      throw new Error('Unsupported collector')
  }
}

async function load(path: string, optional = false) {
  try {
    const info = await lstat(path)
    check(info.isFile() && info.size > 0 && info.size <= 65536)
    return await readFile(path, 'utf8')
  } catch (err) {
    if (optional && (err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw new Error('Collector profile or credential unavailable.')
  }
}

async function get(url: URL, token: string, signal: AbortSignal): Promise<Entry> {
  let response
  try {
    response = await fetch(url, {
      redirect: 'error',
      signal,
      headers: {
        'Cache-Control': 'no-store',
        Accept: 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
    })
  } catch {
    throw new Error('Collector request failed. Check connectivity, TLS and the configured endpoint.')
  }
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel().catch(() => {})
    throw new Error('Collector could not verify the target (HTTP ' + response.status + ').')
  }
  const reader = response.body.getReader()
  try {
    const chunks: Buffer[] = []
    let bytes = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.length
      check(bytes <= limit)
      chunks.push(Buffer.from(value))
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new Error('Collector response incomplete, too large or invalid JSON.')
  } finally {
    await reader.cancel().catch(() => {})
  }
}

// Only a trusted operator may provision a profile. URLs never come from canvas fields or HTTP requests.
export async function collectorProfile(scope: DriftExportScope) {
  const dir = process.env.VELTRIX_DRIFT_COLLECTOR_DIR
  if (!dir) return null
  const parts = [scope.customerId, scope.environmentId, scope.canvasId, scope.componentId]
  check(isAbsolute(dir) && parts.every((id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)))
  const file = join(dir, parts.join('.'))
  const raw = await load(file + '.json', true)
  if (raw === null) return null
  let profile
  try {
    profile = JSON.parse(raw)
  } catch {
    throw new Error('Invalid collector profile JSON.')
  }
  check(profile && Object.entries(scope).every(([k, v]) => profile[k] === v))
  const isGraph = profile.source === 'graph'
  const isSoc = profile.source === 'soc'
  if (isGraph)
    check(
      scope.appId === 'microsoft-entra-id' &&
        scope.configTypeId === 'terms-of-use-agreements' &&
        !('url' in profile),
    )
  else if (isSoc) {
    // The bearer token is only for the deployed SOC. No profile URL or canvas path overrides.
    check(scope.appId === 'security-onion' && scope.configTypeId === 'soc-users' && !('url' in profile))
    check(typeof scope.targetHostname === 'string' && /^[a-z0-9][a-z0-9.-]*$/i.test(scope.targetHostname))
  } else check(profile.source === 'feed')
  const bearer = profile.auth === 'bearer'
  check(bearer || (!isGraph && !isSoc && profile.auth === 'none'))
  const token = bearer ? (await load(file + '.token'))?.trim() : ''
  if (bearer) check(token && !/\s/.test(token))
  let url
  try {
    url = new URL(
      isGraph ? graph : isSoc ? 'https://' + scope.targetHostname + '/connect/users' : profile.url,
    )
  } catch {
    throw new Error('Invalid collector URL.')
  }
  check(
    !url.username &&
      !url.password &&
      !url.hash &&
      !url.search &&
      (url.protocol === 'https:' ||
        (process.env.NODE_ENV === 'test' && url.protocol === 'http:' && url.hostname === '127.0.0.1')),
  )
  if (isSoc) check(url.hostname === scope.targetHostname.toLowerCase())
  return { url, isGraph, isSoc, token }
}

export async function collectDrift(scope: DriftExportScope, deploymentId: string) {
  const profile = await collectorProfile(scope)
  if (!profile) return null
  const { isGraph, isSoc, token } = profile
  let { url } = profile
  const signal = AbortSignal.timeout(12000)
  const started = new Date().toISOString()
  const rows: Entry[] = []
  for (let page = 0; page < 10; page++) {
    const result = await get(url, token || '', signal)
    if (isSoc) {
      // Security Onion Connect returns [] when users/read is missing. Kratos encodes
      // active users with an explicit empty status and inactive users with "locked".
      // https://github.com/Security-Onion-Solutions/securityonion-soc/blob/2.4.211/server/modules/kratos/kratosuser.go
      check(Array.isArray(result) && result.length > 0 && result.length <= 500)
      for (const user of result) {
        check(user && typeof user.email === 'string' && (user.status === '' || user.status === 'locked'))
        rows.push({ email: user.email, action: user.status === 'locked' ? 'disable' : 'enable' })
      }
      return { ...scope, source: 'soc' as const, deploymentId, complete: true, observedAt: started, rows }
    }
    if (!isGraph) {
      check(
        result?.complete === true &&
          Array.isArray(result.items) &&
          result.items.length <= 500 &&
          Object.entries(scope).every(([k, v]) => result[k] === v) &&
          !result.next &&
          !result.nextLink &&
          !result['@odata.nextLink'],
      )
      return {
        ...scope,
        source: 'feed' as const,
        deploymentId,
        complete: true,
        observedAt: result.observedAt,
        rows: result.items.map((item: Entry) => row(item, scope.configTypeId)),
      }
    }
    check(Array.isArray(result?.value) && result.value.length + rows.length <= 500)
    for (const item of result.value) rows.push(row(item, scope.configTypeId))
    const next = result['@odata.nextLink']
    if (next === undefined)
      return { ...scope, source: 'graph' as const, deploymentId, complete: true, observedAt: started, rows }
    check(typeof next === 'string' && next.startsWith(graph + '?'))
    try {
      url = new URL(next)
    } catch {
      throw new Error('Invalid Graph page URL.')
    }
    check(url.origin + url.pathname === graph && !url.hash && !url.username && !url.password)
  }
  throw new Error('Graph page limit exceeded. Use a scoped feed for large inventories.')
}
