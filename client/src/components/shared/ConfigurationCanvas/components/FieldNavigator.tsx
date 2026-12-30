import { useMemo, useState } from 'react'
import { ArrowDown, ArrowRight, Search, X } from 'lucide-react'
import type { ConfigSection } from '../types'
import { fieldValueMap, isFieldVisible } from '../utils/visibility'
import { isRequiredValueMissing } from '../utils/validationUtils'

export interface FieldTarget {
  sectionId: string
  fieldId: string
}

interface Props {
  sections: ConfigSection[]
  onJump: (target: FieldTarget) => void
}

/** Only index visible labels and metadata. Never index or display the entered values. */
export function FieldNavigator({ sections, onJump }: Props) {
  const [query, setQuery] = useState('')
  const fields = useMemo(() => sections.flatMap((section, index) => {
    const values = fieldValueMap(section.fields)
    return [...section.fields].sort((a, b) => a.order - b.order)
      .filter(field => isFieldVisible(field, values))
      .map(field => ({
        fieldId: field.id,
        sectionId: section.id,
        label: field.label || field.key,
        context: [sections.length > 1 ? 'Item ' + (index + 1) : '', field.group].filter(Boolean).join(' · '),
        text: [field.label, field.key, field.group, field.helpText].join(' ').toLowerCase(),
        required: field.required || field.validation?.required,
        missing: isRequiredValueMissing(field),
      }))
  }), [sections])
  if (!fields.length) return null
  const required = fields.filter(field => field.required)
  const missing = required.filter(field => field.missing)
  const filled = required.length - missing.length
  const terms = query.toLowerCase().trim().split(/\s+/)
  const matches = query.trim() ? fields.filter(field => terms.every(term => field.text.includes(term))) : []
  function jump(target: FieldTarget) {
    setQuery('')
    onJump({ sectionId: target.sectionId, fieldId: target.fieldId })
  }

  return (
    <div className="mb-3 rounded-xl border border-border bg-surface-raised px-3 py-3 text-sm text-content-primary sm:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search size={16} className="absolute left-3 top-3 text-content-secondary" aria-hidden />
          <input type="text" role="searchbox" value={query} aria-label="Find a field" placeholder="Find a field or group"
            className="h-10 w-full rounded-lg border border-border bg-surface pl-9 pr-10 focus-visible:ring-2 focus-visible:ring-primary"
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Escape' && query) {
                event.stopPropagation()
                setQuery('')
              }
              if (event.key === 'Enter') {
                event.preventDefault()
                if (matches.length) jump(matches[0])
              }
            }} />
          {query && <button type="button" aria-label="Clear field search" className="absolute right-0 top-0 grid h-10 w-10 place-items-center"
            onClick={event => { event.currentTarget.parentElement?.querySelector('input')?.focus(); setQuery('') }}>
            <X size={16} aria-hidden />
          </button>}
        </div>
        <div className="min-w-0 space-y-1.5 text-xs font-medium text-content-secondary">
          <span>{required.length ? `${filled} of ${required.length} required fields filled` : `${fields.length} optional ${fields.length === 1 ? 'field' : 'fields'}`}</span>
          {required.length > 0 && (
            <div className="h-1.5 overflow-hidden rounded-full bg-border" aria-hidden>
              <div className={`h-full rounded-full ${missing.length ? 'bg-primary' : 'bg-success'}`}
                style={{ width: `${100 * filled / required.length}%` }} />
            </div>
          )}
        </div>
        {missing.length > 0 && <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-2 text-xs font-medium hover:bg-surface-hover"
          onClick={() => jump(missing[0])}>
          First missing field <ArrowDown size={15} aria-hidden />
        </button>}
      </div>
      {query.trim() && (
        <div className="mt-3 border-t border-border pt-2">
          <div role="status" className="mb-1 text-xs text-content-secondary">
            {matches.length ? `${matches.length} matching ${matches.length === 1 ? 'field' : 'fields'}` : 'No visible fields match. Try another name or group.'}
          </div>
          <div className="max-h-52 overflow-y-auto">
            {matches.map(field => (
              <button key={field.sectionId + '/' + field.fieldId} type="button" onClick={() => jump(field)}
                className="flex min-h-11 w-full flex-wrap items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-surface-hover focus-visible:bg-surface-hover [overflow-wrap:anywhere]">
                <span className="font-medium">{field.label}</span>
                <span className="text-xs text-content-secondary">{field.context}</span>
                <span className="ml-auto text-xs text-content-secondary">{field.missing ? 'Required · empty' : field.required ? 'Required' : 'Optional'}</span>
                <ArrowRight size={15} aria-hidden />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
