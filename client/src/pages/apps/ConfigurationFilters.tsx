import { FilterBar, SortSelect } from '@/components/shared'
import { matchesConfiguration } from './configurationSearch'

type Option = { value: string; label: string }
type Row = Parameters<typeof matchesConfiguration>[0] & { status: string }
interface Props {
  rows: Row[]
  name: string
  environments: { id: string; name: string }[]
  search: string
  onSearch: (value: string) => void
  status: string | null
  statuses: Option[]
  onStatus: (value: string | null) => void
  environment: string | null
  onEnvironment: (value: string | null) => void
  sortOptions: Option[]
  sortField: string
  direction: 'asc' | 'desc'
  onSort: (value: string, direction: 'asc' | 'desc') => void
  onReset: () => void
  resultCount: number
}

function marker(status: string) {
  if (/FAILED|REJECTED/.test(status)) return 'bg-danger'
  if (/PENDING|PROGRESS/.test(status)) return 'bg-warning'
  if (/DEPLOYED|APPROVED|VALIDATED/.test(status)) return 'bg-success'
  return 'bg-content-tertiary'
}

export function ConfigurationFilters(props: Props) {
  const { search, status, environment, statuses, rows, onStatus, resultCount } = props
  const counts = new Map<string, number>()
  const query = search.trim().toLowerCase()
  let total = 0
  for (const row of rows) {
    if (environment && !row.tags?.some(tag => tag.tagId === environment)) continue
    if (!matchesConfiguration(row, query)) continue
    total++
    counts.set(row.status, (counts.get(row.status) ?? 0) + 1)
  }
  const options = [{ label: 'All', value: '' }, ...statuses]
  if (status && !counts.has(status) && !statuses.some(option => option.value === status)) {
    options.push({ label: status.replace(/_/g, ' '), value: status })
  }
  return (
    <section aria-label="Filter configurations" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <FilterBar search={{ value: search, onChange: props.onSearch, placeholder: `Search ${props.name}…` }}
          filters={[{
            key: 'environment', label: 'Environment', value: environment, onChange: props.onEnvironment,
            options: props.environments.map(tag => ({ label: tag.name, value: tag.id })), alwaysVisible: true,
          }]} onClearAll={props.onReset} />
        <SortSelect options={props.sortOptions} value={props.sortField} direction={props.direction} onChange={props.onSort} />
      </div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Configuration status">
        {options.map(option => {
          const selected = (status ?? '') === option.value
          return (
            <button type="button" key={option.value} aria-pressed={selected}
              onClick={() => onStatus(selected ? null : option.value || null)}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium text-content-secondary hover:bg-surface-hover aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
              {option.value && <span aria-hidden className={`h-2 w-2 rounded-full ${marker(option.value)}`} />}
              {option.label}
              <span className="text-xs tabular-nums">{option.value ? counts.get(option.value) ?? 0 : total}</span>
            </button>
          )
        })}
      </div>
      {(query || environment || status || resultCount !== rows.length) && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-content-secondary">
          <span role="status">{resultCount} of {rows.length} configurations</span>
          <button type="button" className="min-h-10 font-medium text-content-primary underline underline-offset-4"
            onClick={props.onReset}>Reset filters</button>
        </div>
      )}
    </section>
  )
}

export function EnvironmentLabels({ config }: { config: Row }) {
  const names = config.tags?.map(tag => tag.tag?.name).filter(Boolean) ?? []
  return (
    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-content-secondary [overflow-wrap:anywhere]">
      <span className="sr-only">Environment</span>
      {names.length ? names.map((name, index) => (
        <span key={index} className="rounded-md bg-surface px-2 py-1">{name}</span>
      )) : 'No environment assigned'}
    </div>
  )
}
