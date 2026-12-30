import { prepareTemplateImport } from '../utils/prepareTemplateImport'
import { describe, it, expect, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfigurationCanvas } from '../components/ConfigurationCanvas'
import { validateField } from '../utils/validationUtils'
import { makeCanvasItem, applyTemplateFieldMeta } from '@/pages/apps/canvasTemplate'
import type { CanvasTemplate } from '@/pages/apps/canvasTemplate'

const template: CanvasTemplate = { item: { groups: [{ name: 'Settings', fields: [
  { key: 'enabled', label: 'Enabled', fieldType: 'checkbox', defaultValue: true },
  { key: 'name', label: 'Name', fieldType: 'text', required: true, visibleWhen: { field: 'enabled', equals: true } },
  { key: 'limit', label: 'Limit', fieldType: 'number', validation: { min: 5 }, defaultValue: 2 },
  { key: 'tags', label: 'Tags', fieldType: 'tags' },
  { key: 'metadata', label: 'Metadata', fieldType: 'keyvalue' },
] }] } }

describe('Canvas checks', () => {
  it('preserves legacy key/value data, zero and false and normalizes list fields on edit', () => {
    const item = makeCanvasItem(template, { seed: { enabled: false, limit: 0, metadata: { env: 'qa' } } })
    expect(item.fields[3].value).toEqual([])
    expect(item.fields[4].value).toEqual([{ key: 'env', value: 'qa' }])
    item.fields[3].value = ''
    item.fields[4].value = { team: 'ops' }
    const [edited] = applyTemplateFieldMeta([item], template)
    expect(edited.fields.map(field => field.value)).toEqual([false, '', 0, [], [{ key: 'team', value: 'ops' }]])
  })

  it('rejects stale options, blank required inputs and out-of-range numeric strings', () => {
    const [toggle, name, count] = makeCanvasItem(template).fields
    expect(validateField({ ...toggle, required: true, value: false })).toBeNull()
    expect(validateField({ ...name, value: '   ' })).toMatch(/required/)
    expect(validateField({ ...count, value: '2' })).toMatch(/at least 5/)
    expect(validateField({ ...count, value: Infinity })).toMatch(/finite/)
    expect(validateField({ ...name, type: 'select', options: [{ label: 'OK', value: 'ok' }], value: 'gone' })).toMatch(/unavailable/)
  })

  it('keeps feedback current and skips hidden requirements without saving or marking navigation dirty', async () => {
    const user = userEvent.setup()
    const save = vi.fn()
    const dirty = vi.fn()
    render(<ConfigurationCanvas initialSections={[makeCanvasItem(template)]} palette={{ categories: [] }}
      toolType="example" entityType="example" onSave={save} onDirtyChange={dirty} showPalette={false} />)
    expect(screen.queryByRole('button', { name: 'Delete Name' })).toBeNull()
    await user.click(screen.getByRole('button', { name: /Collapse Item/ }))
    expect(dirty).not.toHaveBeenCalledWith(true)
    await user.click(screen.getByRole('button', { name: 'Check fields' }))
    expect(screen.getByText(/3 of 5 visible fields passed/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Name is required/ }))
    await waitFor(() => expect(document.activeElement?.tagName).toBe('INPUT'))
    await user.click(screen.getByRole('checkbox'))
    expect(screen.getByText(/3 of 4 visible fields passed/)).toBeInTheDocument()
    const count = screen.getByRole('spinbutton')
    await user.clear(count)
    await user.type(count, '4')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(save).not.toHaveBeenCalled()
    await user.type(count, '0')
    expect(screen.getByText('Field checks passed')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('restores template rules on upload, rejects mismatches and only preserves local item IDs', () => {
    const createItem = (seed?: Record<string, unknown>) => makeCanvasItem(template, { seed })
    const rules = { createItem, minItems: 1, maxItems: 2, repeatable: true }
    const item = createItem()
    const partial = { ...item, fields: [{ ...item.fields[2], validation: undefined }] }
    const [first, copy] = prepareTemplateImport([partial, partial], [item], rules)
    expect(first.id).toBe(item.id)
    expect(copy.id).not.toBe(item.id)
    expect(first.fields[1].required).toBe(true)
    expect(first.fields[2].validation?.min).toBe(5)
    expect(() => prepareTemplateImport([item, item], [], { ...rules, repeatable: false })).toThrow(/limits/)
    expect(() => prepareTemplateImport([{ ...item, fields: [...item.fields, item.fields[0]] }], [], rules)).toThrow(/duplicate/)
    expect(() => prepareTemplateImport([createItem({ tags: 'bad' })], [], rules)).toThrow(/incompatible/)
  })
})
