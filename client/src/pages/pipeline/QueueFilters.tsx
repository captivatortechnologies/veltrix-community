import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { pipelineApi } from '@/components/shared/Pipeline'
import { getUser } from '@/services/authService'
import { QUEUE_KEY, type QueueFilterValues } from './queueLinks'

interface Props {
  filters: QueueFilterValues
  approvals: boolean
  onChange: (filters: QueueFilterValues, replace?: boolean) => void
}

const fieldClass = 'h-10 min-w-0 rounded-lg border border-border bg-surface-raised text-sm text-content-primary focus-visible:outline-2 focus-visible:outline-primary'

export function QueueFilters({ filters, approvals, onChange }: Props) {
  const { search, environmentId, mine } = filters
  const [draft, setDraft] = useState(search)
  const environments = useQuery({
    queryKey: [...QUEUE_KEY, getUser()?.customerId, 'environments'],
    queryFn: () => pipelineApi.getEnvironments(),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const options = environments.data ?? []
  const unknown = environmentId && !options.some(e => e.id === environmentId)

  useEffect(() => { setDraft(search) }, [search])
  useEffect(() => {
    if (draft.trim() === search) return
    const timer = window.setTimeout(() => onChange({ ...filters, search: draft.trim() }, true), 300)
    return () => window.clearTimeout(timer)
  }, [draft, search, filters, onChange])

  return (
    <form role="search" aria-label="Filter queue" className="flex flex-wrap items-center gap-2 border-b border-border px-4 pb-3"
      onSubmit={event => {
        event.preventDefault()
        if (draft.trim() !== search) onChange({ ...filters, search: draft.trim() })
      }}>
      <div className="relative min-w-0 basis-full sm:flex-1 sm:basis-56">
        <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-3 text-content-secondary" />
        <input type="search" maxLength={120} value={draft} placeholder="Search configurations or apps"
          aria-label="Search configurations or apps" autoComplete="off"
          onChange={event => setDraft(event.target.value)}
          className={fieldClass + ' w-full pl-9 pr-2 placeholder:text-content-secondary'} />
      </div>
      <select aria-label="Environment" value={environmentId} disabled={environments.isPending}
        className={fieldClass + ' max-w-full flex-1 basis-36 px-2 sm:max-w-56 sm:basis-44'}
        onChange={event => onChange({ search: draft.trim(), mine, environmentId: event.target.value })}>
        <option value="">All environments</option>
        {unknown && <option value={environmentId}>{environments.isPending ? 'Loading…' : 'Unavailable environment'}</option>}
        {options.map(env => <option key={env.id} value={env.id}>{env.name}</option>)}
      </select>
      {approvals && (
        <label className="flex min-h-10 cursor-pointer items-center gap-2 px-1 text-sm font-medium text-content-primary">
          <input type="checkbox" checked={mine} className="h-4 w-4 accent-primary"
            onChange={event => onChange({ search: draft.trim(), environmentId, mine: event.target.checked })} />
          Assigned to me
        </label>
      )}
      {(draft || search || environmentId || mine) && (
        <button type="button" className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-content-secondary hover:bg-surface-hover"
          onClick={() => {
            setDraft('')
            onChange({ search: '', environmentId: '', mine: false })
          }}>
          <X size={15} aria-hidden="true" /> Clear filters
        </button>
      )}
      {environments.isError && (
        <p role="status" className="basis-full text-sm text-content-secondary">
          Environments unavailable.{' '}
          <button type="button" className="font-medium underline" onClick={() => void environments.refetch()}>Retry environments</button>
        </p>
      )}
    </form>
  )
}
