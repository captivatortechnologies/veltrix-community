import { runPlan, reviewPlan, reviewPromotion, type DeploymentPlan } from '../deployment-plan'

function oktaPair(db: any, shared: boolean) {
  db.component = {
    findMany: async ({ where }: any) => {
      const id = shared ? 'same' : where.tags.some.tagId
      return [{ id, hostname: id + '.okta.com', credentialId: id, toolId: 'tool' }]
    },
  }
  db.credential = {
    findFirst: async ({ where }: any) => ({
      endpoint: 'https://' + where.id + '.okta.com',
      apiToken: 'test',
    }),
  }
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) => new Response(JSON.stringify({ id: new URL(String(url)).hostname })))
}
afterEach(() => {
  jest.restoreAllMocks()
})
function fixture() {
  const rows = [1, 2, 3].map((n) => ({
    id: String(n),
    name: 'Step ' + n,
    version: 2,
    status: 'APPROVED',
    entityType: 'apps',
    sections: [] as any[],
  }))
  const plan: DeploymentPlan = {
    appId: 'okta-identity',
    environmentId: 'test',
    customerId: 'tenant',
    userId: 'reviewer',
    steps: rows.map(({ id, version }) => ({ id, version })),
  }
  const runs: any[] = []
  const db: any = {
    appInstallation: { findFirst: async () => ({ id: 'app' }) },
    tag: { findFirst: async () => ({ id: 'test' }) },
    configurationCanvas: {
      findMany: async () => rows,
      count: async () => rows.filter((r) => r.status === 'APPROVED').length,
    },
    deployment: {
      findMany: async () => runs,
      findFirst: async ({ where }: any) => runs.find((r) => r.id === where.id),
    },
  }
  const service: any = {
    deploy: jest.fn(async (id: string) => {
      const run = { id: 'run' + id, canvasId: id, status: id === '3' ? 'ROLLED_BACK' : 'SUCCEEDED' }
      rows[Number(id) - 1].status = 'DEPLOYED'
      runs.push(run)
      return run.id
    }),
    rollback: jest.fn(async (id: string) => {
      runs.push({ id: 'undo' + id, status: 'ROLLED_BACK' })
      return 'undo' + id
    }),
  }
  const job: any = {
    data: plan,
    id: '8',
    progress: 0,
    updateProgress: async (p: any) => {
      job.progress = p
    },
  }
  const execute = () => runPlan(job, db, service)
  return { rows, plan, runs, db, service, job, execute }
}
test('a confirmed failed step reverses only new runs in reverse order', async () => {
  const f = fixture()
  await f.execute()
  expect(f.service.rollback.mock.calls.map((c: any) => c[0])).toEqual(['run2', 'run1'])
  expect(f.job.progress.state).toBe('Recovered')
})
test('skips a pre-existing prerequisite and never undoes it', async () => {
  const f = fixture()
  f.plan.steps[0].deploymentId = 'original'
  f.rows[0].status = 'DEPLOYED'
  f.runs.push({ id: 'original', canvasId: '1', status: 'SUCCEEDED' })
  await f.execute()
  expect(f.service.deploy).toHaveBeenCalledTimes(2)
  expect(f.service.rollback).toHaveBeenCalledTimes(1)
  expect(f.service.rollback.mock.calls[0][0]).toBe('run2')
})
test('a paused write blocks later deployment and recovery', async () => {
  const f = fixture()
  f.service.deploy.mockImplementationOnce(async () => {
    f.runs.push({ id: 'paused', status: 'PAUSED' })
    return 'paused'
  })
  await f.execute()
  expect(f.job.progress.state).toBe('Review required')
  expect(f.service.deploy).toHaveBeenCalledTimes(1)
  expect(f.service.rollback).not.toHaveBeenCalled()
})
test('a stalled worker never replays deployment', async () => {
  const f = fixture()
  f.job.progress = { state: 'Deploying' }
  await f.execute()
  expect(f.service.deploy).not.toHaveBeenCalled()
  expect(f.job.progress.state).toBe('Review required')
})
test('an unsafe undo stops upstream removal', async () => {
  const f = fixture()
  f.service.rollback.mockRejectedValueOnce(Error('later run'))
  await f.execute()
  expect(f.service.rollback).toHaveBeenCalledTimes(1)
  expect(f.job.progress.state).toBe('Review required')
})
test('rejects stale versions, duplicate steps and missing approvals', async () => {
  const f = fixture()
  f.plan.steps[0].version++
  await expect(reviewPlan(f.db, f.plan)).rejects.toThrow('version')
  f.plan.steps[0].version--
  f.plan.steps.push(f.plan.steps[0])
  await expect(reviewPlan(f.db, f.plan)).rejects.toThrow('distinct')
  f.plan.steps.pop()
  f.db.configurationCanvas.count = async () => 0
  await expect(reviewPlan(f.db, f.plan)).rejects.toThrow('Approval')
})
test('only current, assigned, approved, portable versions can promote', async () => {
  const f = fixture()
  const row = {
    ...f.rows[0],
    status: 'DEPLOYED',
    customerId: 'tenant',
    toolType: 'okta-identity',
    tags: [{ tagId: 'test' }, { tagId: 'dev' }],
    approvals: [{ status: 'APPROVED', environments: [{ tagId: 'test' }] }],
  }
  const source = { id: 'run', status: 'SUCCEEDED', canvas: row, environmentId: 'dev', appId: row.toolType }
  f.db.deployment.findFirst = async () => source
  f.db.configurationCanvasHistory = { findFirst: async () => ({ version: 2 }) }
  oktaPair(f.db, false)
  const check = () => reviewPromotion(f.db, 'tenant', 'run', 'test', async (row) => row)
  expect(await check()).toMatchObject({ version: 2, canvasId: '1' })
  await expect(reviewPromotion(f.db, 'tenant', 'run', 'dev', async (row) => row)).rejects.toThrow('different')
  row.sections.push({ fields: [{ key: 'appId', value: 'raw-id' }] })
  await expect(check()).rejects.toThrow('Okta IDs')
  row.sections = []
  oktaPair(f.db, true)
  await expect(check()).rejects.toThrow('same Okta connection')
  row.entityType = 'groups'
  row.sections = [{ fields: [{ key: 'name', value: 'shared' }] }]
  await expect(check()).rejects.toThrow('isolate')
  row.sections[0].fields[0].value = 'qa-{{environment.id}}'
  expect((await check()).groupNames).toEqual(['qa-test'])
  row.sections[0].fields.push({ key: 'manageMembership', value: true })
  await expect(check()).rejects.toThrow('managed membership')
  row.approvals = []
  await expect(check()).rejects.toThrow('approval')
  row.tags = [{ tagId: 'dev' }]
  await expect(check()).rejects.toThrow('Assign')
  row.version++
  await expect(check()).rejects.toThrow('changed')
})

