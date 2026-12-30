// ========================================================================
// appConfigResources — thin, generic clients for the platform resources the
// generic Configuration Canvas page needs beyond CRUD (which lives in
// configurationCanvasApi): pipeline validate/deploy, deployment status,
// registered components (connections), tags (environments), and users
// (approval dialog).
//
// All requests authenticate with the localStorage 'token' Bearer — the SAME
// source configurationCanvasApi/authFetch use, deliberately NOT the
// tools-integration 'authToken'. None of this is app-specific.
// ========================================================================

import { API_URL } from '@/config'

// ---------------------------------------------------------------------------
// Auth headers (mirrors configurationCanvasApi: 'token' Bearer + XSRF cookie
// echoed back on state-changing requests).
// ---------------------------------------------------------------------------

function getCookie(name: string): string | null {
  const value = `; ${document.cookie}`
  const parts = value.split(`; ${name}=`)
  if (parts.length === 2) return parts.pop()?.split(';').shift() || null
  return null
}

function authHeaders(includeContentType = false, includeCsrf = false): Record<string, string> {
  const token = localStorage.getItem('token') || sessionStorage.getItem('token')
  const headers: Record<string, string> = {}
  if (includeContentType) headers['Content-Type'] = 'application/json'
  if (token) headers['Authorization'] = `Bearer ${token}`
  if (includeCsrf) {
    const csrf = getCookie('XSRF-TOKEN')
    if (csrf) headers['X-XSRF-TOKEN'] = csrf
  }
  return headers
}

async function asJson<T>(res: Response, action: string): Promise<T> {
  if (!res.ok) {
    if (res.status === 401) throw new Error('Unauthorized: Please log in again.')
    const body = await res.json().catch(() => ({}))
    throw new Error((body as { error?: string }).error || `Failed to ${action}: ${res.statusText}`)
  }
  return res.json()
}

// ---------------------------------------------------------------------------
// Live field options — powers `remote-multiselect` fields. Generic: the app's
// options provider decides what `source` means; this just relays it.
// ---------------------------------------------------------------------------

export interface ConfigOptionItem {
  value: string
  label: string
  description?: string
}

/**
 * Fetch live options for a `remote-multiselect` field. The platform resolves the
 * connection and runs the app's options provider server-side, so nothing
 * app-specific lives here. GET /apps/:appId/config-options.
 */
export async function fetchConfigOptions(params: {
  appId: string
  configTypeId: string
  source: string
  environmentId?: string
  query?: string
}): Promise<ConfigOptionItem[]> {
  const qs = new URLSearchParams({ configTypeId: params.configTypeId, source: params.source })
  if (params.environmentId) qs.set('environmentId', params.environmentId)
  if (params.query) qs.set('q', params.query)
  const res = await fetch(
    `${API_URL}/apps/${encodeURIComponent(params.appId)}/config-options?${qs.toString()}`,
    { method: 'GET', headers: authHeaders(), credentials: 'include' },
  )
  const body = await asJson<{ options?: ConfigOptionItem[] }>(res, 'load options')
  return Array.isArray(body.options) ? body.options : []
}

// ---------------------------------------------------------------------------
// Pipeline — validate / deploy / deployment status
// ---------------------------------------------------------------------------

export interface CanvasValidationIssue {
  field?: string
  message: string
  code?: string
}

export interface CanvasValidationResult {
  valid: boolean
  errors: CanvasValidationIssue[]
  warnings: CanvasValidationIssue[]
}

export interface CanvasDeployResponse {
  deploymentId: string
}

export interface DeploymentStatus {
  healthScore?: number | null
  id: string
  status: string
  canvasId?: string
  environmentId?: string
  message?: string
  error?: string
  startedAt?: string
  completedAt?: string
}

/** Statuses at which polling a deployment can stop. */
// Must match the server's DeploymentStatus enum: the SUCCESS terminal is
// SUCCEEDED (NOT "DEPLOYED", which is a canvas status, not a deployment status).
export const TERMINAL_DEPLOYMENT_STATUSES = ['SUCCEEDED', 'FAILED', 'ROLLED_BACK']

