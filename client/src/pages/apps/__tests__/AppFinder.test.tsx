import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { AppFinder } from '../AppFinder'

it('searches visible pages by section and group, supports keyboard navigation and resets on reopen', () => {
  render(
    <MemoryRouter>
      <AppFinder appId="edge" name="Edge" active="/setup" items={[
        { path: '/setup', label: 'Setup' },
        { path: '/config/dns', label: 'Records', group: 'config', subgroup: 'Zone' },
        { path: '/connections', label: 'Connections', group: 'settings' },
      ]} />
    </MemoryRouter>,
  )
  const open = screen.getByRole('button', { name: 'Find a page in Edge' })
  fireEvent.click(open)
  expect(screen.getByRole('link', { name: /Setup/ })).toHaveAttribute('aria-current', 'page')
  const input = screen.getByRole('searchbox')
  fireEvent.change(input, { target: { value: 'zone rec' } })
  const link = screen.getByRole('link')
  expect(link).toHaveAttribute('href', '/apps/edge/config/dns')
  fireEvent.keyDown(input, { key: 'ArrowDown' })
  expect(link).toHaveFocus()
  fireEvent.keyDown(link, { key: 'ArrowUp' })
  expect(input).toHaveFocus()
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(screen.queryByRole('dialog')).toBeNull()
  fireEvent.click(open)
  expect(screen.getAllByRole('link')).toHaveLength(3)
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  expect(screen.getByRole('link')).toHaveTextContent('Connections')
})
