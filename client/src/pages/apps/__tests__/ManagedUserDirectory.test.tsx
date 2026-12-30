import React from 'react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { configurationCanvasApi, type ConfigurationCanvasListItem as Canvas } from '@/components/shared/ConfigurationCanvas'
import { UserDirectory } from '../ManagedUserDirectory'

vi.mock('@/components/shared/ConfigurationCanvas', () => ({ configurationCanvasApi: { getAll: vi.fn() } }))
vi.mock('../ConfigDetailsModal', () => ({ ConfigDetailsModal: ({config}: {config: Canvas}) => <div role="dialog">{config.name}</div> }))

const profile: Canvas = {
  id: 'user', name: 'Profile change', toolType: 'auth0', entityType: 'users', status: 'ROLLED_BACK',
  version: 1, sectionsCount: 1, createdAt: '2026-01-01', updatedAt: '2026-01-02',
  tags: [{ id: 't', tagId: 'test', canvasId: 'user', tag: { id: 'test', name: 'Sandbox' } }],
  sections: [{ name: 'User', order: 1, fields: [
    { key: 'user_id', value: 'auth0|1', label: 'User ID', order: 1, fieldType: 'text' },
    { key: 'name', value: 'Alex Smith', label: 'Name', order: 2, fieldType: 'text' },
  ] }],
}

afterEach(() => { cleanup(); vi.resetAllMocks() })

describe('directory interactions', () => {
  it('opens linked records for inspection and delegates user actions only for user profiles', async () => {
    const user = userEvent.setup()
    const onProfile = vi.fn()
    vi.mocked(configurationCanvasApi.getAll).mockImplementation(async params =>
      params?.entityType === 'user-roles' ? [{ ...profile, entityType: 'user-roles', name: 'Support role', id:'role' }] : [])
    render(<UserDirectory profiles={[profile]} onProfile={onProfile} badge={r => r.status} />)
    await user.click(await screen.findByRole('button', {name: /Alex Smith.*1 role/}))
    await user.click(screen.getByRole('button', {name:/Support role/}))
    expect(screen.getByRole('dialog')).toHaveTextContent('Support role')
    expect(onProfile).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', {name:/Profile change/}))
    expect(onProfile).toHaveBeenCalledWith(profile)
  })

  it('keeps profiles visible when links fail, retries and resets a search with no matches', async () => {
    const user = userEvent.setup()
    vi.mocked(configurationCanvasApi.getAll).mockRejectedValueOnce(new Error('unavailable')).mockResolvedValue([])
    render(<UserDirectory profiles={[profile]} onProfile={vi.fn()} badge={r => r.status} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Access changes unavailable')
    expect(screen.getByText('Alex Smith')).toBeVisible()
    await user.click(screen.getByText('Retry'))
    await screen.findByText('0 roles')
    await user.type(screen.getByRole('searchbox'), 'nobody')
    await user.click(screen.getByText('Clear filters'))
    expect(screen.getByText('Alex Smith')).toBeVisible()
  })
})
