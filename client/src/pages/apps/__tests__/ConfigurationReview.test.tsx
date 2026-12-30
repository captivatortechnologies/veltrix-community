import { reviewValue } from '../ReleasePreview'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { ApprovalSubmissionDialog } from '@/components/shared/ConfigurationCanvas/components/ApprovalSubmissionDialog'
import { ConfigurationFields } from '../ConfigurationFields'
import { DeploymentHistory } from '../DeploymentHistory'
import { RollbackReview } from '../RollbackReview'
import { checkPromotion, getCanvasDeployments } from '../appConfigResources'
import { rollbackChoices, sameTarget } from '../rollbackTargets'

vi.mock('../appConfigResources', () => ({ getCanvasDeployments: vi.fn(), checkPromotion: vi.fn() }))
const config = { id: 'canvas', name: 'Portal' }
const prod = { id: 'prod-new', environmentId: 'prod', status: 'SUCCEEDED', previousDeploymentId: 'prod-old' }
const stage = { ...prod, id: 'stage-new', environmentId: 'stage', previousDeploymentId: 'stage-old' }
const history = vi.mocked(getCanvasDeployments)
const confirm = () => screen.getByRole('button', { name: 'Roll back' })

describe('Deployment review', () => {
  it('offers the latest eligible success per environment and checks the previous ID', () => {
    const failed = { ...prod, id: 'failed', status: 'FAILED' }
    expect(rollbackChoices([failed, prod, stage, { ...prod, id: 'prod-old' }])).toEqual([prod, stage])
    expect(sameTarget([{ ...prod, previousDeploymentId: 'changed' }], prod)).toBe(false)
    expect(rollbackChoices([{ ...prod, previousDeploymentId: null }, prod])).toEqual([])
  })

  it.each(['ROLLED_BACK', 'ROLLING_BACK', 'IN_PROGRESS', 'PAUSED', 'QUEUED', 'HEALTH_CHECKING'])(
    'prevents reaching past a %s run in the same environment', status => {
      expect(rollbackChoices([{ ...prod, status }, prod, stage])).toEqual([stage])
    },
  )

  it('does not expose a stale rollback through status filters', async () => {
    history.mockResolvedValue([{ ...prod, id: 'active', status: 'IN_PROGRESS' }, prod])
    render(<DeploymentHistory canvasId="canvas" onReview={vi.fn()} />)
    fireEvent.change(await screen.findByLabelText('Deployment result'), { target: { value: 'SUCCEEDED' } })
    expect(screen.getByText('1 of 2 runs')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Review rollback' })).toBeNull()
  })

  it('keeps the last history visible but blocks rollback if live updates stop', async () => {
    vi.useFakeTimers()
    try {
      history.mockResolvedValueOnce([prod, { ...stage, status: 'IN_PROGRESS' }]).mockRejectedValueOnce(new Error('offline'))
      render(<DeploymentHistory canvasId="canvas" onReview={vi.fn()} />)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      expect(screen.getByText('Review rollback')).toBeInTheDocument()
      await act(async () => { await vi.advanceTimersByTimeAsync(10000) })
      expect(screen.getByRole('alert')).toHaveTextContent('Updates stopped')
      expect(screen.getByText('2 of 2 runs')).toBeInTheDocument()
      expect(screen.queryByText('Review rollback')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('requires a choice when there are several targets and confirms the selected one', async () => {
    history.mockResolvedValue([prod, stage])
    const resolve = vi.fn()
    render(<RollbackReview config={config} resolve={resolve} />)
    const picker = await screen.findByRole('combobox')
    expect(confirm()).toBeDisabled()
    fireEvent.change(picker, { target: { value: stage.id } })
    expect(screen.getByText(stage.previousDeploymentId)).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: ' Restore access ' } })
    fireEvent.click(confirm())
    await waitFor(() => expect(resolve).toHaveBeenCalledWith({ id: stage.id, environment: 'stage', reason: 'Restore access' }))
  })

  it('blocks a changed deployment and lets the operator cancel', async () => {
    history.mockResolvedValueOnce([prod]).mockResolvedValue([{ ...prod, id: 'new-run' }])
    const resolve = vi.fn()
    render(<RollbackReview config={config} preferred={prod.id} resolve={resolve} />)
    await screen.findByText(prod.id)
    fireEvent.click(confirm())
    await screen.findByText(/Deployment history changed/)
    expect(resolve).not.toHaveBeenCalled()
    expect(confirm()).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(resolve).toHaveBeenCalledWith(null)
  })

  it('stops on a failed recheck', async () => {
    history.mockResolvedValueOnce([prod]).mockRejectedValueOnce(new Error('offline'))
    const resolve = vi.fn()
    render(<RollbackReview config={config} resolve={resolve} />)
    await screen.findByText(prod.id)
    fireEvent.click(confirm())
    await screen.findByText(/Could not verify/)
    expect(resolve).not.toHaveBeenCalled()
  })
})

it('filters fields without rendering a password or searching its value', () => {
  const props = { config, detail: { sections: [{ name: 'Auth', fields: [
    { key: 'login', label: 'Account', value: 'Portal user' },
    { key: 'pass', label: 'Password', fieldType: 'password', value: 'test-private', required: true },
  ] }] } } as unknown as ComponentProps<typeof ConfigurationFields>
  render(<ConfigurationFields {...props} />)
  expect(screen.queryByText('test-private')).toBeNull()
  fireEvent.click(screen.getByText('Required only'))
  expect(screen.queryByText('Account')).toBeNull()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'test-private' } })
  fireEvent.click(screen.getByText('Clear filters'))
  expect(screen.getByText('Account')).toBeInTheDocument()
})