export const isDeploymentSettled = (deployment: DeploymentStatus | null): deployment is DeploymentStatus =>
  !!deployment && TERMINAL_DEPLOYMENT_STATUSES.includes(deployment.status)

/** POST /api/pipeline/canvas/:id/validate — requires the canvas to be persisted. */
export async function validateCanvas(canvasId: string): Promise<CanvasValidationResult> {
  // No request body — must NOT send Content-Type: application/json, or Fastify's
  // JSON body parser rejects it with 400 FST_ERR_CTP_EMPTY_JSON_BODY.
  const res = await fetch(`${API_URL}/pipeline/canvas/${canvasId}/validate`, {
    method: 'POST',
    headers: authHeaders(false, true),
    credentials: 'include',
  })
  const result = await asJson<Partial<CanvasValidationResult>>(res, 'validate configuration')
  return {
    valid: result.valid ?? false,
    errors: result.errors ?? [],
    warnings: result.warnings ?? [],
  }
}

/** POST /api/pipeline/canvas/:id/deploy — requires status APPROVED server-side. */
export async function deployCanvas(
  canvasId: string,
  environmentId: string,
  strategy?: string,
): Promise<CanvasDeployResponse> {
  const res = await fetch(`${API_URL}/pipeline/canvas/${canvasId}/deploy`, {
    method: 'POST',
    headers: authHeaders(true, true),
    credentials: 'include',
    body: JSON.stringify({ environmentId, strategy }),
  })
  return asJson<CanvasDeployResponse>(res, 'deploy configuration')
}

/** GET /api/pipeline/deployments/:deploymentId */
export async function getDeployment(deploymentId: string): Promise<DeploymentStatus> {
  const res = await fetch(`${API_URL}/pipeline/deployments/${deploymentId}`, {
    method: 'GET',
    headers: authHeaders(),
    credentials: 'include',
  })
  return asJson<DeploymentStatus>(res, 'fetch deployment status')
}

/**
 * Poll a deployment until it reaches a terminal status or the attempt budget is
 * exhausted. Best-effort: transient fetch errors are swallowed between polls.
 */
export async function pollDeployment(
  deploymentId: string,
  opts: {
    intervalMs?: number
    maxAttempts?: number
    signal?: AbortSignal
    onStatus?: (status: DeploymentStatus | null) => void
  } = {},
): Promise<DeploymentStatus | null> {
  const intervalMs = opts.intervalMs ?? 2000
  const maxAttempts = opts.maxAttempts ?? 30
  let last: DeploymentStatus | null = null
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      if (opts.signal?.aborted) return last
      last = await getDeployment(deploymentId)
      if (opts.signal?.aborted) return last
      opts.onStatus?.(last)
      if (TERMINAL_DEPLOYMENT_STATUSES.includes(last.status)) return last
    } catch {
      if (opts.signal?.aborted) return last
      opts.onStatus?.(null)
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  return last
}

/** A field of a deployed resource, rendered read-only in the View modal. */
export interface DeployedResourceField {
  label: string
  value: string
  /** Masked with a reveal toggle (e.g. a token value). */
  secret?: boolean
  /** Show a copy button. */
  copyable?: boolean
}
/** One resource a deploy produced (e.g. a created HEC token) — name + fields. */
export interface DeployedResource {
  name: string
  fields: DeployedResourceField[]
}
/** App-declared deploy output. `resources` is the generic, UI-rendered part. */
export interface DeploymentArtifacts {
  resources?: DeployedResource[]
  [key: string]: unknown
}

export interface CanvasDeployment {
  creationRollback?: string
  canRemoveCreatedLinks?: boolean
  canRemoveCreatedGroups?: boolean
  healthScore?: number | null
  canvasId?: string
  previousDeploymentId?: string | null
  environmentId?: string
  environment?: { id: string; name: string }
  triggeredBy?: { name?: string; email?: string } | null
  startedAt?: string
  strategy?: string
  error?: string | null
  id: string
  status: string
  completedAt?: string | null
  artifacts?: DeploymentArtifacts | null
}

