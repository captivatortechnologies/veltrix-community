import { compareOktaOrgs, type ResolveCredential } from './okta-org-check'
import { readJournal } from './rollback-journal'
import { isolatedRuleLogin, resolveOktaItem, sharedOrgError } from './okta-environments'
import type { PrismaClient } from '@prisma/client'
import type { Job } from 'bullmq'
import type { PipelineService } from './pipeline.service'
import { loadRelationships, hasUnboundOktaIds } from './relationships'

export type Pin = { id: string; version: number; deploymentId?: string }
export type DeploymentPlan = {
  appId: string
  environmentId: string
  customerId: string
  userId: string
  steps: Pin[]
}
type Outcome = { id: string; state: string; run?: string; undo?: string }
export class PlanConflict extends Error {}
function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new PlanConflict(message)
}

export async function reviewPlan(db: PrismaClient, plan: DeploymentPlan, done: Outcome[] = []) {
  const { appId, environmentId, customerId, steps } = plan
  check(
    steps.length && steps.length <= 50 && new Set(steps.map((s) => s.id)).size === steps.length,
    'Choose 1 to 50 distinct steps.',
  )
  check(
    await db.appInstallation.findFirst({
      where: { customerId, app: { appId }, enabled: true },
      select: { id: true },
    }),
    'App unavailable.',
  )
  check(
    await db.tag.findFirst({ where: { customerId, id: environmentId }, select: { id: true } }),
    'Environment unavailable.',
  )
  const { graph } = await loadRelationships(db, customerId, appId, environmentId)
  const seen = new Set<string>()
  const pending: string[] = []
  for (const pin of steps) {
    const node = graph.nodes.find((n) => n.id === pin.id)
    check(
      node && node.version === pin.version && !graph.blocked.includes(pin.id),
      'The configuration version or dependencies changed. Review the plan again.',
    )
    check(
      graph.edges.every((e) => e.from !== pin.id || seen.has(e.to)),
      'Include every prerequisite before its dependent configuration.',
    )
    const live = pin.deploymentId ?? done.find((d) => d.id === pin.id)?.run
    check(node.deploymentId === live, 'A deployment changed in this environment. Review the plan again.')
    if (!live) {
      check(node.status === 'APPROVED', 'All pending steps must be approved.')
      pending.push(pin.id)
    } else check(node.status === 'DEPLOYED', 'A prerequisite is no longer deployed.')
    seen.add(pin.id)
  }
  check(pending.length, 'No pending deployments.')
  const approved = await db.configurationCanvas.count({
    where: {
      customerId,
      toolType: appId,
      id: { in: pending },
      status: 'APPROVED',
      approvals: { some: { status: 'APPROVED', environments: { some: { tagId: environmentId } } } },
    },
  })
  check(approved === pending.length, 'Approval is required for the selected environment.')
}