it('keeps the note and selection after a failed approval request and a parent refresh', async () => {
  const props = {
    configName: config.name, isOpen: true, onClose: vi.fn(),
    initialSelectedEnvironments: ['prod', 'removed'],
    fetchTags: async () => [{ id: 'prod', name: 'Production' }],
    fetchUsers: async () => [{ id: 'u1', name: 'Lee', email: 'lee@example.test', role: 'Editor' }],
    onSubmit: vi.fn().mockRejectedValueOnce(new Error('Retry request')).mockResolvedValue(undefined),
  }
  const { rerender } = render(<ApprovalSubmissionDialog {...props} />)
  fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'editor' } })
  fireEvent.click(screen.getByRole('checkbox', { name: /Lee/ }))
  fireEvent.change(screen.getByPlaceholderText(/What changed/), { target: { value: 'Check access' } })
  const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Submit for Approval' }))
  submit()
  await screen.findByText('Retry request')
  expect(props.onClose).not.toHaveBeenCalled()
  rerender(<ApprovalSubmissionDialog {...props} fetchUsers={async () => []} />)
  submit()
  await waitFor(() => expect(props.onClose).toHaveBeenCalledOnce())
  expect(props.onSubmit).toHaveBeenLastCalledWith({ approverIds: ['u1'], environmentIds: ['prod'], comment: 'Check access' })
})

it('excludes API identities and supports closing a selection from the keyboard', async () => {
  const close = vi.fn()
  render(<ApprovalSubmissionDialog configName="Test" isOpen onClose={close} onSubmit={vi.fn()}
    fetchUsers={async () => [
      { id: 'key', name: 'Machine', email: 'key@demo.apikey.system.veltrix.internal' },
      { id: 'lee', name: 'Lee', email: 'lee@example.test' },
    ]}
    fetchTags={async () => [{ id: 'test', name: 'Sandbox' }]}
  />)
  await screen.findByRole('checkbox', { name: /Lee/ })
  expect(screen.queryByText('Machine')).toBeNull()
  const trigger = screen.getByRole('combobox', { name: 'Target environments' })
  fireEvent.click(trigger)
  const filter = await screen.findByLabelText('Filter options')
  fireEvent.keyDown(filter, { key: 'ArrowDown' })
  const option = screen.getByRole('option', { name: 'Sandbox' })
  expect(option).toHaveFocus()
  fireEvent.keyDown(option, { key: 'Enter' })
  expect(option).toHaveAttribute('aria-selected', 'true')
  fireEvent.keyDown(option, { key: 'Escape' })
  expect(screen.queryByRole('listbox')).toBeNull()
  expect(trigger).toHaveFocus()
  expect(close).not.toHaveBeenCalled()
})