test.each([
  'app-scope-grants',
  'authenticators',
  'captcha',
  'custom-admin-roles',
  'custom-domains',
  'email-domains',
  'event-hooks',
  'features',
  'group-push',
  'idps',
  'inline-hooks',
  'linked-objects',
  'log-streams',
  'policies',
  'profile-mappings',
  'profile-schemas',
  'rate-limit-settings',
  'resource-set-bindings',
  'threat-insight',
  'trusted-origins',
])('shared Okta promotion refuses %s even with a unique name and approvals', async (entityType) => {
  const f = fixture()
  const row = {
    ...f.rows[0],
    entityType,
    status: 'DEPLOYED',
    customerId: 'tenant',
    toolType: 'okta-identity',
    tags: [{ tagId: 'test' }, { tagId: 'dev' }],
    approvals: [{ status: 'APPROVED', environments: [{ tagId: 'test' }] }],
    sections: [{ fields: [{ key: 'name', value: 'isolated-{{environment.key}}' }] }],
  }
  f.db.deployment.findFirst = async () => ({
    id: 'run',
    status: 'SUCCEEDED',
    canvas: row,
    environmentId: 'dev',
    appId: row.toolType,
  })
  f.db.configurationCanvasHistory = { findFirst: async () => ({ version: 2 }) }
  oktaPair(f.db, true)
  await expect(reviewPromotion(f.db, 'tenant', 'run', 'test', async (row) => row)).rejects.toThrow(
    (
      {
        'custom-admin-roles': 'isolate environments',
        'profile-mappings': 'isolated bookmark',
        'profile-schemas': 'environment-specific parents',
        'resource-set-bindings': 'isolated group reader',
      } as Record<string, string>
    )[entityType] ?? 'separate org',
  )
})