/** GET /api/pipeline/canvas/:id/deployments — recent deployments, newest first. */
export async function getCanvasDeployments(canvasId: string, limit = 20): Promise<CanvasDeployment[]> {
  const res = await fetch(`${API_URL}/pipeline/canvas/${canvasId}/deployments?limit=${limit}`, {
    method: 'GET',
    headers: authHeaders(),
    credentials: 'include',
  })
  return asJson(res, 'fetch deployments')
}

/**
 * The deployed `resources` from the most recent SUCCEEDED deployment of a canvas
 * (what the View modal shows — e.g. created HEC tokens with their values). Empty
 * when there's no successful deployment or it produced no resources.
 */
export async function getLatestDeployedResources(canvasId: string): Promise<DeployedResource[]> {
  const deployments = await getCanvasDeployments(canvasId, 20)
  const latest = deployments.find((d) => d.status === 'SUCCEEDED' && d.artifacts?.resources?.length)
  return latest?.artifacts?.resources ?? []
}

/** POST /api/pipeline/deployments/:id/rollback — revert a deployment; returns the rollback deployment's id. */
export async function rollbackDeployment(deploymentId: string, reason: string): Promise<{ deploymentId: string }> {
  const res = await fetch(`${API_URL}/pipeline/deployments/${deploymentId}/rollback`, {
    method: 'POST',
    headers: authHeaders(true, true),
    credentials: 'include',
    body: JSON.stringify({ reason }),
  })
  return asJson(res, 'roll back deployment')
}

// ---------------------------------------------------------------------------
// Connections — registered components
// ---------------------------------------------------------------------------

export interface PlatformComponent {
  tags?: Array<{ id: string }>
  id: string
  name?: string
  type?: string
  status?: string
}

/** GET /api/components — all components for the tenant; callers filter by type. */
export async function fetchComponents(): Promise<PlatformComponent[]> {
  const res = await fetch(`${API_URL}/components`, {
    method: 'GET',
    headers: authHeaders(),
    credentials: 'include',
  })
  if (!res.ok) throw new Error('Could not load registered connections')
  const data = await res.json()
  const items = Array.isArray(data) ? data : data?.data
  if (!Array.isArray(items)) throw new Error('Invalid connections response')
  return items
}

// ---------------------------------------------------------------------------
// Tags (environments) and users — for tag selection + the approval dialog.
// ---------------------------------------------------------------------------

export interface PlatformTag {
  id: string
  name: string
  color?: string
}

/** GET /api/tags — token-Bearer (NOT tagApi, which reads the wrong 'authToken'). */
export async function fetchTags(strict = false): Promise<PlatformTag[]> {
  try {
    const res = await fetch(`${API_URL}/tags`, {
      method: 'GET',
      headers: authHeaders(),
      credentials: 'include',
    })
    const data = await asJson<PlatformTag[] | { data: PlatformTag[] }>(res, 'fetch environments')
    const tags = Array.isArray(data) ? data : data?.data
    if (!Array.isArray(tags)) throw new Error('Invalid environment list')
    return tags
  } catch (error) {
    if (strict) throw error
    return []
  }
}

export interface PlatformUser {
  id: string
  name: string
  email: string
  role?: string
}

/** GET /api/users — token-Bearer; used by the approval submission dialog. */
export async function fetchUsers(): Promise<PlatformUser[]> {
  const res = await fetch(`${API_URL}/users`, {
    method: 'GET',
    headers: authHeaders(),
    credentials: 'include',
  })
  const data = await asJson<PlatformUser[] | { data: PlatformUser[] }>(res, 'fetch users')
  return Array.isArray(data) ? data : (data?.data ?? [])
}

