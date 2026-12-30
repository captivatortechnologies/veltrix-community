import React from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { Execution, Promote } from '../PlanControls'
import { checkPromotion, readDeploymentPlan, startDeploymentPlan } from '../../appConfigResources'

vi.mock('../../appConfigResources', () => ({
  checkPromotion: vi.fn(),
  readDeploymentPlan: vi.fn(),
  startDeploymentPlan: vi.fn(),
}))

beforeEach(() => {
  sessionStorage.clear()
  vi.resetAllMocks()
})

const live = {
  id: 'app',
  type: 'apps',
  name: 'Application',
  version: 2,
  status: 'DEPLOYED',
  deploymentId: 'live',
}
const pending = { id: 'link', type: 'assignments', name: 'Access', version: 3, status: 'APPROVED' }
const nodes = new Map([
  [live.id, live],
  [pending.id, pending],
])
const props = {
  appId: 'example',
  env: 'source',
  nodes,
  plan: [live, pending],
  blocked: false,
  refresh: vi.fn(),
}

test('the confirmation only covers the exact version reviewed', () => {
  const ui = render(<Execution {...props} />)
  const deploy = screen.getByRole('button', { name: 'Deploy in order' }) as HTMLButtonElement
  expect(deploy.disabled).toBe(true)
  fireEvent.click(screen.getByRole('checkbox'))
  expect(deploy.disabled).toBe(false)
  ui.rerender(<Execution {...props} plan={[live, { ...pending, version: 4 }]} />)
  expect(deploy.disabled).toBe(true)
})

test('opening a previous plan shows recovery without replaying the job', async () => {
  vi.mocked(readDeploymentPlan).mockResolvedValue({
    state: 'Recovered',
    outcomes: [{ id: pending.id, state: 'Rolled back' }],
  })
  render(<Execution {...props} />)
  fireEvent.click(screen.getByText('Find a previous plan'))
  fireEvent.change(screen.getByLabelText('Plan number'), { target: { value: '7' } })
  fireEvent.click(screen.getByRole('button', { name: 'View outcome' }))
  expect(await screen.findByText('Recovered')).toBeTruthy()
  expect(readDeploymentPlan).toHaveBeenCalledWith('7', 'example', 'source')
  expect(startDeploymentPlan).not.toHaveBeenCalled()
})

test('promotion stays disabled if destination approval is missing', async () => {
  vi.mocked(checkPromotion).mockRejectedValue(new Error('Approval required'))
  render(
    <Promote
      node={live}
      env="source"
      tags={[
        { id: 'source', name: 'Test' },
        { id: 'target', name: 'Stage' },
      ]}
    />,
  )
  expect(screen.getByLabelText('Destination environment')).toHaveValue('target')
  expect(checkPromotion).toHaveBeenCalledWith('live', 'target')
  expect(await screen.findByText('Approval required')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Promote to Stage' }) as HTMLButtonElement).disabled).toBe(true)
})

test('does not choose on behalf of the operator when several destinations are saved', async () => {
  vi.mocked(checkPromotion).mockResolvedValue({ version: 2 })
  render(<Promote node={live} env="source" tags={[
    { id: 'source', name: 'Test' }, { id: 'target', name: 'Stage' }, { id: 'other', name: 'QA' },
  ]} />)
  expect(checkPromotion).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Destination environment'), { target: { value: 'other' } })
  await screen.findByText(/Destination approval and dependencies verified/)
  expect(checkPromotion).toHaveBeenCalledWith('live', 'other')
  expect(screen.getByRole('button', { name: 'Promote to QA' })).toBeEnabled()
})
