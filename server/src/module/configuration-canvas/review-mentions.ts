import prisma from '../../db'
import { resolvePermissionSnapshotForUser, snapshotGrants } from '../../lib/permissions'
import { resolveAppIdForToolType } from './configuration-canvas.auth'

type Person = { id: string; name: string | null; email: string }

// Veltrix accounts have a unique email but no separate username column.
// Resolve duplicate local parts explicitly, never pick the first matching user.
export function mentionDirectory(people: Person[]) {
  const entries = people.filter(p => !p.email.toLowerCase().endsWith('.apikey.system.veltrix.internal'))
    .map(person => {
      const base = person.email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]+/g, '-')
        .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '').slice(0, 64).replace(/[.]+$/, '') || 'user'
      return { id: person.id, name: person.name || base, base }
    })
  const taken = new Set(entries.map(p => p.base))
  const counts = new Map<string, number>()
  for (const { base } of entries) counts.set(base, (counts.get(base) ?? 0) + 1)
  return entries.map(({ id, name, base }) => {
    let handle = base
    if (counts.get(base)! > 1) {
      handle += '-' + id.slice(0, 8)
      while (taken.has(handle)) handle += '-2'
      taken.add(handle)
    }
    return { id, name, handle }
  })
}

export function handlesIn(body: string) {
  return new Set(Array.from(body.matchAll(/(?:^|[\s([{,;:])@([a-z0-9][a-z0-9_.-]*)(?![a-z0-9_.@-])/gi),
    m => m[1].replace(/\.+$/, '').toLowerCase()))
}

export async function reviewPeople(customerId: string) {
  const people = await prisma.user.findMany({
    where: { customerId, isActive: true }, select: { id: true, name: true, email: true }, orderBy: { id: 'asc' },
  })
  return mentionDirectory(people)
}

export async function reviewRecipients(customerId: string, body: string) {
  const handles = handlesIn(body)
  if (!handles.size) return []
  const matched = (await reviewPeople(customerId)).filter(p => handles.has(p.handle))
  return matched.map(({ id, handle }) => ({ userId: id, handle }))
}

// Check read permissions at delivery too. A mention never confers access.
export async function unreadMentions(customerId: string, userId: string) {
  const rows = await prisma.reviewMention.findMany({
    where: { userId, readAt: null, user: { customerId, isActive: true }, comment: { canvas: { customerId } } },
    select: {
      commentId: true, createdAt: true,
      comment: { select: { user: { select: { name: true } }, canvas: { select: { id: true, toolType: true, name: true } } } },
    },
    take: 100, orderBy: { createdAt: 'desc' },
  })
  if (!rows.length) return []
  const permissions = await resolvePermissionSnapshotForUser(userId)
  const allowed = new Map<string, boolean>()
  const output: Array<{ commentId: string; createdAt: Date; canvasId: string; appId: string; configName: string; author: string }> = []
  for (const row of rows) {
    const { canvas, user } = row.comment
    if (!allowed.has(canvas.toolType)) {
      const appId = await resolveAppIdForToolType(canvas.toolType)
      allowed.set(canvas.toolType, snapshotGrants(permissions, 'configuration-canvas', 'read', { appId }))
    }
    if (allowed.get(canvas.toolType)) output.push({
      commentId: row.commentId, createdAt: row.createdAt, canvasId: canvas.id,
      appId: canvas.toolType, configName: canvas.name, author: user?.name || 'A teammate',
    })
  }
  return output
}
