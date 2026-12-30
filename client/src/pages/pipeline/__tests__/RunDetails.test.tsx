import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useSearchParams } from 'react-router-dom'
import { pipelineApi, type Deployment } from '@/components/shared/Pipeline'
import { RunDetails } from '../RunDetails'

vi.mock('@/services/authService', () => ({ getUser: () => ({ customerId: 'test' }) }))

const run: Deployment = {
  id: 'run-1', canvasId: 'cfg', environmentId: 'prod', strategy: 'ROLLING',
  status: 'FAILED', error: 'Health check timed out', recovery: { version: 4 },
  environment: { id: 'prod', name: 'Production' }, triggeredBy: null,
  canvas: { name: 'Retention', toolType: 'example', entityType: 'indexes' },
  canaryPercent: null, healthScore: null, errorRate: null, completedAt: null,
  createdAt: '2026-12-28T00:00:00Z',
}

function Route({ canWrite }: { canWrite: boolean }) {
  const [params] = useSearchParams()
  const location = useLocation()
  const id = params.get('deploymentId')
  return <>
    <output data-testid="location">{location.search}</output>
    {id && <RunDetails key={id} id={id} canWrite={canWrite} />}
  </>
}

function setup(data = run, canWrite = true) {
  const load = vi.spyOn(pipelineApi, 'getDeploymentStatus').mockResolvedValue(data)
  const retry = vi.spyOn(pipelineApi, 'retryDeployment').mockResolvedValue({ deploymentId: 'next' })
  const resume = vi.spyOn(pipelineApi, 'resumeDeployment').mockResolvedValue(undefined)
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/pipeline?view=failed&q=audit&days=7&deploymentId=run-1']}>
        <Route canWrite={canWrite} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { load, retry, resume }
}

afterEach(() => vi.restoreAllMocks())

describe('RunDetails', () => {
  it('shows the target and version before retry and preserves filters on the new run', async () => {
    const { retry, load } = setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Retry deployment' }))
    expect(screen.getByText('v4')).toBeInTheDocument()
    expect(screen.getByText('Production')).toBeInTheDocument()
    expect(retry).not.toHaveBeenCalled()
    load.mockResolvedValue({ ...run, id: 'next', status: 'QUEUED', recovery: undefined, error: null })
    await userEvent.click(screen.getByRole('button', { name: 'Confirm retry' }))
    await screen.findByText(/Checking status/)
    expect(retry).toHaveBeenCalledWith('run-1')
    expect(screen.getByTestId('location')).toHaveTextContent('view=failed&q=audit&days=7&deploymentId=next')
  })

  it('allows keyboard cancellation without sending a request', async () => {
    const { retry } = setup()
    await userEvent.click(await screen.findByRole('button', { name: 'Retry deployment' }))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry deployment' })).toHaveFocus())
    expect(retry).not.toHaveBeenCalled()
  })

  it('keeps the error visible to a read-only operator without showing retry', async () => {
    setup(run, false)
    await screen.findByText('Health check timed out')
    expect(screen.queryByRole('button', { name: 'Retry deployment' })).not.toBeInTheDocument()
  })

  it('requires refreshing after an uncertain result and links to the newer run', async () => {
    const { retry, load } = setup()
    retry.mockRejectedValue(new Error('Connection interrupted'))
    await userEvent.click(await screen.findByRole('button', { name: 'Retry deployment' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm retry' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Connection interrupted')
    load.mockResolvedValue({ ...run, recovery: { blockedReason: 'Newer run', newerRunId: 'newer' } })
    await userEvent.click(screen.getByRole('button', { name: 'Refresh run' }))
    expect(await screen.findByRole('link', { name: 'View newer run' })).toHaveAttribute('href', expect.stringContaining('deploymentId=newer'))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('resumes the original run and refreshes its status', async () => {
    const { retry, resume, load } = setup({ ...run, status: 'PAUSED', error: null })
    await userEvent.click(await screen.findByRole('button', { name: 'Resume deployment' }))
    load.mockResolvedValue({ ...run, status: 'SUCCEEDED', error: null, recovery: undefined })
    await userEvent.click(screen.getByRole('button', { name: 'Confirm resume' }))
    await screen.findByText('Deployment succeeded in Production.')
    expect(resume).toHaveBeenCalledWith(run.id)
    expect(retry).not.toHaveBeenCalled()
  })
})
