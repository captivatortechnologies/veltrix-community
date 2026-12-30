import { useId, useMemo, useState } from 'react'
import { ArrowRight, ChevronDown, CircleCheck, CircleAlert, ListChecks } from 'lucide-react'
import type { ConfigSection, ValidationError } from '../types'
import type { FieldTarget } from './FieldNavigator'
import { fieldValueMap, isFieldVisible } from '../utils/visibility'
import { isRequiredValueMissing } from '../utils/validationUtils'

interface Props {
  sections: ConfigSection[]
  errors: ValidationError[]
  onJump: (target: FieldTarget) => void
}

export function FieldChecks({ sections, errors, onJump }: Props) {
  const [expanded, setExpanded] = useState(true)
  const listId = useId()
  const { total, issues } = useMemo(() => {
    const lookup = new Map<string, { index: number, fields: Map<string, ConfigSection['fields'][number]> }>()
    let total = 0
    sections.forEach((section, index) => {
      const values = fieldValueMap(section.fields)
      const visible = section.fields.filter(field => isFieldVisible(field, values))
      total += visible.length
      lookup.set(section.id, { index, fields: new Map(visible.map(field => [field.id, field])) })
    })
    const issues = errors.map(error => {
      const section = lookup.get(error.sectionId)
      const field = section?.fields.get(error.fieldId)
      const context = [
        sections.length > 1 && section ? 'Item ' + (section.index + 1) : '',
        field?.group,
      ].filter(Boolean).join(' · ')
      return { ...error, context, missing: field && isRequiredValueMissing(field) }
    })
    return { total, issues }
  }, [sections, errors])
  const missing = issues.filter(issue => issue.missing).length
  const passed = total - issues.length

  return (
    <section aria-label="Field checks" className="border-b border-border bg-surface-raised px-3 py-4 text-sm text-content-primary sm:px-5">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
          <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${issues.length ? 'bg-warning-subtle text-warning-subtle-foreground' : 'bg-success-subtle text-success-subtle-foreground'}`}>
            {issues.length ? <ListChecks size={21} aria-hidden /> : <CircleCheck size={21} aria-hidden />}
          </span>
          <div>
            <h3 className="font-semibold">{issues.length ? 'Fix these fields before saving' : 'Field checks passed'}</h3>
            <p className="mt-0.5 text-xs leading-5 text-content-secondary" role="status">
              {passed} of {total} visible fields passed
              {missing > 0 && ' · ' + missing + ' missing'}
              {issues.length > missing && ' · ' + (issues.length - missing) + ' invalid'}
            </p>
          </div>
        </div>
        {issues.length > 0 && (
          <button type="button" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(!expanded)}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 font-medium hover:bg-surface-hover">
            {expanded ? 'Hide issues' : 'Show issues'} <ChevronDown aria-hidden size={16} className={expanded ? 'rotate-180' : ''} />
          </button>
        )}
      </div>
      {issues.length > 0 ? (
        <ul id={listId} hidden={!expanded} className="mt-3 max-h-56 divide-y divide-border overflow-y-auto rounded-xl border border-border">
          {issues.map(issue => (
            <li key={issue.sectionId + '/' + issue.fieldId}>
              <button type="button" onClick={() => onJump(issue)}
                className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary">
                <CircleAlert size={16} className="shrink-0 text-danger" aria-hidden />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {issue.context && <span className="block text-xs text-content-secondary">{issue.context}</span>}
                  <span className="font-medium">{issue.message}</span>
                </span>
                <span className="hidden text-xs text-content-secondary sm:block">{issue.missing ? 'Missing' : 'Invalid'}</span>
                <ArrowRight size={16} aria-hidden className="shrink-0 text-content-secondary" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-xs text-content-secondary sm:ml-[52px]">Save, then run pipeline validation to check app-specific rules.</p>
      )}
    </section>
  )
}
