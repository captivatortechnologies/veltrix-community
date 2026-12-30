import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import OrganizationPage from '../OrganizationPage'
import ProfilePage from '../../profile/ProfilePage'
import { getOrganization } from '@/services/organizationService'
import { getProfile } from '@/services/profileService'

vi.mock('@/services/organizationService', () => ({ getOrganization: vi.fn() }))
vi.mock('@/services/profileService', () => ({ getProfile: vi.fn() }))

describe('Loading saved records', () => {
  it('only enables editing once the organization loads', async () => {
    vi.mocked(getOrganization).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({
      name: 'Northstar', shortName: 'ns', website: '', phone: '', email: '', address: '', city: '',
      state: '', zipCode: '', country: '', industry: '', description: '', logo: '',
    })
    render(<OrganizationPage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load')
    expect(screen.queryByRole('button', { name: 'Edit Information' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Edit Information' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('retries a failed profile request and shows initials without a photo', async () => {
    vi.mocked(getProfile).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({
      id: '1', name: 'Taylor Lee', email: 't@example.test', role: 'Admin',
    })
    render(<ProfilePage />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load')
    expect(screen.queryByRole('button', { name: 'Edit Profile' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('TL')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit Profile' })).toBeInTheDocument()
  })
})
