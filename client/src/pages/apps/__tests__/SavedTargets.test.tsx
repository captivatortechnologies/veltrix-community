import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ApprovalSubmissionDialog } from '@/components/shared/ConfigurationCanvas/components/ApprovalSubmissionDialog'
import type { ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas'
import { DeployConfirmDialog } from '../DeployConfirmDialog'

vi.mock('../ReleasePreview', () => ({ ReleasePreview: () => null }))
const tags = ['Test', 'Stage'].map(name => ({ tagId: name, tag: { id: name, name } }))
const config = { name: 'Roles', id: 'c', version: 3, tags } as ConfigurationCanvasListItem

it('carries both saved targets through approval without another selection', async () => {
  const send = vi.fn().mockResolvedValue(undefined)
  render(<ApprovalSubmissionDialog isOpen configName="Roles" initialSelectedEnvironments={tags.map(t => t.tagId)}
    fetchTags={async () => [...tags.map(t => t.tag), { id: 'prod', name: 'Production' }]}
    fetchUsers={async () => [{ id: 'r', name: 'Reviewer', email: 'r@example.test' }]}
    onSubmit={send} onClose={vi.fn()} />)
  fireEvent.click(await screen.findByRole('checkbox', { name: /Reviewer/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Submit for Approval' }))
  await waitFor(() => expect(send).toHaveBeenCalledWith(expect.objectContaining({ environmentIds: ['Test', 'Stage'] })))
})

it('names every saved destination and only sends the confirmed target', () => {
  const confirm = vi.fn()
  const props = { config, blockedReason: () => null, onCancel: vi.fn(), onConfirm: confirm }
  const view = render(<DeployConfirmDialog {...props} />)
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(confirm).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Deploy to Stage' }))
  expect(confirm.mock.calls).toEqual([['Stage']])
  view.rerender(<DeployConfirmDialog {...props} config={{ ...config, reviewEnvironmentIds: ['Stage'] }} />)
  expect(screen.getByRole('button', { name: 'Deploy to Test' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Deploy to Stage' })).toBeEnabled()
  view.rerender(<DeployConfirmDialog {...props} blockedReason={row => row.tags?.[0].tagId === 'Stage' ? 'Missing connection' : null} />)
  expect(screen.getByRole('button', { name: 'Deploy to Stage' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Deploy to Test' })).toBeEnabled()
})
