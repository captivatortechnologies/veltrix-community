import { handlesIn, mentionDirectory, reviewRecipients, unreadMentions } from '../review-mentions'
import prisma from '../../../db'
import { resolvePermissionSnapshotForUser, snapshotGrants } from '../../../lib/permissions'
jest.mock('../../../db', () => ({ __esModule: true, default: {
  user: { findMany: jest.fn() }, reviewMention: { findMany: jest.fn() },
} }))
jest.mock('../configuration-canvas.auth', () => ({ resolveAppIdForToolType: async (value: string) => value }))
jest.mock('../../../lib/permissions', () => ({ resolvePermissionSnapshotForUser: jest.fn(), snapshotGrants: jest.fn() }))

const accounts = [
  { id: 'a', email: 'sam@one.test', name: 'Sam' },
  { id: 'b', email: 'SAM@two.test', name: 'Sam' },
  { id: 'c', email: 'jamie@one.test', name: 'Jamie' },
  { id: 'd', email: 'key@bot.apikey.system.veltrix.internal', name: 'API' },
]
it('keeps ambiguous aliases distinct and skips API identities', () => {
  expect(mentionDirectory(accounts).map(p => p.handle)).toEqual(['sam-a','sam-b','jamie'])
})
it('ignores email addresses and matches exact handles once', async () => {
  expect([...handlesIn('name@somewhere.test @user@example.com @Jamie. (@jamie)')]).toEqual(['jamie'])
  ;(prisma.user.findMany as jest.Mock).mockResolvedValue(accounts)
  expect(await reviewRecipients('tenant', '@sam @Sam-B, @sam-b @key')).toEqual([{ userId: 'b', handle: 'sam-b' }])
  expect(prisma.user.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { customerId: 'tenant', isActive: true } }))
})
it('only returns a recipient’s own unread records for apps they can still read', async () => {
  ;(prisma.reviewMention.findMany as jest.Mock).mockResolvedValue(['allowed', 'private'].map(toolType => ({
    commentId: toolType, comment: { canvas: { toolType, id: toolType, name: 'Example' }, user: { name: 'A' } },
  })))
  ;(snapshotGrants as jest.Mock).mockImplementation((_s, _r, _a, opts) => opts.appId === 'allowed')
  expect((await unreadMentions('tenant', 'reader')).map(row => row.commentId)).toEqual(['allowed'])
  expect(resolvePermissionSnapshotForUser).toHaveBeenCalledWith('reader')
  expect(prisma.reviewMention.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { userId: 'reader', readAt: null, user: { customerId: 'tenant', isActive: true }, comment: { canvas: { customerId: 'tenant' } } },
  }))
})