export type RelationshipNode={id:string;name:string;type:string;status:string;version?:number;deploymentId?:string}
export type RelationshipGraph={nodes:RelationshipNode[];edges:Array<{from:string;to:string;field:string}>;order:string[];blocked:string[];conflicts:string[]}
export async function fetchRelationships(appId:string, environmentId:string){
 const response=await fetch(API_URL+'/apps/'+encodeURIComponent(appId)+'/relationships?'+new URLSearchParams({environmentId}),{headers:authHeaders(),credentials:'include'})
 return asJson<RelationshipGraph>(response,'load relationships')
}
export type InventoryItem={id:string;label:string;status:string;saved:boolean;seed?:Record<string,unknown>}
export async function fetchInventory(environmentId:string,kind:string,parentId:string){
 const response=await fetch(API_URL+'/apps/okta-identity/inventory?'+new URLSearchParams({environmentId,kind,parentId}),{headers:authHeaders(),credentials:'include'})
 return asJson<{items:InventoryItem[];componentId:string;partial:boolean}>(response,'read inventory')
}

export type PlanProgress = {
  state: string
  note?: string
  outcomes: { id: string; state: string; run?: string; undo?: string }[]
}
async function pipelineRequest<T>(path: string, data?: unknown): Promise<T> {
  const response = await fetch(API_URL + '/pipeline/' + path, {
    credentials: 'include',
    headers: data ? authHeaders(true, true) : authHeaders(),
    ...(data ? { method: 'POST', body: JSON.stringify(data) } : {}),
  })
  return asJson<T>(response, 'check the pipeline')
}
export const startDeploymentPlan = (appId: string, environmentId: string, nodes: RelationshipNode[]) =>
  pipelineRequest<{ id: string }>('plans', {
    appId,
    environmentId,
    steps: nodes.map(({ id, version, deploymentId }) => ({ id, version, deploymentId })),
  })
export const readDeploymentPlan = (id: string, appId: string, environmentId: string) =>
  pipelineRequest<PlanProgress>(
    'plans/' + encodeURIComponent(id) + '?' + new URLSearchParams({ appId, environmentId }),
  )
export const checkOktaOrgs = (source: string, target: string) =>
  pipelineRequest<{ shared: boolean; verified: boolean }>('okta/organization-check?' + new URLSearchParams({ source, target }))
export const checkPromotion = (run: string, targetEnvironmentId: string) =>
  pipelineRequest<{ version: number; groupNames?:string[];entityType?:string }>(
    'deployments/' +
      encodeURIComponent(run) +
      '/promotion-check?' +
      new URLSearchParams({ targetEnvironmentId }),
  )
export const promoteDeployment = (run: string, targetEnvironmentId: string) =>
  pipelineRequest<{ deploymentId: string }>('deployments/' + encodeURIComponent(run) + '/promote', {
    targetEnvironmentId,
  })

export async function readAuth0Directory<T>(signal: AbortSignal, query?: {
  connectionId: string; search: string; page: number
}): Promise<T> {
  const url = API_URL + '/apps/auth0/directory/' + (query ? 'users' : 'connections')
  const res = await fetch(url, {
    signal, credentials: 'include', cache: 'no-store',
    headers: authHeaders(!!query, !!query),
    ...(query ? { method: 'POST', body: JSON.stringify(query) } : {}),
  })
  if (res.status === 404 && !query) throw new Error('Update the Auth0 app and Veltrix server to enable live directory sync.')
  return asJson<T>(res, 'sync the Auth0 directory')
}

export async function readAuth0Access<T>(kind: string, signal: AbortSignal, query: {
  connectionId: string; userId: string; orgId?: string; apiIdentifier?: string
}): Promise<T> {
  const res = await fetch(API_URL + '/apps/auth0/directory/access/' + encodeURIComponent(kind), {
    method: 'POST', credentials: 'include', signal, cache: 'no-store',
    headers: authHeaders(true, true), body: JSON.stringify(query),
  })
  return asJson<T>(res, 'read Auth0 access')
}
