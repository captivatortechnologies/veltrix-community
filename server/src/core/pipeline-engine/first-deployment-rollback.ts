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

// A first run in a shared org may undo only a complete journal of creations.
// Scope the identity to the recorded environment and never infer ownership from a display name alone.
export function creationRollback(run: RecordedRun & { environmentId?: string }): string | undefined {
  const type = run.canvas?.entityType,
    env = run.environmentId
  if (
    !type ||
    !env ||
    !/^([a-f0-9-]{36})$/i.test(env) ||
    run.status !== 'SUCCEEDED' ||
    run.appId !== 'okta-identity' ||
    run.previousDeploymentId
  )
    return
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
