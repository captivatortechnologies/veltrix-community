import { buildRelationships, bindReferences } from '../relationships'
import { canRemoveCreatedLinks } from '../first-deployment-rollback'
import { appendStep } from '../rollback-journal'
import type { CanvasSnapshot } from '../types'
const id = (n: number) => '11111111-1111-4111-8111-11111111111' + n
const ref = (n: number) => 'canvas:' + id(n)
const row = (n: number, entityType: string, fields: Record<string, unknown> = {}) => ({
  id: id(n),
  name: 'Example',
  entityType,
  status: 'DRAFT',
  sections: [{ fields: Object.entries(fields).map(([key, value]) => ({ key, value })) }],
})
const run = (n: number, liveId: string) => ({
  canvasId: id(n),
  status: 'SUCCEEDED',
  rolledBackAt: null,
  rollbackData: appendStep(null, 'test', {
    previousState: [{ id: liveId, prior: { client_secret: 'private' } }],
  }),
})
test('orders a group and its assignment after its user, without returning values', () => {
  const plan = buildRelationships(
    'okta-identity',
    [
      row(3, 'app-group-assignments', { groupId: '00gTest' }),
      row(2, 'groups', { memberUserIds: [ref(1)] }),
      row(1, 'users'),
    ],
    [run(2, '00gTest')],
  )
  expect(plan.graph.order).toEqual([id(1), id(2), id(3)])
  expect(JSON.stringify(plan.graph)).not.toMatch(/00gTest|private/)
})
test('blocks cycles, unresolved references and their dependents without revealing missing IDs', () => {
  const plan = buildRelationships(
    'some-app',
    [
      row(1, 'a', { source: ref(2) }),
      row(2, 'a', { source: ref(1) }),
      row(3, 'a', { source: ref(4) }),
      row(5, 'a', { source: ref(3) }),
    ],
    [],
  )
  expect(plan.graph.order).toEqual([])
  expect(plan.graph.blocked).toHaveLength(4)
  expect(JSON.stringify(plan.graph)).not.toContain(id(4))
})
test('active rules and a static membership owner conflict', () => {
  const { graph } = buildRelationships(
    'okta-identity',
    [
      row(1, 'groups', { manageMembership: true }),
      row(2, 'group-rules', { status: 'ACTIVE', groupIds: [ref(1)] }),
    ],
    [],
  )
  expect(graph.conflicts.sort()).toEqual([id(1), id(2)])
})
test('maps the same symbolic link using the target environment without changing saved fields', () => {
  const rows = [row(1, 'users'), row(2, 'groups', { memberUserIds: [ref(1)] })]
  const snapshot = { canvasId: id(2), items: [{ fields: { memberUserIds: [ref(1)] } }] } as CanvasSnapshot
  for (const live of ['00uDev', '00uStage']) {
    const p = buildRelationships('okta-identity', rows, [run(1, live)])
    expect(bindReferences(snapshot, p).items[0].fields.memberUserIds).toEqual([live])
  }
  expect(snapshot.items[0].fields.memberUserIds).toEqual([ref(1)])
  expect(() => bindReferences(snapshot, buildRelationships('okta-identity', rows, []))).toThrow()
})
test('allows only recorded first-run direct assignments to be removed', () => {
  const log = (created: boolean) =>
    appendStep(
      null,
      'one',
      {
        issuer: 'https://org.okta.com',
        kind: 'users',
        links: [{ appId: '0oaTest', target: '00uTest', id: '00uTest', createdAt: '2026-01-01', created }],
      },
      'org.okta.com',
    )
  const r = {
    canvas: { entityType: 'app-user-assignments' },
    status: 'SUCCEEDED',
    appId: 'okta-identity',
    previousDeploymentId: null,
    rollbackData: log(true),
  }
  expect(canRemoveCreatedLinks(r)).toBe(true)
  expect(canRemoveCreatedLinks({ ...r, rollbackData: log(false) })).toBe(false)
  expect(canRemoveCreatedLinks({ ...r, appId: 'other' })).toBe(false)
})
