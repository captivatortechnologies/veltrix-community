import { fireEvent, render, screen, waitFor, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, afterEach } from 'vitest'
import { RemoteMultiSelectField } from './RemoteMultiSelectField'
import { RemoteSelectField } from './RemoteSelectField'
import type { ConfigField } from '../../types'

const { load, scope, relationships } = vi.hoisted(() => ({
  load: vi.fn(),
  relationships: vi.fn().mockResolvedValue({ nodes: [] }),
  scope: { appId: 'okta-identity', entityType: 'groups', environmentId: 'qa' },
}))
vi.mock('../../context', () => ({ useConfigCanvasContext: () => scope }))
vi.mock('@/pages/apps/appConfigResources', () => ({ fetchConfigOptions: load, fetchRelationships: relationships }))
const field = { label: 'Members', optionsSource: 'users' } as ConfigField
const rows = [
  { label: 'QA Finance', value: 'u1' },
  { label: 'QA Engineering', value: 'u2' },
]
afterEach(() => {
  cleanup()
  load.mockReset()
  scope.environmentId = 'qa'
})

describe('Live references', () => {
  it('offers a saved prerequisite while live lookup is unavailable', async () => {
    load.mockRejectedValue(new Error('Offline'))
    const id = '11111111-1111-4111-8111-111111111111'
    relationships.mockResolvedValueOnce({nodes:[{id, name:'QA draft',type:'users',status:'DRAFT'}]})
    const change = vi.fn()
    render(<RemoteMultiSelectField field={field} value={[]} onChange={change} />)
    fireEvent.change(screen.getByRole('combobox'), {target:{value:'@'}})
    fireEvent.click(await screen.findByRole('option', {name:/QA draft/}))
    expect(change).toHaveBeenCalledWith(['canvas:'+id])
  })
  it.each(['@', '/'])('lists existing objects with %s and stores selected IDs', async (prefix) => {
    load.mockResolvedValue(rows)
    const change = vi.fn()
    render(<RemoteMultiSelectField field={field} value={[]} onChange={change} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: prefix } })
    await screen.findByRole('option', { name: 'QA Finance' })
    expect(load).toHaveBeenCalledWith(
      expect.objectContaining({ environmentId: 'qa', source: 'users', query: undefined }),
    )
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(change).toHaveBeenCalledWith(['u2'])
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
  })
  it('filters cached names with a partial query and preserves other selections', async () => {
    load.mockImplementation(({ query }) => Promise.resolve(query ? [] : rows))
    const change = vi.fn()
    render(<RemoteMultiSelectField field={field} value={['u2']} onChange={change} />)
    await screen.findByText('QA Engineering')
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '@Finance' } })
    fireEvent.click(await screen.findByRole('option', { name: 'QA Finance' }))
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ query: 'Finance' }))
    expect(change).toHaveBeenCalledWith(['u2', 'u1'])
  })
  it('ignores late results, keeps email searches intact and saves one ID', async () => {
    let finish: (rows: unknown[]) => void = () => {}
    load
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            finish = r
          }),
      )
      .mockResolvedValue([rows[1]])
    const change = vi.fn()
    render(<RemoteSelectField field={field} value="" onChange={change} />)
    const input = screen.getByRole('combobox')
    fireEvent.change(input, { target: { value: '/' } })
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1))
    fireEvent.change(input, { target: { value: 'qa@example.test' } })
    await screen.findByRole('option', { name: 'QA Engineering' })
    finish([rows[0]])
    await Promise.resolve()
    expect(screen.queryByText('QA Finance')).toBeNull()
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ query: 'qa@example.test' }))
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(change).toHaveBeenCalledWith('u2')
    expect(screen.queryByRole('listbox')).toBeNull()
  })
  it('clears old labels when the environment changes', async () => {
    load.mockResolvedValueOnce(rows).mockResolvedValueOnce([])
    const node = <RemoteSelectField field={field} value="u1" onChange={vi.fn()} />
    const { rerender } = render(node)
    await screen.findByText('QA Finance')
    scope.environmentId = 'another'
    rerender(<RemoteSelectField field={field} value="u1" onChange={vi.fn()} />)
    expect(screen.queryByText('QA Finance')).toBeNull()
    expect(screen.getByText('u1')).toBeTruthy()
  })
})
