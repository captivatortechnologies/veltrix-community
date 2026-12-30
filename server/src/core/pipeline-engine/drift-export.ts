import { collectDrift } from './drift-collector'
import { lstat, open } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { DriftDiff } from '../../../../shared/types/pipeline'
import { canvasItemsOf } from './canvasSnapshot'

export type DriftExportScope = {
  customerId: string
  canvasId: string
  environmentId: string
  appId: string
  configTypeId: string
  componentId: string
  targetHostname: string
}
type Deployment = { id?: string; completedAt?: Date | null; lastDriftCheckAt?: Date | null }
type Rule = { identity: string[]; fields: string[]; choices?: string[] }
const toggle = (id: string): Rule => ({ identity: [id], fields: ['action'], choices: ['enable', 'disable'] })
const rules: Record<string, Rule> = {
  'security-onion/soc-users': toggle('email'),
  'security-onion/suricata-rules': toggle('sid'),
  'security-onion/zeek-config': toggle('logType'),
  'security-onion/firewall-access': {
    identity: ['group', 'host'],
    fields: ['action'],
    choices: ['include', 'exclude'],
  },
  'cortex-xdr/hash-exceptions': {
    identity: ['hash'],
    fields: ['list_type'],
    choices: ['allowlist', 'blocklist'],
  },
  'microsoft-entra-id/terms-of-use-agreements': {
    identity: ['name'],
    fields: ['viewingBeforeAcceptanceRequired', 'perDeviceAcceptanceRequired'],
  },
}

export const collectorKeys = Object.keys(rules)

export function usesDriftExport(appId: string, configTypeId: string) {
  return Boolean(
    (process.env.VELTRIX_DRIFT_EXPORT_DIR || process.env.VELTRIX_DRIFT_COLLECTOR_DIR) &&
    rules[appId + '/' + configTypeId],
  )
}

function valid(condition: unknown): asserts condition {
  if (!condition)
    throw new Error('Invalid drift export or deployed values. Check scope, completeness and field types.')
}

function normalize(key: string, value: unknown, rule: Rule, desired: boolean): string {
  if (key.endsWith('Required')) {
    if (desired && (value == null || value === 'false' || value === 'true')) return String(value === 'true')
    valid(typeof value === 'boolean')
    return String(value)
  }
  if (key === 'sid') {
    valid(
      ['number', 'string'].includes(typeof value) &&
        /^\d+$/.test(String(value)) &&
        Number.isSafeInteger(Number(value)) &&
        Number(value) > 0,
    )
    return String(Number(value))
  }
  valid(typeof value === 'string' && value.trim() && value.length <= 256 && !/[\x00-\x1f]/.test(value))
  let v = value.trim()
  if (key === 'email') valid(/^[^\s@]+@[^\s@]+$/.test(v))
  if (key === 'hash') valid(/^[a-f0-9]{64}$/i.test(v))
  if (key === 'logType') valid(/^[a-z][a-z0-9_-]{0,63}$/.test(v))
  if (key === 'email' || key === 'hash' || (desired && key === 'list_type')) v = v.toLowerCase()
  if (rule.fields.includes(key)) valid(rule.choices?.includes(v))
  return v
}

function index(rows: unknown, rule: Rule, desired: boolean) {
  valid(Array.isArray(rows) && rows.length > 0 && rows.length <= 500)
  const result = new Map<string, Record<string, string>>()
  const keys = [...rule.identity, ...rule.fields]
  for (const row of rows) {
    valid(row && typeof row === 'object' && !Array.isArray(row))
    if (!desired) valid(Object.keys(row).every((k) => keys.includes(k)))
    const values = Object.fromEntries(keys.map((k) => [k, normalize(k, row[k], rule, desired)]))
    const id = JSON.stringify(rule.identity.map((k) => values[k]))
    valid(!result.has(id))
    result.set(id, values)
  }
  return result
}

// A trusted collector publishes one complete file by atomic rename. No caller-supplied paths.
async function readFile(dir: string, deploymentId: string, componentId: string) {
  valid(isAbsolute(dir) && [deploymentId, componentId].every((id) => /^[a-zA-Z0-9_-]{1,128}$/.test(id)))
  const path = join(dir, deploymentId + '.' + componentId + '.json')
  try {
    const stat = await lstat(path)
    if (!stat.isFile() || stat.size > 1048576) throw new Error()
    const file = await open(path, 'r')
    try {
      const current = await file.stat()
      if (!current.isFile() || current.ino !== stat.ino || current.size !== stat.size) throw new Error()
      const bytes = Buffer.alloc(stat.size + 1)
      const { bytesRead } = await file.read(bytes, 0, bytes.length, 0)
      if (bytesRead !== stat.size) throw new Error()
      return JSON.parse(bytes.toString('utf8', 0, bytesRead))
    } finally {
      await file.close()
    }
  } catch {
    throw new Error(
      'Drift export unavailable. Publish a complete JSON file for this deployment and component.',
    )
  }
}

export async function compareDriftExport(
  scope: DriftExportScope,
  deployment: Deployment,
  sections: Parameters<typeof canvasItemsOf>[0],
  onSource?: (source: 'feed' | 'graph' | 'soc' | 'file') => void,
): Promise<DriftDiff[]> {
  const rule = rules[scope.appId + '/' + scope.configTypeId]
  const dir = process.env.VELTRIX_DRIFT_EXPORT_DIR
  valid(rule && deployment.id && deployment.completedAt && sections)
  const collected = await collectDrift(scope, deployment.id)
  if (!collected && !dir) throw new Error('Missing collector profile for this target.')
  onSource?.(collected?.source ?? 'file')
  const data = collected ?? (await readFile(dir!, deployment.id, scope.componentId))
  valid(
    data?.complete === true &&
      data.deploymentId === deployment.id &&
      Object.entries(scope).every(([k, v]) => data[k] === v),
  )
  const now = Date.now()
  const observed = Date.parse(data.observedAt)
  if (
    typeof data.observedAt !== 'string' ||
    !Number.isFinite(observed) ||
    !/Z$/.test(data.observedAt) ||
    observed > now ||
    observed < now - 900000 ||
    observed <= deployment.completedAt.getTime() ||
    observed <= (deployment.lastDriftCheckAt?.getTime() ?? 0)
  ) {
    throw new Error(
      'A fresh drift export is required after deployment and the previous check. Maximum age is 15 minutes.',
    )
  }
  const expected = index(
    canvasItemsOf(sections).items.map(({ name, fields }) => ({
      ...fields,
      name: fields.name || name,
    })),
    rule,
    true,
  )
  const actual = index(data.rows, rule, false)
  const diffs: DriftDiff[] = []
  for (const [id, want] of expected) {
    const row = actual.get(id)
    // Absence from an export cannot prove exclusion or deletion.
    if (!row)
      throw new Error('Incomplete drift export. Include an explicit state for each deployed identity.')
    for (const field of rule.fields) {
      if (row[field] !== want[field])
        diffs.push({
          field: 'Export ' + id + ' · ' + field,
          expected: want[field],
          actual: row[field],
          severity: 'warning',
        })
    }
  }
  return diffs
}