export async function reviewPromotion(
  db: PrismaClient,
  customerId: string,
  id: string,
  target: string,
  resolve: ResolveCredential,
) {
  const run = await db.deployment.findFirst({
    where: { id, customerId },
    include: {
      canvas: {
        include: {
          tags: true,
          sections: { include: { fields: true } },
          approvals: { include: { environments: true } },
        },
      },
    },
  })
  check(run && run.status === 'SUCCEEDED' && !run.rolledBackAt, 'Choose a successful source deployment.')
  const c = run.canvas
  check(
    c.tags.some((t) => t.tagId === run.environmentId),
    'The source environment is no longer assigned.',
  )
  check(
    c.customerId === customerId && c.toolType === run.appId && c.status === 'DEPLOYED',
    'The source configuration is no longer deployed.',
  )
  check(target !== run.environmentId, 'Choose a different destination.')
  const latest = await db.deployment.findFirst({
    where: { customerId, canvasId: c.id, environmentId: run.environmentId },
    orderBy: { startedAt: 'desc' },
    select: { id: true },
  })
  const history = await db.configurationCanvasHistory.findFirst({
    where: { id: run.historyId, canvasId: c.id },
    select: { version: true },
  })
  check(
    latest?.id === run.id && history?.version === c.version,
    'The source has changed. Deploy the current version first.',
  )
  check(
    c.tags.some((t) => t.tagId === target) &&
      (await db.tag.findFirst({ where: { customerId, id: target }, select: { id: true } })),
    'Assign the destination environment to this configuration and request approval first.',
  )
  check(
    c.approvals.some((a) => a.status === 'APPROVED' && a.environments.some((e) => e.tagId === target)),
    'Request approval for the destination environment first.',
  )
  check(
    !('targetComponentIds' in c && Array.isArray(c.targetComponentIds) && c.targetComponentIds.length),
    'Remove source-specific component selections before promotion.',
  )
  check(
    run.appId !== 'okta-identity' || !hasUnboundOktaIds(c.sections),
    'Replace environment-specific Okta IDs with saved configuration links.',
  )
  const groupNames: string[] = []
  if (run.appId === 'okta-identity') {
    const pair = await compareOktaOrgs(db, customerId, run.environmentId, target, resolve).catch(() => {
      throw new PlanConflict(
        'Verify both Okta connections before promotion. Each environment needs one reachable org with read access.',
      )
    })
    check(pair.verified, 'The shared Okta connection needs a matching credential in both environments.')
    const shared = pair.shared
    const journal = readJournal(run.rollbackData)
    if (journal)
      check(
        journal.steps.length > 0 &&
          journal.steps.every(
            (s) => s.componentId === pair.source.id && (!s.hostname || s.hostname === pair.source.hostname),
          ),
        'The source Okta connection has changed. Verify the deployment first.',
      )
    if (shared) {
      check(c.sections.length > 0, 'Both environments use the same Okta connection. Choose a separate org.')
      const src = await loadRelationships(db, customerId, run.appId, run.environmentId)
      const dst = await loadRelationships(db, customerId, run.appId, target)
      // Scoped rules and policies must point at new, independently owned parents.
      for (const section of c.sections) {
        const fields = Object.fromEntries(section.fields.map((f) => [f.key, f.value]))
        const active = c.entityType === 'group-rules' && fields.status === 'ACTIVE'
        const policy = c.entityType === 'auth-server-policies'
        const schema = c.entityType === 'profile-schemas',
          mapping = c.entityType === 'profile-mappings',
          binding = c.entityType === 'resource-set-bindings'
        if (!active && !policy && !binding && !schema && !mapping && c.entityType !== 'resource-sets')
          continue
        const refs = schema
          ? [fields.userTypeId]
          : mapping
            ? [fields.sourceId, fields.targetId]
            : binding
              ? [fields.resourceSet, fields.role, ...(Array.isArray(fields.members) ? fields.members : [])]
              : policy
                ? [fields.authServerId]
                : active
                  ? fields.groupIds
                  : fields.resources
        check(Array.isArray(refs) && refs.length > 0, 'Link the isolated parent configuration first.')
        for (const [env, plan] of [
          [target, dst],
          [run.environmentId, src],
        ] as const) {
          const created = await db.deployment.findMany({
            where: {
              customerId,
              environmentId: env,
              appId: run.appId,
              status: 'SUCCEEDED',
              id: { in: plan.graph.nodes.flatMap((n) => (n.deploymentId ? [n.deploymentId] : [])) },
            },
            select: { canvasId: true, rollbackData: true, canvas: { select: { entityType: true } } },
          })
          const owned = created.flatMap((row) => {
            const log = readJournal(row.rollbackData)
            if (log?.steps.length !== 1) return []
            const data = log.steps[0].payload as {
              previousState?: Array<{
                id: string
                existed: boolean
                name?: string
                label?: string
                permissions?: string[]
                resources?: string[]
                signOnMode?: string
                login?: string
                managedMembership?: boolean
              }>
              createdIds?: string[]
            }
            const item = data?.previousState?.[0]
            if (
              !item?.id ||
              item.existed !== false ||
              data.previousState?.length !== 1 ||
              data.createdIds?.length !== 1 ||
              data.createdIds[0] !== item.id
            )
              return []
            return [{ ...item, owner: row.canvasId, kind: row.canvas?.entityType }]
          })
          for (const ref of refs) {
            const kind = policy
              ? 'authorization-servers'
              : schema
                ? 'user-types'
                : mapping
                  ? ref === fields.sourceId
                    ? 'apps'
                    : 'user-types'
                  : binding && ref === fields.role
                    ? 'custom-admin-roles'
                    : binding && ref === fields.resourceSet
                      ? 'resource-sets'
                      : 'groups'
            const parent = owned.find((x) => 'canvas:' + x.owner === ref && x.kind === kind)
            const identity = parent?.name ?? parent?.label
            if (kind === 'apps')
              check(parent?.signOnMode === 'BOOKMARK', 'Only isolated bookmark profiles can be linked here.')
            if (kind === 'custom-admin-roles')
              check(
                parent?.permissions?.length === 1 && parent.permissions[0] === 'okta.groups.read',
                'Use an isolated group reader role.',
              )
            if (kind === 'resource-sets') {
              const group = owned.find(
                (x) =>
                  x.kind === 'groups' &&
                  parent?.resources?.length === 1 &&
                  parent.resources[0].endsWith('/api/v1/groups/' + x.id),
              )
              check(
                group?.name?.includes(env.replace(/-/g, '')) && !refs.includes('canvas:' + group.owner),
                'Scope the set to a separate isolated group.',
              )
            }
            check(
              parent &&
                (identity?.includes(env) || identity?.includes(env.replace(/-/g, ''))) &&
                (!(active || (binding && kind === 'groups')) || parent.managedMembership === false),
              'Use only newly created, environment-specific parents without static membership.',
            )
            if (active)
              check(
                !plan.graph.edges.some(
                  (e) => e.to === parent.owner && e.from !== c.id && e.field !== 'resources',
                ),
                'Use a dedicated rule target without other assignments.',
              )
          }
          if (active) {
            const login = isolatedRuleLogin(resolveOktaItem(c.entityType, fields, env).expression)
            check(
              login && owned.some((x) => x.kind === 'users' && x.login === login),
              'Deploy the matching isolated user first.',
            )
          }
        }
      }
      for (const edge of dst.graph.edges.filter((e) => e.from === c.id)) {
        const before = src.bindings.get(edge.to),
          after = dst.bindings.get(edge.to)
        check(
          before?.size === 1 && after?.size === 1 && ![...before].some((v) => after.has(v)),
          'Deploy distinct linked objects in both environments first.',
        )
      }
    }
    for (const section of c.sections) {
      const fields = Object.fromEntries(section.fields.map((f) => [f.key, f.value]))
      if (shared) {
        const error = sharedOrgError(c.entityType, fields)
        if (error) throw new PlanConflict(error)
      }
      const resolved = resolveOktaItem(c.entityType, fields, target)
      const name =
        c.entityType === 'users'
          ? resolved.login
          : c.entityType === 'apps' ||
              c.entityType === 'resource-sets' ||
              c.entityType === 'custom-admin-roles'
            ? resolved.label
            : resolved.name
      if (typeof name === 'string') groupNames.push(name)
    }
  }
  const { graph, bindings } = await loadRelationships(db, customerId, run.appId, target)
  check(
    !graph.blocked.includes(c.id) &&
      graph.edges.every((e) => e.from !== c.id || bindings.get(e.to)?.size === 1),
    'Deploy each linked configuration in the destination first.',
  )
  check(
    !graph.nodes.find((n) => n.id === c.id)?.deploymentId,
    'The destination already has a live deployment. Review it in the pipeline.',
  )
  return { canvasId: c.id, version: c.version, appId: run.appId, entityType: c.entityType, groupNames }
}

