import { useState } from 'react'
import { LockKeyhole, Search } from 'lucide-react'
import type { ConfigurationCanvas, ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (Array.isArray(value) && value.every(item => typeof item !== 'object')) return value.join(', ') || '—'
  return typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)
}

export function ConfigurationFields({ config, detail }: { config: ConfigurationCanvasListItem; detail: ConfigurationCanvas }) {
  const [search, setSearch] = useState('')
  const [required, setRequired] = useState(false)
  const sections = detail.sections ?? []
  const total = sections.reduce((sum, section) => sum + (section.fields?.length ?? 0), 0)
  const terms = search.trim().toLowerCase().split(/\s+/)
  const visible = sections.map(section => ({
    ...section,
    fields: (section.fields ?? []).filter(field => {
      if (required && !field.required) return false
      const metadata = [section.name, field.label, field.key, field.group].join(' ').toLowerCase()
      return terms.every(term => metadata.includes(term))
    }),
  })).filter(section => section.fields.length)
  const count = visible.reduce((sum, section) => sum + section.fields.length, 0)
  const environments = (detail.tags ?? config.tags ?? []).map(t => t.tag?.name).filter(Boolean)
  const owner = detail.updatedBy?.name || detail.createdBy?.name || config.createdBy?.name
  return (
    <div className="space-y-4 text-sm text-content-primary [overflow-wrap:anywhere]">
      <dl className="grid gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-3">
        <div><dt className="text-xs text-content-secondary">Environments</dt><dd className="mt-1 font-medium">{environments.join(', ') || 'Unassigned'}</dd></div>
        <div><dt className="text-xs text-content-secondary">{detail.updatedBy?.name ? 'Updated by' : 'Created by'}</dt><dd className="mt-1 font-medium">{owner || 'Unavailable'}</dd></div>
        <div><dt className="text-xs text-content-secondary">Contents</dt><dd className="mt-1 font-medium">{sections.length} {sections.length === 1 ? 'section' : 'sections'} · {total} {total === 1 ? 'field' : 'fields'}</dd></div>
      </dl>
      {total > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative min-w-0 flex-1 basis-48">
            <Search size={16} className="absolute left-3 top-3 text-content-secondary" aria-hidden />
            <input type="search" value={search} onChange={event => setSearch(event.target.value)}
              aria-label="Search configuration fields" placeholder="Find a field or section"
              className="h-10 w-full rounded-lg border border-border bg-surface-raised pl-9 pr-2" />
          </label>
          <button type="button" aria-pressed={required} onClick={() => setRequired(value => !value)}
            className="min-h-10 rounded-lg border border-border px-3 font-medium aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
            Required only
          </button>
          {(required || search) && <span role="status" className="text-xs text-content-secondary">{count} of {total} fields</span>}
        </div>
      )}
      {!total ? <p>This configuration has no fields.</p> : !count ? (
        <p>No matching fields. <button className="min-h-10 underline" type="button" onClick={() => { setRequired(false); setSearch('') }}>Clear filters</button></p>
      ) : visible.map((section, index) => (
        <details open key={section.id ?? index} className="overflow-hidden rounded-xl border border-border">
          <summary className="cursor-pointer bg-surface px-4 py-3 font-semibold">{section.name}
            <span className="ml-2 text-xs font-normal text-content-secondary">{section.fields.length} {section.fields.length === 1 ? 'field' : 'fields'}</span>
          </summary>
          <dl className="divide-y divide-border">
            {section.fields.map(field => (
              <div key={field.id ?? field.key} className="grid gap-1 px-4 py-3 sm:grid-cols-3 sm:gap-4">
                <dt className="text-content-secondary">{field.label || field.key}</dt>
                <dd className="min-w-0 whitespace-pre-wrap sm:col-span-2">
                  {field.fieldType === 'password'
                    ? <span className="inline-flex items-center gap-1.5 text-content-secondary"><LockKeyhole size={14} aria-hidden />Hidden</span>
                    : formatValue(field.value)}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      ))}
    </div>
  )
}
