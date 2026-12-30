import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DriftNotificationBell } from '../DriftNotificationBell'

const mocks = vi.hoisted(() => ({ navigate: vi.fn(), read: vi.fn(), records: vi.fn() }))
vi.mock('react-router-dom', () => ({ useNavigate: () => mocks.navigate }))
vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ hasPermission: mocks.read }) }))
vi.mock('../../../services/authService', () => ({ getUser: () => ({ customerId: 'tenant-1' }) }))
vi.mock('../../shared/Pipeline', () => ({ pipelineApi: { getDriftRecords: mocks.records } }))

function show() { return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DriftNotificationBell /></QueryClientProvider>) }

describe('tenant drift notification bell', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.read.mockReturnValue(true); mocks.records.mockResolvedValue({ pagination: { total: 3 } }) })
  it('shows the tenant open count and opens the tenant drift page', async () => {
    show()
    await userEvent.click(await screen.findByRole('button', { name: '3 open drift alerts' }))
    expect(mocks.records).toHaveBeenCalledWith({ isResolved: false, page: 1, limit: 3 })
    expect(screen.getByRole('dialog', { name: 'Notifications' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Review drift alerts' }))
    expect(mocks.navigate).toHaveBeenCalledWith('/pipeline/drift')
  })
  it('returns focus on Escape and links to the selected severity', async () => {
    mocks.records.mockResolvedValue({ data: [], severityCounts: { critical: 2 }, pagination: { total: 3 } })
    show()
    const trigger = await screen.findByRole('button', { name: '3 open drift alerts' })
    await userEvent.click(trigger)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger).toHaveFocus()
    await userEvent.click(trigger)
    await userEvent.click(screen.getByRole('button', { name: '2 critical' }))
    expect(mocks.navigate).toHaveBeenCalledWith('/pipeline/drift?severity=critical')
  })
  it('does not query drift without read permission', () => {
    mocks.read.mockReturnValue(false); show()
    expect(screen.queryByRole('button')).toBeNull()
    expect(mocks.records).not.toHaveBeenCalled()
  })
  it('reports unavailable counts when fetching fails', async () => {
    mocks.records.mockRejectedValue(new Error('Unavailable')); show()
    expect(await screen.findByRole('button', { name: 'Drift alerts unavailable' })).toBeTruthy()
  })
})
