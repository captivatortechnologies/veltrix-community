import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import type { AppDetail } from '../../../../../shared/types/app'
import { AppDashboard } from '../AppDashboard'
import GettingStarted from '../../GettingStarted'

const mocks = vi.hoisted(() => ({ getAll: vi.fn(), list: vi.fn(), permission: vi.fn() }))
const app = { appId: 'dns', name: 'DNS', version: '1.0', category: 'Network',
  configurationTypes: [{ id: 'zones', name: 'Zones' }, { id: 'records', name: 'Records' }] } as AppDetail
const other = { ...app, name: 'Traffic', appId: 'traffic' }

vi.mock('@/components/shared/ConfigurationCanvas', () => ({ configurationCanvasApi: { getAll: mocks.getAll } }))
vi.mock('@/contexts/AppContext', () => ({ useApps: () => ({ enabledApps: [app, other] }) }))
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ hasPermission: mocks.permission }) }))
vi.mock('../../environments/environmentsApi', () => ({ environmentsApi: { list: mocks.list } }))

beforeEach(() => {
  vi.resetAllMocks()
  mocks.permission.mockReturnValue(true)
  mocks.list.mockResolvedValue([{ id: 'staging' }])
  const row = { entityType: 'zones', toolType: 'dns', updatedAt: '2026-01-01', tags: [{ tag: { name: 'Staging' } }] }
  mocks.getAll.mockResolvedValue([
    { ...row, id: '1', name: 'Primary domain', status: 'DEPLOYED' },
    { ...row, id: '2', name: 'New domain', status: 'VALIDATION_FAILED' },
    { ...row, id: '3', name: 'Other app', toolType: 'hidden', status: 'DEPLOYED' },
  ])
})

describe('App dashboards and setup', () => {
  it('filters only this app by status and environment and resets an empty search', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><AppDashboard app={app} canRead /></MemoryRouter>)
    await screen.findByText('Primary domain')
    expect(screen.queryByText('Other app')).toBeNull()
    await user.click(screen.getByRole('button', { name: /Needs attention/ }))
    expect(screen.queryByText('Primary domain')).toBeNull()
    const search = screen.getByPlaceholderText(/Search name/)
    await user.type(search, 'staging')
    expect(screen.getByText('New domain')).toBeInTheDocument()
    await user.type(search, 'z')
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText('Primary domain')).toBeInTheDocument()
  })

  it('does not request restricted configurations', () => {
    render(<MemoryRouter><AppDashboard app={app} canRead={false} /></MemoryRouter>)
    expect(mocks.getAll).not.toHaveBeenCalled()
    expect(screen.queryByText('Open pipeline')).toBeNull()
  })

  it('recomputes progress and links to the selected canvas when switching apps', async () => {
    const user = userEvent.setup()
    render(<MemoryRouter><GettingStarted /></MemoryRouter>)
    await screen.findByText('4 of 4 steps complete')
    await user.selectOptions(screen.getByLabelText('App'), 'traffic')
    await screen.findByText('2 of 4 steps complete')
    await user.selectOptions(screen.getByLabelText('Configuration type'), 'records')
    expect(screen.getByRole('link', { name: 'Open canvas' })).toHaveAttribute('href', '/apps/traffic/config/records?new=1')
  })

  it('retries a failed status request without reporting false progress', async () => {
    mocks.list.mockRejectedValueOnce(new Error('Offline'))
    render(<MemoryRouter><GettingStarted /></MemoryRouter>)
    await screen.findByRole('alert')
    expect(screen.queryByText(/steps complete/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    await screen.findByText('4 of 4 steps complete')
  })
})