async function waitForRun(db: PrismaClient, plan: DeploymentPlan, id: string, undo = false) {
  const end = Date.now() + 15 * 60_000
  let failedAt = 0
  while (Date.now() < end) {
    const row = await db.deployment.findFirst({
      where: { id, customerId: plan.customerId, appId: plan.appId, environmentId: plan.environmentId },
      select: { status: true, rolledBackAt: true },
    })
    if (!row || row.status === 'PAUSED') return 'review'
    if (row.status === 'SUCCEEDED' || row.status === 'ROLLED_BACK') return row.status
    if (row.status === 'FAILED') {
      failedAt ||= Date.now()
      if (undo || row.rolledBackAt || Date.now() - failedAt > 60000) return 'review'
    }
    await new Promise((resolve) => setTimeout(resolve, 750))
  }
  return 'review'
}

// Persist intent before invoking either queue. A stalled processor must never resubmit a write.
export async function runPlan(job: Job<DeploymentPlan>, db: PrismaClient, service: PipelineService) {
  const plan = job.data
  const outcomes: Outcome[] = []
  const save = (state: string, note = '') => job.updateProgress({ state, note, outcomes })
  const manual = () =>
    save(
      'Review required',
      'Check deployment history before continuing. No further automatic changes will be made.',
    )
  if (job.progress) {
    await job.updateProgress({
      ...(typeof job.progress === 'object' ? job.progress : {}),
      state: 'Review required',
      note: 'Worker interrupted. Check deployment history before retrying.',
    })
    return
  }
  const completed: Outcome[] = []
  let reason = ''
  for (const step of plan.steps) {
    if (step.deploymentId) continue
    try {
      await reviewPlan(db, plan, completed)
    } catch (e) {
      reason = e instanceof PlanConflict ? e.message : 'Could not verify this plan.'
      break
    }
    const row: Outcome = { id: step.id, state: 'Deploying' }
    outcomes.push(row)
    await save('Deploying')
    try {
      row.run = await service.deploy(step.id, plan.environmentId, plan.userId, undefined, {
        version: step.version,
        status: 'APPROVED',
        customerId: plan.customerId,
        recover: true,
      })
      await save('Deploying')
      const result = await waitForRun(db, plan, row.run)
      if (result === 'ROLLED_BACK') {
        row.state = 'Failed · rolled back'
        reason = 'Deployment failed. The failed step was rolled back.'
        break
      }
      if (result !== 'SUCCEEDED') {
        row.state = 'Check target'
        return manual()
      }
      row.state = 'Deployed'
      completed.push(row)
    } catch (e) {
      if (e instanceof PlanConflict) {
        row.state = 'Blocked'
        reason = e.message
        break
      }
      row.state = 'Check target'
      return manual()
    }
  }
  if (!reason) return save('Completed')
  if (!outcomes.length) return save('Stopped', reason)
  for (const row of completed.reverse()) {
    row.state = 'Rolling back'
    await save('Recovering', reason)
    try {
      row.undo = await service.rollback(
        row.run!,
        plan.userId,
        'Automatic recovery of deployment plan ' + job.id,
        true,
      )
      await save('Recovering', reason)
      if ((await waitForRun(db, plan, row.undo, true)) !== 'ROLLED_BACK') {
        row.state = 'Check rollback'
        return manual()
      }
      row.state = 'Rolled back'
    } catch {
      row.state = 'Check rollback'
      return manual()
    }
  }
  return save(
    completed.length || outcomes.some((o) => o.state === 'Failed · rolled back') ? 'Recovered' : 'Stopped',
    reason,
  )
}
