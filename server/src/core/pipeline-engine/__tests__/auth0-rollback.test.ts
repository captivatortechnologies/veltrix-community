import { creationRollback, matchesRemovedObject, retryableActionRemoval } from '../first-deployment-rollback'

const run = (entityType: string, ...previous: unknown[]) => ({
  appId: 'auth0',
  previousDeploymentId: null,
  status: 'SUCCEEDED',
  environmentId: '01234567-89ab-cdef-0123-456789abcdef',
  canvas: { entityType },
  rollbackData: {
    veltrixUndoVersion: 1,
    steps: [{ componentId: 'tenant', hostname: 'example.auth0.com', payload: { previous } }],
  },
})

const role = { roleId: 'rol_1234567', name: 'test', priorRole: null, priorPermissions: [] }

test('limits retry to a single new Action without binding changes', () => {
  const action = { name: 'draft', actionId: 'a12345678', priorAction: null, triggerId: 'post-login',
    priorBindings: [], priorDeployed: false, bindingsChanged: false }
  const receipt = run('actions', action)
  expect(creationRollback(receipt)).toContain('unbound')
  expect(retryableActionRemoval(receipt)).toBe(false)
  const retry = (...items: unknown[]) => retryableActionRemoval({ ...run('actions', ...items), status: 'ROLLING_BACK' })
  expect(retry(action)).toBe(true)
  expect(retry(action, { ...action, actionId: 'a23456789' })).toBe(false)
  for (const change of [{ bindingsChanged: true }, { priorAction: {} }, { priorDeployed: true }, { bindingsChanged: undefined }]) {
    expect(creationRollback(run('actions', { ...action, ...change }))).toBeUndefined()
    expect(retry({ ...action, ...change })).toBe(false)
  }
})

test('validates client grant and custom domain creation receipts', () => {
  const grant = { key: JSON.stringify(['client', 'https://example.invalid']), grantId: 'cgr_123456', prior: null }
  expect(creationRollback(run('client-grants', grant))).toContain('client grants')
  expect(creationRollback(run('client-grants', { ...grant, key: 'invalid' }))).toBeUndefined()
  expect(creationRollback(run('client-grants', { ...grant, prior: {} }))).toBeUndefined()
  const domain = { customDomainId: 'cd_12345678', domain: 'test.example.invalid', prior: null }
  expect(creationRollback(run('custom-domains', domain))).toContain('pending')
  expect(creationRollback(run('custom-domains', { ...domain, customDomainId: null }))).toBeUndefined()
  expect(creationRollback(run('custom-domains', { ...domain, prior: {} }))).toBeUndefined()
})

test('only a matching removal can close an incident', () => {
  const source = { ...run('roles', role), status: 'ROLLED_BACK' }
  const issue = { configTypeId: 'roles', componentId: 'tenant', targetHostname: 'example.auth0.com' }
  expect(matchesRemovedObject(source, issue)).toBe(true)
  expect(matchesRemovedObject(source, { ...issue, componentId: 'other' })).toBe(false)
  expect(matchesRemovedObject(source, { ...issue, targetHostname: 'other.auth0.com' })).toBe(false)
  expect(matchesRemovedObject(source, { ...issue, configTypeId: 'clients' })).toBe(false)
  expect(matchesRemovedObject({ ...source, status: 'FAILED' }, issue)).toBe(false)
  expect(matchesRemovedObject({ ...source, previousDeploymentId: 'prior' }, issue)).toBe(false)
})

test('first Auth0 rollback requires a complete journal of creations', () => {
  expect(creationRollback(run('roles', role))).toContain('Auth0')
  expect(creationRollback(run('organizations', { name: 'test', orgId: 'org_1234567', priorOrg: null, priorConnections: [] }))).toContain('Auth0')
  for (const [type, key] of [['clients', 'clientId'], ['resource-servers', 'resourceServerId'], ['connections', 'connectionId']]) {
    const item = { name: 'test', [key]: 'con_1234567', prior: null }
    expect(creationRollback(run(type, item))).toContain('Auth0')
    expect(creationRollback(run(type, { ...item, prior: {} }))).toBeUndefined()
  }
})

test('refuses incomplete, ambiguous, modified and unrelated receipts', () => {
  const good = run('roles', role)
  for (const record of [
    run('roles'), run('roles', role, role), run('roles', null), run('roles', { ...role, roleId: '../bad' }),
    run('roles', { ...role, priorRole: undefined }), run('roles', { ...role, priorPermissions: ['read'] }),
    run('roles', role, { ...role, roleId: 'rol_2345678', priorRole: {} }),
    run('clients', role), run('actions', role),
    { ...good, previousDeploymentId: 'older' }, { ...good, status: 'FAILED' },
    { ...good, rollbackData: { veltrixUndoVersion: 1, steps: [null] } },
    { ...good, rollbackData: { veltrixUndoVersion: 1, steps: [...good.rollbackData.steps, ...good.rollbackData.steps] } },
  ]) expect(creationRollback(record)).toBeUndefined()
})

test('organization branding requires a full pair of colors for one organization', () => {
  const payload = { kind: 'organization-colors', organizationId: 'org_1234567', prior: { primary: '#012345', page_background: '#ffffff' } }
  const receipt = (value: unknown) => ({ ...run('branding'), rollbackData: { veltrixUndoVersion: 1,
    steps: [{ componentId: 'tenant', hostname: 'example.auth0.com', payload: value }] } })
  expect(creationRollback(receipt(payload))).toContain('Restore')
  for (const invalid of [null, { ...payload, kind: 'tenant' }, { ...payload, organizationId: '../foo' },
    { ...payload, prior: { primary: '#eeeeee' } }, { priorBranding: {} }])
    expect(creationRollback(receipt(invalid))).toBeUndefined()
})

test('only the reviewed Auth0 user and exact assignment can be undone', () => {
  const base = run('user-roles')
  const link = JSON.stringify({ path: '/users/auth0%7Csample/roles', body: { roles: ['rol_01234567'] } })
  const payload = { kind: 'user-roles', userId: 'auth0|sample', previous: false, changed: true, link }
  const receipt = (value: unknown) => ({ ...base, rollbackData: { veltrixUndoVersion: 1,
    steps: [{ componentId: 'tenant', hostname: 'example.auth0.com', payload: value }] } })
  expect(creationRollback(receipt(payload))).toContain('Remove')
  for (const invalid of [{ ...payload, changed: false }, { ...payload, userId: 'auth0|other' },
    { ...payload, link: '{}' }, { ...payload, previous: undefined }])
    expect(creationRollback(receipt(invalid))).toBeUndefined()
})
