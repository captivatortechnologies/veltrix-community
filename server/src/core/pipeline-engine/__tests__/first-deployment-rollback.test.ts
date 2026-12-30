import { canRemoveCreatedGroups } from '../first-deployment-rollback'
import { appendStep } from '../rollback-journal'

const entry = { id: '00gexample', existed: false, managedMembership: false, name: 'Example' }
function run(item = entry) {
  return { appId: 'okta-identity', canvas: { entityType: 'groups' }, previousDeploymentId: null, status: 'SUCCEEDED',
    rollbackData: appendStep(null, 'test', { createdIds: [entry.id], previousState: [item] }, 'tenant.example') }
}

it('permits a complete scoped record of newly created unmanaged groups', () => {
  expect(canRemoveCreatedGroups(run())).toBe(true)
})
it('rejects pre-existing groups, membership changes and unrelated targets', () => {
  for (const row of [
    run({ ...entry, existed: true }), run({ ...entry, managedMembership: true }), run({ ...entry, id: '00gother' }),
    { ...run(), rollbackData: {} }, { ...run(), rollbackData: { veltrixUndoVersion: 1, steps: [] } },
    { ...run(), canvas: { entityType: 'users' } }, { ...run(), appId: 'other' },
    { ...run(), status: 'FAILED' }, { ...run(), previousDeploymentId: 'previous' },
  ]) expect(canRemoveCreatedGroups(row)).toBe(false)
})
