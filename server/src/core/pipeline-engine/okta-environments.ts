// Only these identity fields support environment substitution. Values such as
// credentials, arbitrary JSON, URLs and policy bodies must stay byte-for-byte intact.
const fieldsByType: Record<string, string[]> = {
  users: ['login', 'email'],
  groups: ['name'],
  'group-rules': ['name', 'expression'],
  apps: ['label'],
  brands: ['name'],
  policies: ['name'],
  'custom-admin-roles': ['label'],
  'profile-schemas': [],
  'profile-mappings': [],
  'resource-set-bindings': [],
  'resource-sets': ['label'],
  'auth-server-policies': ['name'],
  'sms-templates': ['name'],
  'app-group-assignments': [],
  'app-user-assignments': [],
  'user-types': ['name', 'displayName'],
  'network-zones': ['name'],
  'behavior-rules': ['name'],
  'device-assurance-policies': ['name'],
  'authorization-servers': ['name', 'audiences'],
  'auth-server-claims': ['name'],
  'auth-server-scopes': ['name'],
}
export const scopedName = (v: unknown): v is string =>
  typeof v === 'string' && /\{\{environment\.(id|key)\}\}/.test(v)
export function expandIdentity(value: string, env: string) {
  if (!scopedName(value)) return value
  if (!env) throw Error('Choose an environment for this configuration.')
  const result = value
    .split('{{environment.id}}')
    .join(env)
    .split('{{environment.key}}')
    .join(env.replace(/-/g, ''))
  if (result.length > 255) throw Error('The environment-specific name exceeds 255 characters.')
  return result
}
export function resolveOktaItem(type: string, fields: Record<string, unknown>, env: string) {
  if (!Object.prototype.hasOwnProperty.call(fieldsByType, type)) return fields
  const result = { ...fields }
  for (const key of fieldsByType[type]) {
    const v = result[key]
    if (typeof v === 'string') result[key] = expandIdentity(v, env)
    else if (Array.isArray(v))
      result[key] = v.map((x) => (typeof x === 'string' ? expandIdentity(x, env) : x))
  }
  return result
}
export function sharedOrgError(type: string, fields: Record<string, unknown>) {
  const unsupported =
    'Both environments use the same Okta connection. This configuration requires a separate org.'
  if (!Object.prototype.hasOwnProperty.call(fieldsByType, type)) return unsupported
  const ref = (v: unknown) => typeof v === 'string' && /^canvas:[0-9a-f-]{36}$/i.test(v)
  const links = (v: unknown) => Array.isArray(v) && v.length > 0 && v.every(ref)
  const off = (v: unknown) => v == null || v === false || v === 'false'
  const name =
    type === 'users'
      ? fields.login
      : type === 'apps' || type === 'resource-sets' || type === 'custom-admin-roles'
        ? fields.label
        : fields.name
  if (type === 'app-group-assignments')
    return ref(fields.appId) && ref(fields.groupId) && !fields.profileJson ? null : unsupported
  if (type === 'app-user-assignments') return ref(fields.appId) && ref(fields.userId) ? null : unsupported
  if (type === 'resource-set-bindings')
    return ref(fields.role) &&
      ref(fields.resourceSet) &&
      Array.isArray(fields.members) &&
      fields.members.length === 1 &&
      ref(fields.members[0])
      ? null
      : unsupported
  if (type === 'profile-schemas' || type === 'profile-mappings') {
    const schema = type === 'profile-schemas'
    if (
      schema
        ? fields.schemaType !== 'user' || !ref(fields.userTypeId)
        : !ref(fields.sourceId) || !ref(fields.targetId)
    )
      return unsupported
    try {
      const properties = JSON.parse(String(schema ? fields.attributesJson : fields.propertiesJson))
      if (!properties || Array.isArray(properties) || Object.keys(properties).length !== 1) return unsupported
      const [key] = Object.keys(properties)
      if (!/^[a-zA-Z][a-zA-Z0-9_]{1,64}$/.test(key)) return unsupported
      const prop = properties[key]
      return (
        schema
          ? prop.type === 'string' &&
            prop.required === false &&
            Object.keys(prop).every((k) => ['type', 'title', 'required'].includes(k))
          : prop.pushStatus === 'PUSH' &&
            /^"[a-zA-Z0-9 _-]{1,64}"$/.test(prop.expression) &&
            Object.keys(prop).length === 2
      )
        ? null
        : unsupported
    } catch {
      return unsupported
    }
  }
  if (!scopedName(name)) return 'Include {{environment.id}} in the name or login to isolate environments.'
  switch (type) {
    case 'custom-admin-roles':
      return Array.isArray(fields.permissions) &&
        fields.permissions.length === 1 &&
        fields.permissions[0] === 'okta.groups.read'
        ? null
        : unsupported
    case 'brands':
      return !fields.emailDomainId && !fields.customPrivacyPolicyUrl && !fields.themeConfigJson
        ? null
        : unsupported
    case 'policies':
      return fields.type === 'ACCESS_POLICY' &&
        fields.status === 'INACTIVE' &&
        !fields.settingsJson &&
        (!fields.rulesJson || fields.rulesJson === '[]') &&
        (!fields.groupIncludeIds || (Array.isArray(fields.groupIncludeIds) && !fields.groupIncludeIds.length))
        ? null
        : unsupported
    case 'users':
      return fields.status === 'STAGED' &&
        off(fields.sendActivationEmail) &&
        fields.email === fields.login &&
        !fields.secondEmail &&
        !fields.mobilePhone
        ? null
        : unsupported
    case 'groups':
      return off(fields.manageMembership) || links(fields.memberUserIds)
        ? null
        : 'Link managed membership to saved users in the destination.'
    case 'auth-server-policies':
      return fields.status === 'INACTIVE' &&
        ref(fields.authServerId) &&
        (!fields.rulesJson || fields.rulesJson === '[]') &&
        (!fields.clientInclude || (Array.isArray(fields.clientInclude) && !fields.clientInclude.length))
        ? null
        : unsupported
    case 'resource-sets':
      return links(fields.resources) ? null : unsupported
    case 'sms-templates':
      return fields.type === 'SMS_VERIFY_CODE' ? null : unsupported
    case 'group-rules':
      if (fields.status === 'ACTIVE')
        return links(fields.groupIds) &&
          (fields.groupIds as unknown[]).length === 1 &&
          scopedName(fields.expression) &&
          isolatedRuleLogin(fields.expression)
          ? null
          : unsupported
      return fields.status === 'INACTIVE' && links(fields.groupIds) && scopedName(fields.expression)
        ? null
        : unsupported
    case 'apps':
      return fields.name === 'bookmark' &&
        fields.signOnMode === 'BOOKMARK' &&
        !fields.accessPolicyId &&
        !fields.credentialsJson
        ? null
        : unsupported
    case 'network-zones':
    case 'behavior-rules':
      return fields.status === 'INACTIVE' ? null : unsupported
    case 'authorization-servers':
      return fields.status === 'INACTIVE' &&
        Array.isArray(fields.audiences) &&
        fields.audiences.length > 0 &&
        fields.audiences.every(scopedName)
        ? null
        : unsupported
    case 'auth-server-claims':
      return fields.status === 'INACTIVE' && ref(fields.authServerId) ? null : unsupported
    case 'auth-server-scopes':
      return ref(fields.authServerId) && off(fields.default) && fields.metadataPublish === 'NO_CLIENTS'
        ? null
        : unsupported
    case 'user-types':
      return scopedName(fields.displayName) ? null : unsupported
    case 'device-assurance-policies':
      return null
    default:
      return unsupported
  }
}

/** Accept a single literal login only. Never interpolate a general predicate into a shared org. */
export function isolatedRuleLogin(expression: unknown) {
  if (typeof expression !== 'string') return
  return /^user\.login == "([A-Za-z0-9._+{}-]+@[A-Za-z0-9.-]+)"(?: && user\.getInternalProperty\("status"\) == "(?:STAGED|ACTIVE|PROVISIONED)")?$/.exec(
    expression,
  )?.[1]
}
