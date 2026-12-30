import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest'
import DriftOverview from '../DriftOverview'
import { pipelineApi } from '../../../components/shared/Pipeline'
import type { PaginatedResponse, DriftRecord } from '../../../components/shared/Pipeline'
import { ToastProvider } from '../../../components/shared/Toast'

vi.mock('../../../hooks/usePermissions', () => ({ usePermissions: () => ({ hasPermission: () => true }) }))

vi.mock('../../../components/shared/Pipeline', async () => {
  const actual = await vi.importActual<typeof import('../../../components/shared/Pipeline')>(
    '../../../components/shared/Pipeline'
  )
  return {
    ...actual,
    pipelineApi: {
      ...actual.pipelineApi,
      getDriftRecords: vi.fn(),
      resolveDrift: vi.fn(),
      detectDrift: vi.fn(),
    },
  }
})

const mockDriftData: PaginatedResponse<DriftRecord> = {
  data: [
    {
      id: 'drift-1',
      appId: 'splunk-enterprise',
      configTypeId: 'indexes',
      environmentId: 'env-1',
      componentId: 'comp-1',
      severity: 'critical',
      diffs: [
        { field: 'maxDataSizeMB', expected: 500, actual: 250, severity: 'critical' },
      ],
      isResolved: false,
      detectedAt: new Date().toISOString(),
      resolvedAt: null,
      resolvedAction: null,
      environment: { id: 'env-1', name: 'prod' },
      component: { id: 'comp-1', hostname: 'idx-01.example.com' },
    },
    {
      id: 'drift-2',
      appId: 'crowdstrike',
      configTypeId: 'policies',
      environmentId: 'env-2',
      componentId: 'comp-2',
      severity: 'warning',
      diffs: [
        { field: 'scanInterval', expected: 60, actual: 120, severity: 'warning' },
      ],
      isResolved: false,
      detectedAt: new Date().toISOString(),
      resolvedAt: null,
      resolvedAction: null,
      environment: { id: 'env-2', name: 'staging' },
      component: { id: 'comp-2', hostname: 'sensor-02.example.com' },
    },
  ],
  pagination: {
    page: 1,
    limit: 15,
    total: 2,
    totalPages: 1,
  },
}

const renderComponent = () =>
  render(
    <MemoryRouter initialEntries={['/pipeline/drift']}>
      <ToastProvider>
        <QueryClientProvider client={new QueryClient()}>
          <DriftOverview />
        </QueryClientProvider>
      </ToastProvider>
    </MemoryRouter>
  )

describe('DriftOverview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders loading state initially', () => {
    ;(pipelineApi.getDriftRecords as Mock).mockReturnValue(new Promise(() => {}))
    renderComponent()
    expect(screen.getByText('Loading drift records')).toBeTruthy()
  })

  it('renders drift records', async () => {
    ;(pipelineApi.getDriftRecords as Mock).mockResolvedValue(mockDriftData)
    renderComponent()

    await waitFor(() => {
      expect(screen.getByText('2 records')).toBeTruthy()
    })
  })

  it('renders severity summary cards', async () => {
    ;(pipelineApi.getDriftRecords as Mock).mockResolvedValue(mockDriftData)
    renderComponent()

    await waitFor(() => {
      expect(screen.getByText(/^critical$/i)).toBeTruthy()
      expect(screen.getByText(/^warning$/i)).toBeTruthy()
      expect(screen.getByText(/^info$/i)).toBeTruthy()
    })
  })

  it('renders empty state when no drift', async () => {
    ;(pipelineApi.getDriftRecords as Mock).mockResolvedValue({
      data: [],
      pagination: { page: 1, limit: 15, total: 0, totalPages: 0 },
    })
    renderComponent()

    await waitFor(() => {
      expect(screen.getByText('No unresolved drift detected')).toBeTruthy()
    })
  })

  it('renders error state', async () => {
    ;(pipelineApi.getDriftRecords as Mock).mockRejectedValue(
      new Error('API failure')
    )
    renderComponent()

    await waitFor(() => {
      expect(screen.getByText('API failure')).toBeTruthy()
    })
  })

  it('filters all pages by severity and keeps acknowledged incidents visible', async () => {
    const record = { ...mockDriftData.data[0], resolvedAction: 'acknowledged' }
    vi.mocked(pipelineApi.getDriftRecords).mockResolvedValue({
      ...mockDriftData, data: [record], severityCounts: { critical: 18, warning: 2, info: 0 },
    })
    renderComponent()
    await userEvent.click(await screen.findByText('18'))
    await waitFor(() => expect(pipelineApi.getDriftRecords).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'critical', isResolved: false, page: 1 })
    ))
    expect(await screen.findByText('Acknowledged · Open')).toBeTruthy()
    expect(screen.queryByText('Acknowledge')).toBeNull()
  })

  it('switches filter tabs', async () => {
    ;(pipelineApi.getDriftRecords as Mock).mockResolvedValue(mockDriftData)
    const user = userEvent.setup()
    renderComponent()

    await waitFor(() => {
      expect(screen.getByText('2 records')).toBeTruthy()
    })

    const resolvedBtn = screen.getByText('resolved')
    await user.click(resolvedBtn)

    // Should have called the API again with resolved filter
    expect(pipelineApi.getDriftRecords).toHaveBeenCalledWith(
      expect.objectContaining({ isResolved: true })
    )
  })

  it('runs an on-demand drift check and refreshes the list', async () => {
    ;(pipelineApi.getDriftRecords as Mock).mockResolvedValue(mockDriftData)
    ;(pipelineApi.detectDrift as Mock).mockResolvedValue({
      checked: true,
      unresolved: 2,
      data: mockDriftData.data,
    })
    const user = userEvent.setup()
    renderComponent()

    await waitFor(() => {
      expect(screen.getByText('2 records')).toBeTruthy()
    })

    await user.click(screen.getByText('Check drift now'))

    await waitFor(() => {
      expect(pipelineApi.detectDrift).toHaveBeenCalledWith()
      expect(screen.getByText(/Checked — 2 unresolved/)).toBeTruthy()
    })
    // Refetches the list after the check completes.
    expect(pipelineApi.getDriftRecords).toHaveBeenCalledTimes(2)
  })
})
