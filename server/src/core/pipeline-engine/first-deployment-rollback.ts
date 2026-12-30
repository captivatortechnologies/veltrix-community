import { readJournal } from './rollback-journal'

// A first run has no predecessor. Only offer removal when every recorded
// operation created an unmanaged Okta group and no prior profile is involved.
type RecordedRun = {
  appId: string
  previousDeploymentId: string | null
  status: string
  rollbackData: unknown
  canvas?: { entityType: string }
}

export function canRemoveCreatedGroups(run: RecordedRun): boolean {
  return run.status === 'SUCCEEDED' && isCreatedGroupJournal(run)
}

export function isCreatedGroupJournal(run: RecordedRun): boolean {
  if (run.previousDeploymentId || run.appId !== 'okta-identity' || run.canvas?.entityType !== 'groups')
    return false
  try {
    const log = readJournal(run.rollbackData)
    return (
      !!log?.steps.length &&
      log.steps.every(({ payload, hostname }) => {
        const data = payload as {
          createdIds?: string[]
          previousState?: Array<{
            id: string
            name: string
            existed: boolean
            managedMembership: boolean
          }>
        }
        const ids = data?.createdIds
        const prior = data?.previousState
        return (
          !!hostname &&
          Array.isArray(ids) &&
          ids.length > 0 &&
          new Set(ids).size === ids.length &&
          Array.isArray(prior) &&
          prior.length === ids.length &&
          prior.every(
            (item, i) =>
              item.existed === false &&
              item.managedMembership === false &&
              !!item.name &&
              item.id === ids[i] &&
              /^00g[a-zA-Z0-9]+$/.test(item.id),
          )
        )
      })
    )
  } catch {
    return false
  }
}

export function canRemoveCreatedLinks(run: RecordedRun) {
  const kind =
    run.canvas?.entityType === 'app-user-assignments'
      ? 'users'
      : run.canvas?.entityType === 'app-scope-grants'
        ? 'grants'
        : undefined
  if (!kind || run.status !== 'SUCCEEDED' || run.previousDeploymentId || run.appId !== 'okta-identity')
    return false
  try {
    const log = readJournal(run.rollbackData)
    return (
      !!log?.steps.length &&
      log.steps.every(({ payload, hostname }) => {
        const data = payload as {
          kind: string
          issuer: string
          links: Array<{ created: boolean; appId: string; target: string; id: string; createdAt?: string }>
        }
        return (
          !!hostname &&
          data.kind === kind &&
          data.issuer === 'https://' + hostname &&
          Array.isArray(data.links) &&
          data.links.some((x) => x.created === true) &&
          data.links.every(
            (x) =>
              typeof x.created === 'boolean' &&
              /^0oa[a-zA-Z0-9_-]+$/.test(x.appId) &&
              /^[a-zA-Z0-9_-]+$/.test(x.id) &&
              (kind === 'users'
                ? x.id === x.target && /^00u[a-zA-Z0-9_-]+$/.test(x.target) && (!x.created || !!x.createdAt)
                : /^okta\.[a-zA-Z0-9.]+\.read$/.test(x.target)),
          )
        )
      })
    )
  } catch {
    return false
  }
}

