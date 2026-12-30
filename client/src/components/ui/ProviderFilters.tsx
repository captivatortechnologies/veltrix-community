import { useState } from 'react'
import { DirectorySearch } from './DirectorySearch'

export function useProviderFilters() {
  const [query, setQuery] = useState('')
  const [configured, setConfigured] = useState(false)
  const term = query.trim().toLowerCase()
  const matches = (description: string, entries: { name: string }[] = []) =>
    (!configured || entries.length > 0) &&
    [description, ...entries.map(item => item.name)].join(' ').toLowerCase().includes(term)

  const controls = (count: number) => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <DirectorySearch label="Search providers" placeholder="Find a provider or connection" value={query}
            onChange={setQuery} result={count + (count === 1 ? ' provider' : ' providers')} />
        </div>
        <button type="button" aria-pressed={configured} onClick={() => setConfigured(value => !value)}
          className="min-h-10 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium hover:bg-surface-hover aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
          Configured only
        </button>
      </div>
      {!count && <p className="rounded-xl border border-border bg-surface-raised px-4 py-3 text-sm">
        No providers match these filters. <button type="button" className="min-h-10 font-medium underline"
          onClick={() => { setQuery(''); setConfigured(false) }}>Clear filters</button>
      </p>}
    </div>
  )
  return { matches, controls }
}
