import { Prisma } from '@prisma/client'
import db from '../../db'
import { loadRelationships } from '../pipeline-engine/relationships'

type Fields = Map<string, unknown>
const record = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

function sections(input: unknown) {
  const flat: Fields = new Map()
  if (Array.isArray(input))
    input.forEach((item, i) => {
      const fields = record(item).fields
      if (Array.isArray(fields))
        for (const raw of fields) {
          const f = record(raw)
          if (typeof f.key === 'string') flat.set(i + '.' + f.key, f.value)
        }
    })
  return flat
}

// Central history uses section names as keys. Never include those names, raw snapshots,
// free text, URLs, identifiers, or arbitrary nested values in the vendor request.
function historyFields(value: unknown, names: string[]) {
  const flat: Fields = new Map()
  for (const [name, item] of Object.entries(record(value))) {
    if (['name', 'description', 'toolType', 'entityType', 'status', 'version'].includes(name)) {
      flat.set(name, item)
    } else if (names.includes(name)) {
      for (const [key, v] of Object.entries(record(item))) flat.set(names.indexOf(name) + '.' + key, v)
    }
  }
  return flat
}
const sensitive = /pass|secret|auth|token|key|cookie|header|credential|private|certificate|signature/i
// Uppercase free text can contain identifiers and credentials. Expose only
// known review states, never arbitrary values that resemble an enum.
const reviewStates = new Set([
  'ACTIVE',
  'INACTIVE',
  'ENABLED',
  'DISABLED',
  'DRAFT',
  'APPROVED',
  'PENDING_APPROVAL',
  'DEPLOYED',
  'ROLLED_BACK',
  'REJECTED',
  'ALLOW',
  'DENY',
  'BLOCK',
  'AUDIT',
  'MONITOR',
  'ENFORCE',
  'READ_ONLY',
  'TCP',
  'UDP',
  'HTTP',
  'HTTPS',
])
function display(key: string, value: unknown) {
  if (sensitive.test(key)) return 'protected'
  if (typeof value === 'boolean') return value
  if (typeof value === 'number' && /count|limit|timeout|threshold|priority|interval/i.test(key))
    return value
  if (Array.isArray(value)) return value.length + (value.length === 1 ? ' item' : ' items')
  if (
    typeof value === 'string' &&
    /^(?:status|state|action|mode|effect|type|protocol)$/i.test(key) &&
    reviewStates.has(value)
  )
    return value
  return value == null || value === '' ? 'empty' : '[value withheld]'
}

export function differences(before: Fields, after: Fields) {
  const changes = []
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const key = path.replace(/^\d+\./, '')
    if (JSON.stringify(before.get(path)) === JSON.stringify(after.get(path))) continue
    changes.push({
      field: /^[a-zA-Z][\w.-]{0,55}$/.test(key) && !sensitive.test(key) ? key : 'protected field',
      change: !before.has(path) ? 'added' : !after.has(path) ? 'removed' : 'modified',
      from: before.has(path) ? display(key, before.get(path)) : undefined,
      to: after.has(path) ? display(key, after.get(path)) : undefined,
    })
  }
  return { count: changes.length, fields: changes.slice(0, 40) }
}

export function historicalDiff(details: unknown) {
  const { oldValue, newValue } = record(details)
  const names = [...new Set([...Object.keys(record(oldValue)), ...Object.keys(record(newValue))])]
  return differences(historyFields(oldValue, names), historyFields(newValue, names))
}

export async function context(customerId: string, id: string, entryId?: string) {
  const canvas = await db.configurationCanvas.findFirst({
    where: { id, customerId },
    select: {
      toolType: true,
      entityType: true,
      version: true,
      status: true,
      tags: { where: { tag: { customerId } }, select: { tagId: true }, take: 8 },
      approvals: { select: { status: true }, take: 30, orderBy: { createdAt: 'desc' } },
      deployments: {
        where: { customerId },
        select: { status: true, healthScore: true, environmentId: true, startedAt: true },
        orderBy: { startedAt: 'desc' },
        take: 6,
      },
      _count: { select: { ticketLinks: true, comments: true } },
    },
  })
  if (!canvas) return null
  const { toolType: app, entityType: type, tags } = canvas
  const install = await db.appInstallation.findFirst({
    where: { customerId, enabled: true, app: { appId: app } },
    select: {
      app: {
        select: {
          configTypes: {
            where: { configTypeId: type },
            select: { name: true, description: true, requiresCred: true, requiresConnect: true },
          },
        },
      },
    },
  })
  if (!install) return null
  let selected
  if (entryId) {
    const entry = await db.configurationHistory.findFirst({
      where: { id: entryId, customerId, entityId: id, entityType: 'CONFIGURATION_CANVAS' },
      select: { action: true, timestamp: true, details: true },
    })
    if (!entry) return null
    selected = { action: entry.action, at: entry.timestamp, ...historicalDiff(entry.details) }
  } else {
    const history = await db.configurationCanvasHistory.findMany({
      where: {
        canvasId: id,
        action: { in: ['CREATED', 'UPDATED', 'RESTORED'] },
        snapshot: { path: ['sections'], not: Prisma.AnyNull },
      },
      select: { snapshot: true, version: true },
      orderBy: [{ version: 'desc' }, { createdAt: 'desc' }],
      take: 2,
    })
    const [latest, prior] = history.map((h) => sections(record(h.snapshot).sections))
    selected = {
      version: history[0]?.version,
      comparedWith: history[1]?.version,
      ...differences(prior ?? new Map(), latest ?? new Map()),
    }
  }

  const environments = await Promise.all(
    tags.map(async ({ tagId }, index) => {
      const { graph } = await loadRelationships(db, customerId, app, tagId)
      const linked = graph.edges
        .filter((e) => e.from === id || e.to === id)
        .slice(0, 12)
        .map((e) => {
          const n = graph.nodes.find((node) => node.id === (e.from === id ? e.to : e.from))
          return {
            direction: e.from === id ? 'requires' : 'used by',
            type: n?.type,
            status: n?.status,
            liveHere: !!n?.deploymentId,
          }
        })
      return { environment: index + 1, blocked: graph.blocked.includes(id), linked }
    }),
  )
  const openDrift = await db.driftRecord.count({
    where: { canvasId: id, customerId, isResolved: false },
  })
  const definition = install.app.configTypes[0]
  return {
    app,
    type,
    purpose: definition?.description?.slice(0, 360),
    requiresCredentials: definition?.requiresCred,
    requiresConnection: definition?.requiresConnect,
    selected,
    current: {
      version: canvas.version,
      status: canvas.status,
      environments,
      openDrift,
      approvals: canvas.approvals.map((a) => a.status),
      ...canvas._count,
      deployments: canvas.deployments.map(({ environmentId, ...d }) => ({
        ...d,
        environment: tags.findIndex((t) => t.tagId === environmentId) + 1 || 'previous',
      })),
    },
  }
}
