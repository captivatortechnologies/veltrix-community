import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LiveDirectory } from '../LiveDirectory'
import { readAuth0Directory } from '../appConfigResources'

vi.mock('../appConfigResources', () => ({ readAuth0Directory: vi.fn(), readAuth0Access: async () => ({ rows: [] }) }))
const read = vi.mocked(readAuth0Directory)
const source = { id: 'c1', name: 'Test tenant' }
const person = { id: 'auth0|test', name: 'Demo User', email: 'qa@example.invalid', blocked: true, verified: false }
const page = { users: [person], total: 1, pageSize: 25, syncedAt: new Date().toISOString() }
afterEach(() => { cleanup(); vi.resetAllMocks() })

it('refreshes changed live records and clears stale data after an access error', async () => {
  read.mockResolvedValueOnce({ connections: [source] }).mockResolvedValueOnce(page)
    .mockRejectedValueOnce(new Error('Grant read:users')).mockResolvedValueOnce({ ...page, users: [], total: 0 })
  render(<LiveDirectory revision={0} />)
  fireEvent.click(await screen.findByText('Demo User'))
  expect(screen.getByText('auth0|test')).toBeTruthy()
  expect(screen.getByText('Blocked')).toBeTruthy()
  fireEvent.click(screen.getByText('Sync now'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Grant read:users')
  expect(screen.queryByText('Demo User')).toBeNull()
  fireEvent.click(screen.getByText('Sync now'))
  expect(await screen.findByText(/No users in this Auth0 tenant/)).toBeTruthy()
})

it('requires a selection for multiple tenants and clears search and profiles when switching', async () => {
  read.mockResolvedValueOnce({ connections: [source, { id: 'c2', name: 'Second' }] })
    .mockResolvedValueOnce(page).mockResolvedValueOnce(page).mockResolvedValueOnce({ ...page, users: [], total: 0 })
  render(<LiveDirectory revision={0} />)
  const pick = await screen.findByLabelText('Auth0 connection')
  expect(read).toHaveBeenCalledTimes(1)
  fireEvent.change(pick, { target: { value: 'c1' } })
  await screen.findByText('Demo User')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Demo User' } })
  fireEvent.click(screen.getByRole('button', {name: 'Search'}))
  await waitFor(() => expect(read).toHaveBeenLastCalledWith(expect.anything(), { connectionId: 'c1', page: 0, search: 'Demo User' }))
  fireEvent.change(screen.getByLabelText('Auth0 connection'), { target: { value: 'c2' } })
  expect(screen.queryByText('Demo User')).toBeNull()
  expect(screen.getByRole('searchbox')).toHaveValue('')
  expect(await screen.findByText(/No users in this Auth0 tenant/)).toBeTruthy()
  expect(read).toHaveBeenLastCalledWith(expect.anything(), { connectionId: 'c2', page: 0, search: '' })
})
