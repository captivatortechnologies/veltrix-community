import React from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { LiveAccess } from '../LiveAccess'
import { readAuth0Access } from '../appConfigResources'

vi.mock('../appConfigResources', () => ({ readAuth0Access: vi.fn() }))
const read = vi.mocked(readAuth0Access)
const target = { userId: 'auth0|test', connectionId: 'test', refresh: 'one' }
afterEach(() => { cleanup(); vi.resetAllMocks() })

it('renders scoped organization roles, sources and groups, then removes revoked access on sync', async () => {
  const records: Record<string, unknown[]> = {
    roles: [{ id: 'role', name: 'Reader', sources: ['direct'] }],
    permissions: [{ id: 'perm', name: 'read:qa', sources: ['role', 'group'] }],
    groups: [{ id: 'grp', name: 'Engineering' }],
    organizations: [{ id: 'org_1', name: 'Test Inc' }],
    memberRoles: [{ id: 'role2', name: 'Observer' }],
  }
  read.mockImplementation(async kind => ({ rows: records[kind] }))
  const view = render(<LiveAccess {...target} />)
  expect(await screen.findByText(/Observer/)).toBeTruthy()
  expect(read).toHaveBeenCalledWith('memberRoles', expect.anything(), {connectionId: 'test', userId: 'auth0|test', orgId: 'org_1'})
  expect(screen.getByText('Engineering')).toBeTruthy()
  expect(screen.getByText('group')).toBeTruthy()
  expect(screen.getByText('direct')).toBeTruthy()
  records.roles = []
  records.organizations = []
  view.rerender(<LiveAccess {...target} refresh="two" />)
  expect(await screen.findByText('No tenant roles')).toBeTruthy()
  expect(screen.queryByText(/Observer/)).toBeNull()
  expect(screen.queryByText('Reader')).toBeNull()
})

it('isolates access errors and retries the failed section', async () => {
  let failed = true
  read.mockImplementation(async kind => {
    if (kind === 'groups' && failed) throw Error('Check read:groups')
    return { rows: [], fallback: kind === 'permissions' }
  })
  render(<LiveAccess {...target} />)
  expect(await screen.findByText('Check read:groups')).toBeTruthy()
  expect(screen.getByText('Group-derived access unavailable')).toBeTruthy()
  expect(screen.queryByText('No group memberships')).toBeNull()
  failed = false
  fireEvent.click(within(screen.getByRole('region', { name: 'Enterprise groups' })).getByRole('button'))
  expect(await screen.findByText('No group memberships')).toBeTruthy()
  expect(read).toHaveBeenCalledTimes(5)
})

it('requests group-derived permissions only for the selected API', async () => {
  read.mockImplementation(async (_, __, query) => ({ rows: query.apiIdentifier
    ? [{ id: 'perm', name: 'read:group', sources: ['group'] }] : [] }))
  render(<LiveAccess {...target} />)
  fireEvent.click(await screen.findByText('Check effective permissions by API'))
  fireEvent.change(screen.getByLabelText('API identifier'), { target: { value: 'https://app.example.invalid' } })
  fireEvent.click(screen.getByText('Check'))
  expect(await screen.findByText('read:group')).toBeTruthy()
  expect(read).toHaveBeenLastCalledWith('permissions', expect.anything(),
    { connectionId: 'test', userId: 'auth0|test', apiIdentifier: 'https://app.example.invalid' })
})

it('limits the live groups page to the relevant access query', async () => {
  read.mockResolvedValue({ rows: [] })
  render(<LiveAccess {...target} focus="groups" />)
  expect(await screen.findByText('No group memberships')).toBeTruthy()
  expect(read.mock.calls.map(call => call[0])).toEqual(['groups'])
})
