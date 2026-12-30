import { creationRollback } from '../first-deployment-rollback'
import { appendStep } from '../rollback-journal'
import { expandIdentity, resolveOktaItem, sharedOrgError } from '../okta-environments'
import { guardRemoval } from '../relationships'
const env = '12345678-1234-1234-1234-123456789abc'
const ref = 'canvas:' + env
const login = 'staged-{{environment.key}}@example.com'
const name = 'member-{{environment.id}}'
const run = (type: string, row: Record<string, unknown>, id: string) => ({
  status: 'SUCCEEDED',
  appId: 'okta-identity',
  environmentId: env,
  canvas: { entityType: type },
  previousDeploymentId: null,
  rollbackData: appendStep(
    null,
    'target',
    { previousState: [row], createdIds: [id], createdRuleIds: [id] },
    'sandbox.example',
  ),
})
test('only the identity fields on supported types use the environment binding', () => {
  const out = resolveOktaItem('users', { login, email: login, secondEmail: login }, env)
  expect(out.login).toBe('staged-12345678123412341234123456789abc@example.com')
  expect(out.secondEmail).toBe(login)
  expect(expandIdentity(name, env)).toBe('member-' + env)
  expect(resolveOktaItem('policies', { name }, env).name).toBe('member-'+env)
 expect(resolveOktaItem('features', { name }, env).name).toBe(name)
})
test('shared org validation requires an isolated staged user and rejects activation', () => {
  const f = { login, email: login, status: 'STAGED', sendActivationEmail: false }
  expect(sharedOrgError('users', f)).toBeNull()
  expect(sharedOrgError('users', { ...f, status: 'ACTIVE' })).toBeTruthy()
  expect(sharedOrgError('users', { ...f, sendActivationEmail: true })).toBeTruthy()
})
test('managed groups and rules require symbolic links', () => {
  expect(sharedOrgError('groups', { name, manageMembership: true, memberUserIds: [ref] })).toBeNull()
  expect(sharedOrgError('groups', { name, manageMembership: true, memberUserIds: ['00u123'] })).toBeTruthy()
  const rule = { name, expression: login, status: 'INACTIVE', groupIds: [ref] }
  expect(sharedOrgError('group-rules', rule)).toBeNull()
  expect(sharedOrgError('group-rules', { ...rule, status: 'ACTIVE' })).toBeTruthy()
})
test('rollback requires scoped created identities, exact ids and no prior object', () => {
  const row = { login: expandIdentity(login, env), id: '00u123', existed: false }
  expect(creationRollback(run('users', row, row.id))).toContain('Deactivate')
  expect(creationRollback(run('users', { ...row, existed: true }, row.id))).toBeUndefined()
  expect(creationRollback(run('users', { ...row, login: 'other@example.com' }, row.id))).toBeUndefined()
  expect(creationRollback(run('users', row, '00u321'))).toBeUndefined()
  const rule = { name: expandIdentity(name, env), action: 'created', liveId: '0pr123' }
  expect(creationRollback(run('group-rules', rule, rule.liveId))).toContain('rules')
  expect(creationRollback(run('group-rules', { ...rule, action: 'updated' }, rule.liveId))).toBeUndefined()
})
test('a dependent rolled back in this environment no longer blocks its parent here', async () => {
  const rows = [
    { id: env, name: 'Group', entityType: 'groups', status: 'DEPLOYED', sections: [] },
    {
      id: 'rule',
      name: 'Rule',
      entityType: 'group-rules',
      status: 'DEPLOYED',
      sections: [{ fields: [{ key: 'groupIds', value: [ref] }] }],
    },
  ]
  const result = { canvasId: 'rule', id: 'test', status: 'SUCCEEDED' }
  const db: any = {
    configurationCanvas: { findMany: async () => rows },
    deployment: { findMany: async () => [result] },
  }
  await expect(guardRemoval(db, 'tenant', 'okta-identity', env, 'stage')).rejects.toThrow('dependent')
  result.status = 'ROLLED_BACK'
  await expect(guardRemoval(db, 'tenant', 'okta-identity', env, 'stage')).resolves.toBeUndefined()
  await expect(guardRemoval(db, 'tenant', 'okta-identity', env)).rejects.toThrow('dependent')
})

