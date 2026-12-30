import type { ConfigurationCanvasListItem as Canvas } from '@/components/shared/ConfigurationCanvas'

export const accessTypes = {
  'user-roles': 'Tenant role',
  'user-permissions': 'Direct permission',
  'organization-members': 'Organization membership',
  'organization-member-roles': 'Organization role',
} as const

type RecordRow = Canvas & { targetComponentIds?: string[] }
type AccessType = keyof typeof accessTypes
export interface Identity {
  key: string
  id: string
  name: string
  email: string
  connection: string
  environments: string[]
  profiles: Canvas[]
  changes: { canvas: Canvas; kind: AccessType; summary: string }[]
}

export function supportsDirectory(appId: string, type: string) {
  return appId === 'auth0' && type === 'users'
}

// Only use the named identity fields. Never surface arbitrary metadata or secrets.
function field(row: Canvas, key: string) {
  const value = row.sections?.[0]?.fields?.find(f => f.key === key)?.value
  return typeof value === 'string' ? value.trim() : ''
}

export function profileConnection(row: Canvas) { return field(row, 'connection') }

// The same provider ID can belong to different tenants. Never infer a link
// from an email, profile name or a missing target.
function identityKey(row: RecordRow) {
  const id = field(row, 'user_id')
  const env = (row.tags ?? []).map(t => t.tagId).sort()
  const targets = [...(row.targetComponentIds ?? [])].sort()
  if (!id || (!env.length && !targets.length)) return JSON.stringify([row.id])
  return JSON.stringify([id, env, targets])
}

function newestFirst(a: Canvas, b: Canvas) {
  return b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id)
}

export function buildDirectory(profiles: Canvas[], links: Canvas[]): Identity[] {
  const people = new Map<string, Identity>()
  for (const row of [...profiles].sort(newestFirst)) {
    if (row.toolType !== 'auth0' || row.entityType !== 'users') continue
    const key = identityKey(row)
    const existing = people.get(key)
    if (existing) {
      existing.profiles.push(row)
      continue
    }
    people.set(key, {
      key, id: field(row, 'user_id'),
      name: field(row, 'name') || field(row, 'nickname') || field(row, 'email') || row.name,
      email: field(row, 'email'), connection: field(row, 'connection'),
      environments: (row.tags ?? []).map(t => t.tag.name),
      profiles: [row], changes: [],
    })
  }
  for (const canvas of [...links].sort(newestFirst)) {
    if (canvas.toolType !== 'auth0' || !Object.prototype.hasOwnProperty.call(accessTypes, canvas.entityType)) continue
    const person = people.get(identityKey(canvas))
    if (!person) continue
    const kind = canvas.entityType as AccessType
    const intent = field(canvas, 'state')
    const summary = [intent === 'absent' ? 'Remove' : intent === 'present' ? 'Assign' : '',
      field(canvas, 'permission_name'), field(canvas, 'api_identifier'),
      field(canvas, 'role_id'), field(canvas, 'organization_id')].filter(Boolean).join(' · ')
    person.changes.push({ canvas, kind, summary })
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name))
}

export function matchesIdentity(person: Identity, search: string) {
  const q = search.trim().toLowerCase()
  return !q || [person.name, person.id, person.email, person.connection, ...person.environments,
    ...person.profiles.map(p => p.name), ...person.changes.flatMap(c => [c.canvas.name, c.summary])]
    .some(item => item.toLowerCase().includes(q))
}