// Only a single, target-bound Auth0 receipt can undo a first deployment.
// An absent snapshot property is not proof that the object was created.
function auth0Creation(type: string, journal: unknown): string | undefined {
  if (['enterprise-groups', 'users', 'user-roles', 'user-permissions', 'organization-members', 'organization-member-roles'].includes(type)) {
    try {
      const log = readJournal(journal)
      if (log?.steps.length !== 1 || !log.steps[0].hostname?.trim() || !log.steps[0].componentId) return
      const data = log.steps[0].payload as {
        kind: string; userId: string; marker?: string; before?: Record<string, unknown>
        link?: string; changed?: boolean; previous?: boolean
      }
      if (data.kind !== type || typeof data.userId !== 'string' || (type === 'enterprise-groups' ? !/^[\w-]{18,26}$/.test(data.userId) : !/^[^|\s/?#]+\|[^\s/?#]{1,240}$/.test(data.userId))) return
      if (type === 'users') {
        if (data.marker) {
          if (!/^auth0\|[\w-]{4,64}$/.test(data.userId) || !/^[\da-f-]{36}$/i.test(data.marker) || data.before) return
          return 'Delete the newly provisioned Auth0 user only if still blocked, unused and unassigned.'
        }
        if (!data.before || !Object.keys(data.before).length || !Object.entries(data.before).every(([k, v]) => {
          if (k === 'blocked') return typeof v === 'boolean'
          if (k === 'user_metadata') return !!v && typeof v === 'object' && !Array.isArray(v) &&
            Object.entries(v).length === 1 && Object.entries(v).every(([key, value]) =>
              /^[a-zA-Z][\w-]{0,63}$/.test(key) && (typeof value === 'string' || value === null))
          return ['name','nickname'].includes(k) && typeof v === 'string' && !!v
        })) return
        return 'Restore only the reviewed Auth0 user fields from the saved snapshot.'
      }
      if (data.changed !== true || typeof data.previous !== 'boolean' || typeof data.link !== 'string') return
      const { path, body } = JSON.parse(data.link)
      const id = encodeURIComponent(data.userId)
      if (type === 'user-permissions') {
        const permission = body.permissions?.[0]
        if (path !== '/users/' + id + '/permissions' || body.permissions.length !== 1 ||
            !permission.permission_name || !permission.resource_server_identifier) return
      } else if (type === 'organization-members') {
        if (!/^\/organizations\/org_[\w-]{5,100}\/members$/.test(path) || body.members.length !== 1 || body.members[0] !== data.userId) return
      } else {
        if (body.roles.length !== 1 || !/^rol_[\w-]{5,100}$/.test(body.roles[0])) return
        if (type === 'enterprise-groups') {
          if (path !== '/groups/' + id + '/roles' && (!/^\/organizations\/org_[\w-]{5,100}\/groups\//.test(path) ||
              path.split('/').length !== 6 || !path.endsWith('/groups/' + id + '/roles'))) return
        } else if (type === 'user-roles' ? path !== '/users/' + id + '/roles' :
          !/^\/organizations\/org_[\w-]{5,100}\/members$/.test(path.split('/').slice(0,4).join('/')) ||
          path !== path.split('/').slice(0,4).join('/') + '/' + id + '/roles') return
      }
      return data.previous ? 'Restore the removed Auth0 user assignment.' : 'Remove only the Auth0 user assignment added by this deployment.'
    } catch { return }
  }
  if (type === 'branding') {
    try {
      const log = readJournal(journal)
      if (log?.steps.length !== 1 || !log.steps[0].hostname?.trim() || !log.steps[0].componentId) return
      const data = log.steps[0].payload as { kind: string; organizationId: string; prior: Record<string, unknown> }
      const color = (v: unknown) => typeof v === 'string' && /^#[a-fA-F0-9]{6}$/.test(v)
      if (data.kind !== 'organization-colors' || typeof data.organizationId !== 'string' ||
          !/^org_[a-zA-Z0-9_-]{5,100}$/.test(data.organizationId) || !color(data.prior.primary) ||
          !color(data.prior.page_background) || Object.keys(data.prior).length !== 2) return
      return 'Restore the original colors for Auth0 organization ' + data.organizationId + '. Tenant branding stays unchanged.'
    } catch { return }
  }
  const kinds = new Map([
    ['roles', ['roleId', 'priorRole', 'rol_', 'priorPermissions']],
    ['organizations', ['orgId', 'priorOrg', 'org_', 'priorConnections']],
    ['clients', ['clientId', 'prior', '']],
    ['connections', ['connectionId', 'prior', 'con_']],
    ['resource-servers', ['resourceServerId', 'prior', '']],
    ['actions', ['actionId', 'priorAction', '']],
    ['client-grants', ['grantId', 'prior', 'cgr_']],
    ['custom-domains', ['customDomainId', 'prior', 'cd_']],
  ])
  const kind = kinds.get(type)
  if (!kind) return
  const [key, snapshot, prefix, links] = kind
  try {
    const log = readJournal(journal)
    if (log?.steps.length !== 1 || !log.steps[0].hostname?.trim()) return
    const { previous } = log.steps[0].payload as { previous: Record<string, unknown>[] }
    if (!Array.isArray(previous) || !previous.length) return
    const ids = new Set<string>()
    for (const entry of previous) {
      const id = entry[key]
      if (typeof id !== 'string' || !id.startsWith(prefix) || !/^[\w-]{8,128}$/.test(id) || ids.has(id)) return
      if (entry[snapshot] !== null) return
      if (type === 'client-grants') {
        if (typeof entry.key !== 'string') return
        const pair: unknown = JSON.parse(entry.key)
        if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(v => typeof v === 'string' && v.trim())) return
      } else if (type === 'custom-domains') {
        if (typeof entry.domain !== 'string' || !entry.domain.includes('.')) return
      } else if (typeof entry.name !== 'string' || !entry.name.trim()) return
      if (type === 'actions' && (entry.bindingsChanged !== false || entry.priorDeployed !== false ||
        typeof entry.triggerId !== 'string' || !entry.triggerId || !Array.isArray(entry.priorBindings))) return
      const related = links && entry[links]
      if (links && (!Array.isArray(related) || related.length)) return
      ids.add(id)
    }
    if (type === 'custom-domains') return 'Remove only pending, non-default Auth0 domains created by this deployment.'
    if (type === 'actions') return 'Remove the new unbound Auth0 Actions without changing the login flow.'
    if (type === 'client-grants') return 'Remove the new Auth0 client grants. The application and API will remain.'
    return `Remove the Auth0 ${type.replace('-', ' ')} created by this deployment. Check for new assignments first.`
  } catch {
    return
  }
}

// Retry only an unbound single-Action removal. The handler reads current
// bindings again before deletion. A failed rollback must never redeploy code.
export function retryableActionRemoval(run: RecordedRun): boolean {
  if (run.appId !== 'auth0' || run.status !== 'ROLLING_BACK' || run.previousDeploymentId ||
      run.canvas?.entityType !== 'actions' || !auth0Creation('actions', run.rollbackData)) return false
  const step = readJournal(run.rollbackData)!.steps[0]
  return (step.payload as { previous: unknown[] }).previous.length === 1
}

export function matchesRemovedObject(
  source: RecordedRun,
  incident: { configTypeId: string; componentId: string | null; targetHostname?: string | null },
): boolean {
  const type = source.canvas?.entityType
  if (source.status !== 'ROLLED_BACK' || source.previousDeploymentId || !type || type !== incident.configTypeId) return false
  if (source.appId === 'auth0') {
    if (!auth0Creation(type, source.rollbackData)) return false
  } else if (!isCreatedGroupJournal(source)) return false
  return !!readJournal(source.rollbackData)?.steps.some(step =>
    step.componentId === incident.componentId && (!incident.targetHostname || step.hostname === incident.targetHostname),
  )
}

// First-run recovery requires a complete creation journal or a scoped, reversible snapshot.
// Scope the identity to the recorded environment and never infer ownership from a display name alone.
export function creationRollback(run: RecordedRun & { environmentId?: string }): string | undefined {
  const type = run.canvas?.entityType,
    env = run.environmentId
  if (
    !type ||
    !env ||
    !/^([a-f0-9-]{36})$/i.test(env) ||
    run.status !== 'SUCCEEDED' ||
    run.previousDeploymentId
  )
    return
  if (run.appId === 'auth0') return auth0Creation(type, run.rollbackData)
  if (run.appId !== 'okta-identity') return
  const actions: Record<string, string> = {
    brands: 'Remove the new brand after verifying it has no attached domains.',
    policies: 'Remove the newly created application policy. Check for assignments first.',
    'custom-admin-roles': 'Remove the new group reader role after removing bindings.',
    'resource-set-bindings': 'Remove only the recorded role binding. The groups and role stay in place.',
    'profile-schemas': 'Remove only the newly added attributes from the custom user type.',
    'profile-mappings': 'Remove the new property mapping from the recorded app and user type.',
    users: 'Deactivate the staged users created by this deployment. Their accounts will be retained in Okta.',
    groups: 'Remove the groups created by this deployment, including their static memberships.',
    'group-rules':
      'Remove the group rules created by this deployment. Active rules also undo rule-assigned memberships.',
    'resource-sets': 'Remove the resource sets created by this deployment.',
    'sms-templates': 'Remove the SMS templates created by this deployment.',
    'auth-server-policies': 'Remove the policies created on the isolated authorization server.',
    apps: 'Deactivate and remove the bookmark apps created by this deployment.',
    'app-group-assignments': 'Unassign only the groups linked to applications by this deployment.',
    'user-types': 'Remove the user types created by this deployment.',
    'network-zones': 'Remove the network zones created by this deployment.',
    'behavior-rules': 'Remove the behaviors created by this deployment.',
    'device-assurance-policies': 'Remove the device assurance policies created by this deployment.',
    'authorization-servers': 'Remove the authorization servers created by this deployment.',
    'auth-server-claims': 'Remove the claims created by this deployment.',
    'auth-server-scopes': 'Remove the scopes created by this deployment.',
  }
  if (!Object.prototype.hasOwnProperty.call(actions, type)) return
  const log = readJournal(run.rollbackData)
  if (!log || log.steps.length !== 1 || !log.steps[0].hostname) return
  const data = log.steps[0].payload as {
    previousState?: Record<string, unknown>[]
    createdPolicyIds?: unknown[]
    createdRuleIds?: unknown[]
    createdIds?: unknown[]
  }
  const rows = data?.previousState
  if (!Array.isArray(rows) || !rows.length) return
  const valid = (v: unknown, prefix = '') =>
    typeof v === 'string' && v.startsWith(prefix) && /^[a-zA-Z0-9_-]{4,128}$/.test(v)
  const scoped = (s: unknown) =>
    typeof s === 'string' && (s.includes(env) || s.includes(env.replace(/-/g, '')))
  const ids =
    type === 'group-rules'
      ? data.createdRuleIds
      : type === 'auth-server-policies' || type === 'policies'
        ? data.createdPolicyIds
        : data.createdIds
  if (type === 'profile-schemas' || type === 'profile-mappings' || type === 'resource-set-bindings') {
    if (rows.length !== 1) return
    const x = rows[0]
    if (!x) return
    if (type === 'resource-set-bindings') {
      if (
        x.existed !== false ||
        !valid(x.role, 'cr0') ||
        !(valid(x.resourceSet, 'iam') || valid(x.resourceSet, 'irs')) ||
        !Array.isArray(x.members) ||
        x.members.length !== 1 ||
        !/^https:\/\/[a-z0-9.-]+\/api\/v1\/groups\/00g[\w-]+$/.test(String(x.members[0]))
      )
        return
    } else {
      const schema = type === 'profile-schemas'
      if (
        schema
          ? x.schemaType !== 'user' || !valid(x.userTypeId, 'osc') || !valid(x.customTypeId, 'oty')
          : !valid(x.sourceId, '0oa') || !valid(x.targetId, 'oty') || !valid(x.mappingId, 'prm')
      )
        return
      const prior = schema ? x.priorAttributes : x.priorProperties
      if (!prior || typeof prior !== 'object' || Array.isArray(prior) || Object.keys(prior).length !== 1)
        return
      const [old] = Object.values(prior)
      if (schema ? old !== null : !(old && old.expression === null && old.pushStatus === null)) return
    }
  } else if (type === 'app-group-assignments') {
    if (!rows.every((x) => x?.existed === false && valid(x.appId, '0oa') && valid(x.groupId, '00g'))) return
  } else {
    if (!Array.isArray(ids) || ids.length !== rows.length || new Set(ids).size !== ids.length) return
    if (
      !rows.every((x, i) => {
        if (!x || x.prior != null || !valid(ids[i])) return false
        if (type === 'group-rules') return x.action === 'created' && x.liveId === ids[i] && scoped(x.name)
        if (x.existed !== false || x.id !== ids[i]) return false
        if (type === 'custom-admin-roles')
          return (
            scoped(x.label) &&
            x.priorPermissions == null &&
            Array.isArray(x.permissions) &&
            x.permissions.length === 1 &&
            x.permissions[0] === 'okta.groups.read'
          )
        if (type === 'brands') return scoped(x.name) && x.priorBrand == null && x.priorTheme == null
        if (type === 'policies')
          return (
            x.type === 'ACCESS_POLICY' &&
            scoped(x.name) &&
            !x.priorPolicy &&
            Array.isArray(x.rules) &&
            !x.rules.length
          )
        if (type === 'auth-server-policies')
          return (
            valid(x.authServerId, 'aus') &&
            scoped(x.name) &&
            x.priorPolicy == null &&
            Array.isArray(x.rules) &&
            x.rules.length === 0
          )
        if (type === 'resource-sets') return scoped(x.label) && x.priorResources == null
        if (type === 'apps') return x.signOnMode === 'BOOKMARK' && valid(x.id, '0oa') && scoped(x.label)
        if (type === 'users') return valid(x.id, '00u') && scoped(x.login)
        if (type === 'groups') return valid(x.id, '00g') && x.managedMembership === true && scoped(x.name)
        if (type === 'auth-server-claims' || type === 'auth-server-scopes')
          return valid(x.authServerId, 'aus') && scoped(x.name)
        return scoped(x.name)
      })
    )
      return
  }
  return actions[type]
}
