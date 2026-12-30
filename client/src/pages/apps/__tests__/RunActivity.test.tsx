import { act, render, renderHook, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { RunActivity } from '../RunActivity'
import { useRunActivity } from '../useRunActivity'
import { pollDeployment } from '../appConfigResources'
import { generateCommitMessage, getActionColorClasses } from '@/components/shared/VersionControl/utils/formatUtils'
import type { VersionEntry } from '@/components/shared/VersionControl/types'

vi.mock('../appConfigResources', () => ({ pollDeployment: vi.fn() }))
const run = { id: 'run-1234', canvasId: 'cfg', name: 'Portal', action: 'Rollback', environment: 'Staging' } as const

it('keeps the last known status across a connection failure without declaring success', async () => {
  vi.mocked(pollDeployment).mockImplementationOnce(async (id, options) => {
    const last = { id, status: 'IN_PROGRESS' }
    options?.onStatus?.(last)
    options?.onStatus?.(null)
    return last
  })
  const hook = renderHook(() => useRunActivity())
  await act(async () => { await hook.result.current.trackRun(run) })
  const { runs, dismiss } = hook.result.current
  render(<RunActivity runs={runs} dismiss={dismiss} />)
  expect(screen.getByText(/Latest status unavailable/)).toBeInTheDocument()
  expect(screen.getByText(/in progress/)).toBeInTheDocument()
  expect(screen.queryByText('Complete')).toBeNull()
})

it('does not revive a dismissed run when polling finishes', async () => {
  let finish!: () => void
  vi.mocked(pollDeployment).mockImplementationOnce(id => new Promise(resolve => {
    finish = () => resolve({ id, status: 'ROLLED_BACK' })
  }))
  const hook = renderHook(() => useRunActivity())
  act(() => { void hook.result.current.trackRun(run) })
  act(() => hook.result.current.dismiss(run.id))
  await act(async () => finish())
  expect(hook.result.current.runs).toHaveLength(0)
})

it('renders saved versions and does not assume every deployment targets production', () => {
  const entry = { action: 'RESTORED', entityName: 'Portal', details: {} } as VersionEntry
  expect(getActionColorClasses(entry.action)).toBeTruthy()
  expect(generateCommitMessage(entry)).toContain('Restored')
  expect(generateCommitMessage({ ...entry, action: 'DEPLOYED' })).toBe('Deployed "Portal"')
  expect(generateCommitMessage({ ...entry, action: 'DEPLOYED', deployState: 'failed' })).toContain('failed')
})
