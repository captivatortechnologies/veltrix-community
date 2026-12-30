import React from 'react'
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { KeyDirectory } from '../KeyDirectory'
import { useProviderFilters } from '../../../components/ui/ProviderFilters'
import ProfileSettingsPage from '../../profile/ProfileSettingsPage'
import { updateSettings } from '../../../services/profileService'

vi.mock('../../../services/profileService', () => ({
  getSettings: async () => ({ notifications: { email: true, mobile: false, browser: false }, twoFactorEnabled: false }),
  updateSettings: vi.fn(),
}))
vi.mock('../../profile/TwoFactorSection', () => ({ TwoFactorSection: () => null }))
vi.mock('../../../services/authService', () => ({ changePassword: vi.fn() }))

function Providers() {
  const { matches, controls } = useProviderFilters()
  const visible = ['Cloud', 'Network'].filter(name => matches(name, name === 'Cloud' ? [{ name: 'Staging' }] : []))
  return <>{controls(visible.length)}{visible.map(name => <p key={name}>{name}</p>)}</>
}

describe('Workspace controls', () => {
  it('combines expiry filters with role search and hides write actions for readers', async () => {
    const user = userEvent.setup()
    const key = { id: 'a', name: 'Reporting', type: 'api' as const, key: '••••', roleName: 'Analyst',
      lastUsed: null, createdAt: new Date().toISOString(), expiresAt: null }
    render(<KeyDirectory keys={[key, { ...key, id: 'b', name: 'Release', expiresAt: new Date(Date.now() + 86400000).toISOString() }]} />)
    await user.click(screen.getByRole('button', { name: /Expires soon/ }))
    expect(screen.queryByText('Reporting')).toBeNull()
    expect(screen.queryByRole('button', { name: /Delete/ })).toBeNull()
    await user.type(screen.getByRole('searchbox'), 'analyst')
    expect(screen.getByText('Release')).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox'), 'z')
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText('Reporting')).toBeInTheDocument()
  })

  it('finds configured providers by connection name and clears both filters', async () => {
    const user = userEvent.setup()
    render(<Providers />)
    await user.click(screen.getByRole('button', { name: 'Configured only' }))
    expect(screen.queryByText('Network')).toBeNull()
    await user.type(screen.getByRole('searchbox'), 'Staging')
    expect(screen.getByText('Cloud')).toBeInTheDocument()
    await user.type(screen.getByRole('searchbox'), 'z')
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByText('Network')).toBeInTheDocument()
  })

  it('keeps preferences through a failed save and clears the error after retry', async () => {
    vi.mocked(updateSettings).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({} as never)
    const user = userEvent.setup()
    render(<ProfileSettingsPage />)
    const email = await screen.findByLabelText('Email notifications')
    const save = screen.getByRole('button', { name: 'Save Changes' })
    expect(save).toBeDisabled()
    await user.click(email)
    await user.click(save)
    await screen.findByRole('alert')
    expect(email).not.toBeChecked()
    await user.click(save)
    await screen.findByText('Notification preferences saved.')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(save).toBeDisabled()
  })
})
