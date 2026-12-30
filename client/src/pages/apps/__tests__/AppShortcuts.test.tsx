import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { EnabledApp } from '../../../services/appService'
import { AppFinder } from '../AppFinder'
import { QuickAccess } from '../QuickAccess'
import { ConfigTypeDirectory } from '../overview/ConfigTypeDirectory'
import { shortcutId, useAppShortcuts } from '../useAppShortcuts'
import { matchesStatus, pipelineOptions, pipelinePath } from '../pipelineStatus'

const identity = vi.hoisted(() => ({ id: 'test-user', customerId: 'workspace' }))
vi.mock('../../../services/authService', async importOriginal => ({
  ...await importOriginal<typeof import('../../../services/authService')>(),
  getUser: () => identity,
}))

const app = {
  appId: 'edge', name: 'Edge', configurationTypes: [{ id: 'rules', name: 'Rules' }],
  pages: [{ label: 'Audit', path: '/audit', nav: 'sidebar', requiresPermission: { resource: 'audit', action: 'read' } }],
} as EnabledApp

beforeEach(() => {
  identity.id = 'test-user'
  identity.customerId = 'workspace'
})

afterEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

it('syncs pins between the directory and page finder and removes them immediately', () => {
  render(<MemoryRouter>
    <AppFinder appId="edge" name="Edge" active={null} items={[{ label: 'Rules', path: '/config/rules', group: 'config' }]} />
    <ConfigTypeDirectory appId="edge" types={[{ id: 'rules', name: 'Rules', count: 1 }]} />
  </MemoryRouter>)
  fireEvent.click(screen.getByRole('button', { name: 'Pin Rules' }))
  fireEvent.click(screen.getByRole('button', { name: 'Find a page in Edge' }))
  fireEvent.click(screen.getByRole('button', { name: 'Pinned' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('1 result')
  const unpin = screen.getAllByRole('button', { name: 'Unpin Rules' }).find(button => button.closest('[role=dialog]'))
  fireEvent.click(unpin!)
  expect(screen.getByRole('dialog')).toHaveTextContent('0 results')
})

it('resolves saved paths against the current permissions and enabled apps', () => {
  const hook = renderHook(useAppShortcuts)
  act(() => {
    hook.result.current.toggle(shortcutId('edge', '/audit'))
    hook.result.current.visit(shortcutId('edge', '/removed'))
  })
  const view = (enabled: boolean, allowed: boolean) => <MemoryRouter>
    <QuickAccess apps={enabled ? [app] : []} hasPermission={() => allowed} />
  </MemoryRouter>
  const { rerender } = render(view(true, true))
  expect(screen.getByRole('link')).toHaveAttribute('href', '/apps/edge/audit')
  rerender(view(true, false))
  expect(screen.queryByRole('link')).toBeNull()
  rerender(view(false, true))
  expect(screen.queryByRole('link')).toBeNull()
})

it('keeps pins separate by workspace and user and only retains 12 distinct recent routes', () => {
  const { result, rerender } = renderHook(useAppShortcuts)
  act(() => {
    result.current.toggle('pin')
    for (let n = 0; n < 14; n++) result.current.visit(String(n))
    result.current.visit('6')
  })
  expect(result.current.recent).toHaveLength(12)
  expect(result.current.recent[0]).toBe('6')
  identity.customerId = 'other'
  rerender()
  expect(result.current.pins).toEqual([])
  expect(result.current.recent).toEqual([])
  identity.customerId = 'workspace'
  identity.id = 'other'
  rerender()
  expect(result.current.pins).toEqual([])
  identity.id = 'test-user'
  rerender()
  act(() => { result.current.clear() })
  expect(result.current.recent).toEqual([])
  expect(result.current.pins).toEqual(['pin'])
})

it('merges updates from separate tabs inside a shared lock', async () => {
  const queue: Array<() => void> = []
  const request = vi.fn((_key: string, save: () => void) => {
    queue.push(save)
    return Promise.resolve()
  })
  const original = Object.getOwnPropertyDescriptor(navigator, 'locks')
  Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true })
  try {
    const first = renderHook(useAppShortcuts)
    const second = renderHook(useAppShortcuts)
    first.result.current.toggle('first')
    second.result.current.toggle('second')
    expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0])
    act(() => queue.forEach(save => save()))
    expect(first.result.current.pins).toEqual(['second', 'first'])
  } finally {
    if (original) Object.defineProperty(navigator, 'locks', original)
    else Reflect.deleteProperty(navigator, 'locks')
  }
})

it('does not remember a route missing from the menu', () => {
  render(<MemoryRouter><AppFinder appId="edge" name="Edge" active="/hidden" items={[]} /></MemoryRouter>)
  expect(renderHook(useAppShortcuts).result.current.recent).toEqual([])
})

it('distinguishes pending reviews from work that needs attention', () => {
  expect(pipelinePath('edge', 'attention')).toBe('/apps/edge/pipeline?status=attention')
  expect(matchesStatus('PENDING_APPROVAL', 'attention')).toBe(false)
  for (const status of ['CHANGES_REQUESTED', 'DEPLOYMENT_FAILED', 'VALIDATION_FAILED', 'DEPLOYMENT_PAUSED', 'ROLLED_BACK']) {
    expect(matchesStatus(status, 'attention')).toBe(true)
  }
  expect(matchesStatus('DEPLOYED', 'APPROVED')).toBe(false)
  expect(pipelineOptions([], 'APPROVED').some(x => x.value === 'APPROVED')).toBe(true)
})