test('rejects broad active rules and requires one linked target and an exact environment login', () => {
  const rule = {
    name,
    status: 'ACTIVE',
    groupIds: [ref],
    expression: 'user.login == "' + login + '" && user.getInternalProperty("status") == "STAGED"',
  }
  expect(sharedOrgError('group-rules', rule)).toBeNull()
  for (const expression of [
    rule.expression + ' || true',
    'user.login != "' + login + '"',
    'user.login == "real@example.com"',
    'user.login == "a" || true || "' + login + '"',
  ])
    expect(sharedOrgError('group-rules', { ...rule, expression })).toBeTruthy()
  expect(sharedOrgError('group-rules', { ...rule, groupIds: [ref, ref] })).toBeTruthy()
})
test('rejects unscoped resource sets and policies with rules', () => {
  expect(sharedOrgError('resource-sets', { label: name, resources: [ref] })).toBeNull()
  expect(
    sharedOrgError('resource-sets', { label: name, resources: ['https://example.com/api/v1/groups'] }),
  ).toBeTruthy()
  const pol = { name, authServerId: ref, status: 'INACTIVE', rulesJson: '[]' }
  expect(sharedOrgError('auth-server-policies', pol)).toBeNull()
  expect(sharedOrgError('auth-server-policies', { ...pol, status: 'ACTIVE' })).toBeTruthy()
  expect(sharedOrgError('auth-server-policies', { ...pol, rulesJson: '[{}]' })).toBeTruthy()
})
test('rollback rejects shared objects and mismatched SMS template IDs', () => {
  const label = expandIdentity(name, env)
  const set = { id: 'irs123', existed: false, label }
  expect(creationRollback(run('resource-sets', set, set.id))).toContain('resource sets')
  expect(creationRollback(run('resource-sets', { ...set, priorResources: ['a'] }, set.id))).toBeUndefined()
  expect(creationRollback(run('sms-templates', { ...set, name: label }, 'sms456'))).toBeUndefined()
})

test('shared promotion isolates only new unassigned brands, inactive access policies and read-only group roles', () => {
  expect(sharedOrgError('brands', { name })).toBeNull()
  expect(sharedOrgError('brands', { name, emailDomainId: 'custom' })).toBeTruthy()
  const p = { name, type: 'ACCESS_POLICY', status: 'INACTIVE' }
  expect(sharedOrgError('policies', p)).toBeNull()
  expect(sharedOrgError('policies', { ...p, status: 'ACTIVE' })).toBeTruthy()
  expect(sharedOrgError('policies', { ...p, type: 'OKTA_SIGN_ON' })).toBeTruthy()
  expect(sharedOrgError('custom-admin-roles', { label: name, permissions: ['okta.groups.read'] })).toBeNull()
  expect(
    sharedOrgError('custom-admin-roles', { label: name, permissions: ['okta.groups.manage'] }),
  ).toBeTruthy()
  expect(
    sharedOrgError('resource-set-bindings', { role: ref, resourceSet: ref, members: ['00u123'] }),
  ).toBeTruthy()
})
test('the default schema and existing attributes are excluded from scoped rollback', () => {
  const row = {
    schemaType: 'user',
    customTypeId: 'oty1234',
    userTypeId: 'osc1234',
    priorAttributes: { region: null },
  }
  const check = (x: Record<string, unknown>) => creationRollback(run('profile-schemas', x, 'osc1234'))
  expect(check(row)).toContain('attributes')
  expect(check({ ...row, userTypeId: 'default' })).toBeUndefined()
  expect(check({ ...row, priorAttributes: { region: { type: 'string' } } })).toBeUndefined()
  expect(
    sharedOrgError('profile-schemas', { schemaType: 'user', userTypeId: 'default', attributesJson: '{}' }),
  ).toBeTruthy()
})
