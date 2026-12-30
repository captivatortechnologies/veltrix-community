type Rule = {
  identity: string[]
  fields: string[]
  example: Record<string, string | boolean | number>
  choices?: string[]
}

const action = ['enable', 'disable']
export const comparisons: Record<string, Rule> = {
  'cortex-xdr/hash-exceptions': {
    identity: ['hash'],
    fields: ['list_type'],
    choices: ['allowlist', 'blocklist'],
    example: { hash: 'a'.repeat(64), list_type: 'blocklist' },
  },
  'security-onion/firewall-access': {
    identity: ['group', 'host'],
    fields: ['action'],
    choices: ['include', 'exclude'],
    example: { group: 'analyst', host: '192.0.2.10', action: 'include' },
  },
  'security-onion/soc-users': {
    identity: ['email'],
    fields: ['action'],
    choices: action,
    example: { email: 'operator@example.invalid', action: 'enable' },
  },
  'security-onion/suricata-rules': {
    identity: ['sid'],
    fields: ['action'],
    choices: action,
    example: { sid: 1000001, action: 'enable' },
  },
  'security-onion/zeek-config': {
    identity: ['logType'],
    fields: ['action'],
    choices: action,
    example: { logType: 'dns', action: 'enable' },
  },
  'microsoft-entra-id/terms-of-use-agreements': {
    identity: ['name'],
    fields: ['viewingBeforeAcceptanceRequired', 'perDeviceAcceptanceRequired'],
    example: {
      name: 'Staff terms',
      viewingBeforeAcceptanceRequired: true,
      perDeviceAcceptanceRequired: false,
    },
  },
}

function parseRows(raw: string, rule: Rule, side: string) {
  let input: unknown
  try {
    input = JSON.parse(raw)
  } catch {
    throw new Error(side + ' must be valid JSON.')
  }
  const rows = Array.isArray(input) ? input : [input]
  if (rows.length < 1 || rows.length > 500) throw new Error(side + ' needs 1–500 entries.')
  const entries = new Map<string, Record<string, string>>()
  for (const [i, row] of rows.entries()) {
    const location = side + ' entry ' + (i + 1)
    if (!row || typeof row !== 'object' || Array.isArray(row))
      throw new Error(location + ' must be an object.')
    const values: Record<string, string> = {}
    for (const key of [...rule.identity, ...rule.fields]) {
      const v = row[key]
      const bad = () => new Error(location + ' needs a valid ' + key + '.')
      if (key === 'sid') {
        if (
          !['number', 'string'].includes(typeof v) ||
          !/^\d+$/.test(String(v)) ||
          !Number.isSafeInteger(Number(v)) ||
          Number(v) < 1
        )
          throw bad()
        values[key] = String(Number(v))
      } else if (typeof rule.example[key] === 'boolean') {
        if (typeof v !== 'boolean') throw bad()
        values[key] = String(v)
      } else {
        if (typeof v !== 'string' || !v.trim() || v.length > 256) throw bad()
        let text = v.trim()
        if (key === 'hash' && !/^[0-9a-f]{64}$/i.test(text)) throw bad()
        if (key === 'email' && !/^[^\s@]+@[^\s@]+$/.test(text)) throw bad()
        if (key === 'logType' && !/^[a-z][a-z0-9_-]{0,63}$/.test(text)) throw bad()
        if (key === 'hash' || key === 'email') text = text.toLowerCase()
        if (rule.fields.includes(key) && rule.choices && !rule.choices.includes(text)) {
          throw new Error(location + ' needs ' + key + ' set to ' + rule.choices.join(' or ') + '.')
        }
        values[key] = text
      }
    }
    const id = JSON.stringify(rule.identity.map((k) => values[k]))
    if (entries.has(id))
      throw new Error(location + ' duplicates an identity. Resolve duplicates before comparing.')
    entries.set(id, values)
  }
  return entries
}

export function compareSnapshots(key: string, desired: string, observed: string) {
  const rule = comparisons[key]
  if (!rule) throw new Error('This configuration does not support snapshot comparison.')
  const expected = parseRows(desired, rule, 'Expected state')
  const actual = parseRows(observed, rule, 'Observed state')
  const changes: string[] = []
  let matched = 0
  let missing = 0
  let extra = 0
  const label = (entry: Record<string, string>) => rule.identity.map((k) => entry[k]).join(' / ')
  for (const [id, want] of expected) {
    const found = actual.get(id)
    if (!found) {
      missing++
      changes.push(label(want) + ' · Missing from observed snapshot')
      continue
    }
    const diff = rule.fields.filter((k) => want[k] !== found[k])
    if (!diff.length) matched++
    for (const k of diff)
      changes.push(label(want) + ' · ' + k + ' · Expected ' + want[k] + ' · Observed ' + found[k])
  }
  for (const [id, entry] of actual) {
    if (!expected.has(id)) {
      extra++
      changes.push(label(entry) + ' · Only in observed snapshot')
    }
  }
  return { matched, changed: expected.size - matched - missing, missing, extra, changes }
}
