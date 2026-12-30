import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AppDetailPage from '../AppDetailPage'

const state = vi.hoisted(() => ({
  write: false,
  enabled: true,
  detail: vi.fn(),
}))
vi.mock('@/contexts/AppContext', () => ({
  useApps: () => ({ enabledApps: state.enabled ? [{ appId: 'sample' }] : [] }),
}))
vi.mock('@/services/appService', () => ({ appService: { getAppDetail: state.detail } }))
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ hasPermission: () => state.write }) }))
vi.mock('../AppSettingsDialog', () => ({ default: () => <div>Settings editor</div> }))
vi.mock('../AppShell', () => ({
  AppShell: () => null,
  buildAppNavItems: () => [{ group: 'page', path: '/home' }],
}))

function show(path = '/apps/sample?manage=1') {
  render(<MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/apps/:appId" element={<AppDetailPage />} />
      <Route path="/apps/sample/home" element={<p>Default landing</p>} />
    </Routes>
  </MemoryRouter>)
}

describe('App management', () => {
  beforeEach(() => {
    state.write = false
    state.enabled = true
    state.detail.mockResolvedValue({
      appId: 'sample', name: 'Sample app', version: '1.0', vendor: 'Example', category: 'Network',
      configurationTypes: [{ id: 'rules', name: 'Rules', componentTypes: [] }],
      settings: [{ key: 'host', label: 'Host' }],
    })
  })
  it('keeps the dedicated landing page for ordinary opens', async () => {
    show('/apps/sample')
    expect(await screen.findByText('Default landing')).toBeInTheDocument()
  })
  it('allows authorized editing from the manage link', async () => {
    state.write = true
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit settings' }))
    expect(screen.getByText('Settings editor')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Configure Rules' })).toHaveAttribute('href', '/apps/sample/config/rules')
  })
  it('handles a failed load and keeps editing hidden without write permission', async () => {
    state.detail.mockRejectedValueOnce(new Error('Offline'))
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Sample app')).toBeInTheDocument()
    expect(screen.queryByText('Edit settings')).toBeNull()
  })
  it('does not advertise configuration actions for disabled apps', async () => {
    state.enabled = false
    show()
    expect(await screen.findByText('Not enabled')).toBeInTheDocument()
    expect(screen.queryByText('Configure')).toBeNull()
    expect(screen.getByRole('link', { name: 'Open the marketplace' })).toHaveAttribute('href', '/marketplace?q=Sample%20app')
  })
})
