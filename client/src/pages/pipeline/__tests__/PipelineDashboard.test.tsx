import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ToastProvider } from '@/components/shared/Toast'
import { pipelineApi } from '@/components/shared/Pipeline'
import { configurationCanvasApi } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import PipelineDashboard from '../PipelineDashboard'

vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ hasPermission: () => true }) }))
vi.mock('../../apps/reviews/ReviewsDrawer', () => ({
  ReviewsDrawer: ({ config }: { config: { name: string } }) => <div role="dialog">{config.name}</div>,
}))

const pagination = { page: 1, limit: 10, totalPages: 1, total: 1 }

function dashboard(url = '/pipeline') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <ToastProvider><PipelineDashboard /></ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>
  )
}

describe('Community pipeline dashboard', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(pipelineApi, 'getEnvironments').mockResolvedValue([])
    vi.spyOn(pipelineApi, 'getSummary').mockResolvedValue({
      pendingValidations: 0, pendingApprovals: 1, activeDeployments: 0, failedDeployments: 1, unresolvedDrifts: 0,
    })
    vi.spyOn(pipelineApi, 'getDriftRecords').mockResolvedValue({ data: [], pagination: { ...pagination, total: 0 } })
    vi.spyOn(configurationCanvasApi, 'getPage').mockResolvedValue({
      pagination, data: [{
        id: 'c1', name: 'Audit policy', toolType: 'gateway', entityType: 'rules', status: 'PENDING_APPROVAL',
        version: 1, sectionsCount: 1, createdAt: '2026-12-01', updatedAt: '2026-12-01',
        approvalSummary: { approved: 1, total: 2 },
      }],
    })
  })

  it('opens the correct review directly from the approvals queue', async () => {
    dashboard()
    expect(await screen.findByText('Approved 1/2')).toBeInTheDocument()
    expect(configurationCanvasApi.getPage).toHaveBeenCalledWith({ status: 'PENDING_APPROVAL', page: 1, limit: 10 })
    await userEvent.click(screen.getByRole('button', { name: 'Review Audit policy' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Audit policy')
  })

  it('applies the time window from a failed-run link and can return to all time', async () => {
    vi.spyOn(pipelineApi, 'listDeployments').mockResolvedValue({ pagination, data: [] })
    dashboard('/pipeline?view=failed&days=7')
    await userEvent.click(await screen.findByRole('link', { name: 'Show all time' }))
    expect(pipelineApi.listDeployments).toHaveBeenCalledWith('failed', 1, true, {})
    await waitFor(() => expect(pipelineApi.listDeployments).toHaveBeenCalledWith('failed', 1, false, {}))
    expect(configurationCanvasApi.getPage).not.toHaveBeenCalled()
  })

  it('never reports a failed drift fetch as an empty incident list', async () => {
    vi.mocked(pipelineApi.getDriftRecords).mockRejectedValueOnce(new Error('Offline'))
    dashboard()
    expect(await screen.findByRole('alert')).toHaveTextContent('Drift records unavailable')
    expect(screen.queryByText('No open drift incidents')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('No open drift incidents')).toBeInTheDocument()
  })

  it('loads every page for app lists and honors explicit page requests', async () => {
    const mock = vi.mocked(configurationCanvasApi.getPage)
    const fixture = await mock()
    const page = { ...fixture, pagination: { ...pagination, totalPages: 2 } }
    mock.mockClear().mockResolvedValueOnce(page).mockResolvedValueOnce(fixture)
    expect(await configurationCanvasApi.getAll({ toolType: 'gateway' })).toHaveLength(2)
    expect(mock).toHaveBeenLastCalledWith({ toolType: 'gateway', page: 2, limit: 100 })
    mock.mockResolvedValueOnce(page)
    expect(await configurationCanvasApi.getAll({ page: 1 })).toHaveLength(1)
  })
})
