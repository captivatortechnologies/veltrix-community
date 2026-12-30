import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { DataTable } from './DataTable'

vi.mock('../../../hooks/useMediaQuery', () => ({ useIsBelowMd: () => true }))

it('keeps custom values, row actions, sort direction and details on compact screens', () => {
  const open = vi.fn()
  const sort = vi.fn()
  const edit = vi.fn()
  const item = { id: '01', name: 'Gateway' }
  render(<DataTable columns={[{ key: 'name', header: 'Name', sortable: true, render: row => <strong>{row.name}</strong> }]}
    sort={{ field: 'name', order: 'asc' }} onSortChange={sort} onRowClick={open}
    rowKey={row => row.id} data={[item]} rowActions={row => <button onClick={() => edit(row)}>Edit</button>} />)
  expect(screen.getByText('Gateway').tagName).toBe('STRONG')
  fireEvent.click(screen.getByRole('button', { name: /Name/ }))
  expect(sort).toHaveBeenCalledWith({ field: 'name', order: 'desc' })
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
  expect(edit).toHaveBeenCalledWith(item)
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: /View details/ }))
  expect(open).toHaveBeenCalledWith(item)
})
