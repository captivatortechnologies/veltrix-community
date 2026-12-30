import type { Prisma } from '@prisma/client'

/** PostgreSQL treats %, _ and backslash specially in a contains filter. */
export function canvasSearch(search?: string): Prisma.ConfigurationCanvasWhereInput {
  const term = search?.trim()
  if (!term) return {}
  const match = { contains: term.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const }
  return { OR: [{ name: match }, { toolType: match }] }
}

export function canvasQueueFilters(
  query: { search?: string; environmentId?: string; mine?: boolean },
  userId?: string,
): Prisma.ConfigurationCanvasWhereInput {
  if (query.mine && !userId) throw new Error('Reviewer identity required')
  return {
    ...canvasSearch(query.search),
    ...(query.environmentId && { tags: { some: { tagId: query.environmentId } } }),
    ...(query.mine && {
      approvals: { some: { approverId: userId, status: 'PENDING' } },
      status: 'PENDING_APPROVAL',
    }),
  }
}
