import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { DeploymentHistory } from '../DeploymentHistory'

vi.mock('../appConfigResources', () => ({
  getCanvasDeployments: async () => [
    { id: 'a/b', environmentId: 'stage', status: 'PAUSED', healthScore: 0 },
    { id: 'latest', environmentId: 'prod', status: 'SUCCEEDED', previousDeploymentId: 'previous',
      startedAt: '2026-01-01T00:00:00Z', completedAt: '2026-01-01T00:01:03Z', healthScore: 96 },
    { id: 'old', environmentId: 'stage', status: 'FAILED', healthScore: null },
    { id: 'restore', environmentId: 'dev', status: 'ROLLED_BACK', healthScore: 101 },
  ],
}))

describe('deployment health and recovery', () => {
  it('distinguishes zero from missing or invalid measurements and opens only the latest recovery', async () => {
    render(<DeploymentHistory canvasId="config" />)
    expect(await screen.findByText('Health 0%')).toBeTruthy()
    expect(screen.getAllByText('Health unavailable')).toHaveLength(2)
    expect(screen.getByText('Duration 1m 3s')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Review recovery' }).getAttribute('href')).toBe('/pipeline?deploymentId=a%2Fb')
    expect(screen.getByText(/Updating every 10 seconds/)).toBeTruthy()
  })
  it('scopes outcomes and preserves rollback eligibility when filtering', async () => {
    const review = vi.fn()
    render(<DeploymentHistory canvasId="config" onReview={review} />)
    fireEvent.click(await screen.findByRole('button', { name: /Needs attention 2/ }))
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    fireEvent.change(screen.getByLabelText('Deployment environment'), { target: { value: 'prod' } })
    expect(screen.getByText('No deployments match these filters.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Needs attention 0/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Review rollback' }))
    expect(review).toHaveBeenCalledWith('latest')
  })
})