it('removes the submitter and creator when independent review is requested', async () => {
  const send = vi.fn().mockResolvedValue(undefined)
  render(<ApprovalSubmissionDialog configName="Test" isOpen submitterId="1" creatorId="2" onClose={vi.fn()} onSubmit={send}
    initialSelectedEnvironments={['stage']} fetchTags={async () => [{ id: 'stage', name: 'Stage' }]}
    fetchUsers={async () => ['Sender', 'Author', 'Reviewer'].map((name, i) => ({ name, email: name + '@example.test', id: String(i + 1) }))} />)
  fireEvent.click(await screen.findByRole('checkbox', { name: /Sender/ }))
  fireEvent.click(screen.getByRole('checkbox', { name: /Require independent/ }))
  expect(screen.queryByRole('checkbox', { name: /Sender|Author/ })).toBeNull()
  const submit = screen.getByRole('button', { name: 'Submit for Approval' })
  expect(submit).toBeDisabled()
  fireEvent.click(screen.getByRole('checkbox', { name: /Reviewer/ }))
  fireEvent.click(submit)
  await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ approverIds: ['3'], independentReview: true })))
})

it('only offers first-run removal with explicit eligibility and rechecks the same target', () => {
  const row = { id: 'new', environmentId: 'one', status: 'SUCCEEDED', previousDeploymentId: null, canRemoveCreatedGroups: true }
  expect(rollbackChoices([row])).toEqual([row])
  expect(sameTarget([{ ...row, canRemoveCreatedGroups: false }], row)).toBe(false)
})

it('keeps secret values and structured payloads out of field previews', () => {
  expect(reviewValue('select/groupType', 'static')).toBe('Static')
  expect(reviewValue('Group/fields/groupType', 'staticByID')).toBe('Static by ID')
  expect(reviewValue('select/groupType', 'unknown')).toBe('Value hidden')
  expect(reviewValue('password/name', 'hidden')).toBe('Protected')
  expect(reviewValue('Group/fields/apiKey', 'hidden')).toBe('Protected')
  expect(reviewValue('description', { nested: 'hidden' })).toBe('Value hidden')
  expect(reviewValue('Group/fields/description', 'Review')).toBe('Review')
})

it('describes first-run group removal without promising a previous version', async () => {
  history.mockResolvedValue([{ id: 'first', status: 'SUCCEEDED', environmentId: 'stage', canRemoveCreatedGroups: true }])
  render(<RollbackReview config={config} preferred="first" resolve={vi.fn()} />)
  expect(await screen.findByText('Remove newly created Okta groups')).toBeInTheDocument()
  expect(screen.queryByText('Previous deployment')).toBeNull()
})

it('prefills the single saved rollback target even with older deployments elsewhere', async () => {
  history.mockResolvedValue([prod, stage])
  render(<RollbackReview config={{ ...config, tags: [{ tagId: 'stage' }] }} resolve={vi.fn()} />)
  expect(await screen.findByText(stage.id)).toBeInTheDocument()
  expect(screen.queryByText(prod.id)).toBeNull()
})

it('checks the saved destination from deployment history only after opening review', async () => {
  history.mockResolvedValue([prod])
  vi.mocked(checkPromotion).mockResolvedValue({ version: 3 })
  const promotionConfig = { ...config, version: 3, status: 'DEPLOYED', entityType: 'groups',
    tags: ['prod', 'stage'].map(id => ({ tagId: id, tag: { id, name: id } })),
  } as NonNullable<ComponentProps<typeof DeploymentHistory>['promotionConfig']>
  render(<DeploymentHistory canvasId="canvas" promotionConfig={promotionConfig} />)
  const review = await screen.findByRole('button', { name: 'Review promotion' })
  expect(checkPromotion).not.toHaveBeenCalled()
  fireEvent.click(review)
  expect(await screen.findByText(/Destination approval and dependencies verified/)).toBeInTheDocument()
  expect(checkPromotion).toHaveBeenCalledWith(prod.id, 'stage')
  expect(screen.getByLabelText('Destination environment')).toHaveValue('stage')
})
