import { vi, it, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import KeysTokenPage from '../KeysTokenPage'
import { getApiKeys } from '@/services/apiKeyService'
import { getRoles } from '@/services/userService'

const grants = vi.hoisted(() => ({ read: false }))
vi.mock('@/hooks/usePermissions', () => ({
  usePermissions: () => ({
    hasPermission: (_resource: string, action: string) => grants.read && action === 'read',
  }),
}))
vi.mock('@/services/apiKeyService', () => ({ getApiKeys: vi.fn() }))
vi.mock('@/services/userService', () => ({ getRoles: vi.fn() }))
vi.mock('@/components/shared/ConfirmationDialog', () => ({ useConfirmDialog: () => ({}) }))
vi.mock('@/components/shared/Toast', () => ({ useToast: () => ({}) }))

it('does not fetch restricted data or roles for reviewers', () => {
  grants.read = false
  vi.clearAllMocks()
  render(
    <MemoryRouter>
      <KeysTokenPage />
    </MemoryRouter>,
  )
  expect(screen.getByText('API key access required')).toBeInTheDocument()
  expect(getRoles).not.toHaveBeenCalled()
  expect(getApiKeys).not.toHaveBeenCalled()
})
it('handles a server denial after a cached read grant', async () => {
  grants.read = true
  vi.mocked(getApiKeys).mockRejectedValueOnce({ response: { status: 403 } })
  render(
    <MemoryRouter>
      <KeysTokenPage />
    </MemoryRouter>,
  )
  await screen.findByText('API key access required')
  expect(screen.queryByText('Retry')).toBeNull()
  expect(getRoles).not.toHaveBeenCalled()
})
