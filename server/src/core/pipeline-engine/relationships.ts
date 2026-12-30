import { resolveOktaItem } from './okta-environments'
import type { PrismaClient } from '@prisma/client'
import type { CanvasSnapshot } from './types'

type Section = { fields: Array<{ key: string; value: unknown }> }
type Row = {
  version?: number
  id: string
  name: string
  entityType: string
  status: string
  sections: Section[]
}
type Run = { id?: string; canvasId: string; rollbackData: unknown; status: string; rolledBackAt: Date | null }
type Edge = { from: string; to: string; field: string }
const okta = 'okta-identity'
const targets: Record<string, string[]> = {
  appId: ['apps'],
  userId: ['users'],
  groupId: ['groups'],
  sourceGroupId: ['groups'],
  memberUserIds: ['users'],
  groupIds: ['groups'],
  groupIncludeIds: ['groups'],
  clientInclude: ['apps'],
  authServerId: ['authorization-servers'],
  userTypeId: ['user-types'],
  accessPolicyId: ['policies'],
  sourceId: ['apps', 'user-types'],
  targetId: ['apps', 'user-types'],
  brandId: ['brands'],
  emailDomainId: ['email-domains'],
  roleId: ['custom-admin-roles'],
  resourceSetId: ['resource-sets'],
  resourceSet: ['resource-sets'],
  role: ['custom-admin-roles'],
  members: ['groups', 'users'],
  excludeZones: ['network-zones'],
  zoneIds: ['network-zones'],
  resources: ['groups', 'apps', 'users'],
  identityProviderId: ['identity-providers'],
  realmId: ['realms'],
}
const token = /^canvas:([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
function idsOf(run: Run, app: string) {
  const result = new Set<string>()
  if (run.status !== 'SUCCEEDED' || run.rolledBackAt) return result
  const undo = record(run.rollbackData)
  for (const item of Array.isArray(undo.steps) ? undo.steps : [{ payload: undo }]) {
    const p = record(record(item).payload)
    // Only use identifiers explicitly recorded by the handler, never expose rollback data.
    const entries = app === okta && Array.isArray(p.previousState) ? p.previousState : []
    for (const e of entries) {
      const id = record(e).id ?? record(e).liveId ?? record(e).mappingId
      if (typeof id === 'string' && id) result.add(id)
    }
    if (!entries.length && Array.isArray(p.createdIds))
      for (const id of p.createdIds) if (typeof id === 'string' && id) result.add(id)
  }
  return result
}
function values(v: unknown): string[] {
  if (Array.isArray(v)) return v.flatMap(values)
  if (typeof v !== 'string') return []
  if (v.startsWith('[')) {
    try {
      const parsed = JSON.parse(v)
      if (Array.isArray(parsed)) return parsed.flatMap(values)
    } catch {}
  }
  return [v]
}
export function hasUnboundOktaIds(sections: Section[]) {
  return sections.some((section) =>
    section.fields.some(
      (f) =>
        Object.prototype.hasOwnProperty.call(targets, f.key) &&
        values(f.value).some((v) => !!v.trim() && !token.test(v)),
    ),
  )
}
export function buildRelationships(app: string, rows: Row[], runs: Run[]) {
  const live = new Map(
    runs.filter((r) => r.status === 'SUCCEEDED' && !r.rolledBackAt).map((r) => [r.canvasId, r.id]),
  )
  const reverted = new Set(runs.filter((r) => r.status === 'ROLLED_BACK').map((r) => r.canvasId))
  const nodes = rows.map(({ id, name, entityType: type, status, version }) => ({
    id,
    name,
    type,
    status,
    version,
    deploymentId: live.get(id),
    revertedHere: reverted.has(id) && !live.has(id),
  }))
  const byId = new Map(rows.map((r) => [r.id, r]))
  const bindings = new Map<string, Set<string>>(),
    owners = new Map<string, string[]>()
  for (const run of runs) {
    if (!byId.has(run.canvasId)) continue
    const ids = idsOf(run, app)
    bindings.set(run.canvasId, new Set([...(bindings.get(run.canvasId) ?? []), ...ids]))
    for (const id of ids) owners.set(id, [...new Set([...(owners.get(id) ?? []), run.canvasId])])
  }
  const edges: Edge[] = [],
    seen = new Set<string>(),
    blocked = new Set<string>(),
    conflicts = new Set<string>()
  const activeRules = new Set<string>(),
    staticGroups = new Set<string>()
  for (const row of rows)
    for (const section of row.sections) {
      const fields = Object.fromEntries(section.fields.map((f) => [f.key, f.value]))
      if (
        app === okta &&
        row.entityType === 'groups' &&
        [true, 'true'].includes(fields.manageMembership as boolean)
      )
        staticGroups.add(row.id)
      for (const { key, value } of section.fields)
        for (const raw of values(value)) {
          const explicit = token.exec(raw)?.[1]
          const types = app === okta ? targets[key] : undefined
          if (!explicit && !types) continue
          const id = key === 'resources' || key === 'members' ? raw.split('/').pop()! : raw
          const links = (explicit ? [explicit] : (owners.get(id) ?? [])).filter((to) => {
            const dest = byId.get(to)
            return dest && (!types || types.includes(dest.entityType))
          })
          if ((explicit && links.length !== 1) || links.length > 1) blocked.add(row.id)
          for (const to of links) {
            if (row.entityType === 'group-rules' && key === 'groupIds' && fields.status === 'ACTIVE')
              activeRules.add(row.id)
            const sig = JSON.stringify([row.id, to, key])
            if (!seen.has(sig)) {
              seen.add(sig)
              edges.push({ from: row.id, to, field: key })
            }
          }
        }
    }
  for (const e of edges)
    if (e.field === 'groupIds' && activeRules.has(e.from) && staticGroups.has(e.to)) {
      conflicts.add(e.to)
      conflicts.add(e.from)
    }
  for (const id of conflicts) blocked.add(id)
  const deps = new Map(rows.map((r) => [r.id, new Set<string>()]))
  const reverse = new Map(rows.map((r) => [r.id, new Set<string>()]))
  for (const e of edges) {
    deps.get(e.from)!.add(e.to)
    reverse.get(e.to)!.add(e.from)
  }
  const ready = rows.filter((r) => !blocked.has(r.id) && !deps.get(r.id)!.size).map((r) => r.id)
  for (const id of ready)
    for (const child of reverse.get(id)!) {
      const set = deps.get(child)!
      set.delete(id)
      if (!set.size && !blocked.has(child)) ready.push(child)
    }
  const ordered = new Set(ready)
  return {
    graph: {
      nodes,
      edges,
      order: ready,
      blocked: rows.filter((r) => !ordered.has(r.id)).map((r) => r.id),
      conflicts: [...conflicts],
    },
    bindings,
  }
}
export async function loadRelationships(
  db: PrismaClient,
  customerId: string,
  appId: string,
  environmentId?: string,
) {
  if (!customerId || !appId) throw Error('Missing relationship scope')
  const rows = await db.configurationCanvas.findMany({
    where: {
      customerId,
      toolType: appId,
      ...(environmentId ? { tags: { some: { tagId: environmentId } } } : {}),
    },
    select: {
      id: true,
      name: true,
      version: true,
      entityType: true,
      status: true,
      sections: { select: { fields: { select: { key: true, value: true } } } },
    },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  })
  const runs = await db.deployment.findMany({
    where: { customerId, appId, environmentId, canvasId: { in: rows.map((r) => r.id) } },
    orderBy: { startedAt: 'desc' },
    distinct: ['canvasId', 'environmentId'],
    select: { id: true, canvasId: true, rollbackData: true, status: true, rolledBackAt: true },
  })
  return buildRelationships(appId, rows, runs)
}
export function bindReferences(snapshot: CanvasSnapshot, plan: ReturnType<typeof buildRelationships>) {
  const { graph, bindings } = plan
  if (graph.blocked.includes(snapshot.canvasId))
    throw Error('Resolve missing references, cycles or competing membership rules before deployment.')
  function resolve(value: unknown, key: string): unknown {
    if (Array.isArray(value)) return value.map((v) => resolve(v, key))
    if (typeof value !== 'string') return value
    const ref = token.exec(value)?.[1]
    if (!ref) {
      if (value.startsWith('[') && value.includes('canvas:')) {
        const arr: unknown = JSON.parse(value)
        if (Array.isArray(arr)) return JSON.stringify(resolve(arr, key))
      }
      return value
    }
    const ids = bindings.get(ref)
    if (
      !graph.edges.some((e) => e.from === snapshot.canvasId && e.to === ref && e.field === key) ||
      ids?.size !== 1
    )
      throw Error('Deploy the referenced single-object configuration in this environment first.')
    return [...ids][0]
  }
  const items = snapshot.items.map((item) => ({
    ...item,
    fields: Object.fromEntries(Object.entries(item.fields).map(([k, v]) => [k, resolve(v, k)])),
  }))
  return { ...snapshot, items, sections: items }
}
export async function resolveReferences(
  db: PrismaClient,
  customerId: string,
  environmentId: string,
  snapshot: CanvasSnapshot,
) {
  if (
    !JSON.stringify(snapshot.items ?? []).includes('canvas:') &&
    !(snapshot.toolType === okta && JSON.stringify(snapshot.items ?? []).includes('{{environment.')) &&
    !(snapshot.toolType === okta && ['group-rules', 'groups'].includes(snapshot.entityType))
  )
    return snapshot
  const plan = await loadRelationships(db, customerId, snapshot.toolType, environmentId)
  const bound = bindReferences(snapshot, plan)
  if (snapshot.toolType !== okta) return bound
  const items = bound.items.map((item) => ({
    ...item,
    fields: resolveOktaItem(snapshot.entityType, item.fields, environmentId),
  }))
  return { ...bound, items, sections: items }
}
export async function guardRemoval(
  db: PrismaClient,
  customerId: string,
  app: string,
  id: string,
  environmentId?: string,
) {
  const { graph } = await loadRelationships(db, customerId, app, environmentId)
  if (
    graph.edges.some(
      (e) =>
        e.to === id &&
        (!environmentId ||
          graph.nodes.some(
            (n) =>
              n.id === e.from &&
              (!!n.deploymentId ||
                ['DEPLOYING', 'DEPLOYMENT_QUEUED', 'ROLLING_BACK'].includes(n.status) ||
                (n.status === 'DEPLOYED' && !n.revertedHere)),
          )),
    )
  )
    throw Error('Other configurations reference this object. Remove or roll back dependent links first.')
}
