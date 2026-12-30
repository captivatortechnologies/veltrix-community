import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pipelineApi } from '@/components/shared/Pipeline'
import { configurationCanvasApi } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import { PipelineQueue } from '../PipelineQueue'
import { dashboardLinks } from '../queueLinks'

vi.mock('@/services/authService', () => ({ getUser: () => ({ id: 'me', customerId: 'test' }) }))
vi.mock('../../apps/reviews/ReviewsDrawer', () => ({ ReviewsDrawer: () => null }))

function Location() {
  return <output data-testid="url">{useLocation().search}</output>
}

function setup(url: string, view: 'approvals' | 'failed' = 'approvals') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <PipelineQueue view={view} />
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return userEvent.setup()
}

const pagination = { page: 1, limit: 10, total: 40, totalPages: 4 }
const url = () => new URLSearchParams(screen.getByTestId('url').textContent ?? '')

describe('Queue filters', () => {
  beforeEach(() => {
    vi.spyOn(pipelineApi, 'getEnvironments').mockResolvedValue([{ id: 'prod', name: 'Production' }])
    vi.spyOn(configurationCanvasApi, 'getPage').mockResolvedValue({ pagination, data: [] })
    vi.spyOn(pipelineApi, 'listDeployments').mockResolvedValue({ pagination, data: [] })
  })
  afterEach(() => vi.restoreAllMocks())

  it('keeps search and environment across queues and removes the approval-only filter from runs', () => {
    const params = new URLSearchParams('view=approvals&q=A%26B&environmentId=prod&mine=1&page=2')
    const links = dashboardLinks(params, 'approvals')
    expect(links.activeDeployments).toBe('/pipeline?view=active&q=A%26B&environmentId=prod')
    expect(links.failedDeployments).toBe('/pipeline?view=failed&q=A%26B&environmentId=prod')
    expect(links.unresolvedDrifts).toBe('/pipeline/drift')
  })

  it('restores shared links, resets pagination and clears the filters together', async () => {
    const user = setup('/pipeline?view=approvals&q=Audit&environmentId=prod&mine=1&page=3')
    expect(await screen.findByRole('option', { name: 'Production' })).toBeTruthy()
    expect(screen.getByRole('checkbox', { name: 'Assigned to me' })).toBeChecked()
    expect(screen.getByRole('searchbox')).toHaveValue('Audit')
    expect(configurationCanvasApi.getPage).toHaveBeenCalledWith({
      status: 'PENDING_APPROVAL', search: 'Audit', environmentId: 'prod', mine: true, page: 3, limit: 10,
    })
    await user.click(screen.getByRole('checkbox'))
    expect(url().has('page')).toBe(false)
    expect(url().has('mine')).toBe(false)
    expect(url().get('environmentId')).toBe('prod')
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(url().toString()).toBe('view=approvals')
    expect(screen.getByRole('searchbox')).toHaveValue('')
    expect(configurationCanvasApi.getPage).toHaveBeenLastCalledWith({ status: 'PENDING_APPROVAL', page: 1, limit: 10 })
  })

  it('keeps the search and environment through time changes and paging', async () => {
    const user = setup('/pipeline?view=failed&days=7', 'failed')
    await user.selectOptions(screen.getByRole('combobox'), await screen.findByRole('option', { name: 'Production' }))
    await user.type(screen.getByRole('searchbox'), 'edge & core')
    const criteria = { search: 'edge & core', environmentId: 'prod' }
    await waitFor(() => expect(pipelineApi.listDeployments).toHaveBeenLastCalledWith('failed', 1, true, criteria))
    expect(screen.queryByRole('checkbox')).toBeNull()
    await user.click(await screen.findByRole('button', { name: 'Next' }))
    await waitFor(() => expect(url().get('page')).toBe('2'))
    expect(url().get('q')).toBe('edge & core')
    expect(pipelineApi.listDeployments).toHaveBeenLastCalledWith('failed', 2, true, criteria)
    await user.click(screen.getByRole('link', { name: 'Show all time' }))
    expect(pipelineApi.listDeployments).toHaveBeenLastCalledWith('failed', 1, false, criteria)
  })

  it('can retry environment loading independently of the queue', async () => {
    vi.mocked(pipelineApi.getEnvironments).mockRejectedValueOnce(new Error('Offline'))
    const user = setup('/pipeline?view=approvals&mine=1')
    await user.click(await screen.findByRole('button', { name: 'Retry environments' }))
    expect(await screen.findByRole('option', { name: 'Production' })).toBeTruthy()
    expect(configurationCanvasApi.getPage).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('checkbox')).toBeChecked()
  })
})
