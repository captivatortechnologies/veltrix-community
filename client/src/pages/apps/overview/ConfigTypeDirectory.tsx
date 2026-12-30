import React, { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { PinPage } from '../PinPage'
import { shortcutId, useAppShortcuts } from '../useAppShortcuts'
import { SearchBox } from '@/components/shared/SearchBox'
import { groupConfigTypes, type ConfigTypeEntry } from './readiness'

/** Above this many types the flat list stops being scannable, so a filter appears. */
const SEARCH_THRESHOLD = 2

interface ConfigTypeDirectoryProps {
  appId: string
  countsAvailable?: boolean
  types: ConfigTypeEntry[]
}

/** The app's configuration types as links into their lists, grouped as the manifest groups them. */
export const ConfigTypeDirectory: React.FC<ConfigTypeDirectoryProps> = ({ appId, types, countsAvailable = true }) => {
  const { available, pins, toggle } = useAppShortcuts()
  const [onlyPinned, setOnlyPinned] = useState(false)
  const [error, setError] = useState(false)
  const pinned = useMemo(() => new Set(types.filter(type =>
    pins.includes(shortcutId(appId, '/config/' + type.id))).map(type => type.id)), [pins, types, appId])
  const [query, setQuery] = useState('')
  const [inUse, setInUse] = useState(false)
  const [category, setCategory] = useState('')
  const categories = Array.from(new Set(types.map(type => type.group).filter((group): group is string => !!group)))
  const groups = useMemo(() => groupConfigTypes(types.filter(type =>
    (!onlyPinned || pinned.has(type.id)) && (!countsAvailable || !inUse || type.count > 0) && (!category || type.group === category),
  ), query), [types, query, inUse, category, onlyPinned, pinned, countsAvailable])
  const shown = groups.reduce((sum, group) => sum + group.types.length, 0)
  if (types.length === 0) return null

  return (
    <section aria-labelledby="app-config-types-heading" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="app-config-types-heading" className="text-base font-semibold text-content-primary">
          What you can manage
        </h2>
        <div className="flex max-w-full flex-wrap items-center gap-3">
          {available && (pinned.size > 0 || onlyPinned) && (
            <button type="button" aria-pressed={onlyPinned} onClick={() => setOnlyPinned(value => !value)}
              className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-surface-hover aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
              Pinned ({pinned.size})
            </button>
          )}
          {categories.length > 1 && (
            <select aria-label="Configuration group" value={category} onChange={event => setCategory(event.target.value)}
              className="min-h-10 max-w-full rounded-lg border border-border bg-surface-raised px-3 text-sm text-content-primary sm:max-w-56">
              <option value="">All groups</option>
              {categories.map(group => <option key={group} value={group}>{group}</option>)}
            </select>
          )}
          {countsAvailable && <button type="button" aria-pressed={inUse} onClick={() => setInUse(value => !value)}
            className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-surface-hover aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
            In use ({types.filter(type => type.count > 0).length})
          </button>}
        {types.length > SEARCH_THRESHOLD && (
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Filter configuration types…"
            aria-label="Filter configuration types"
            size="sm"
            className="w-full sm:w-72"
          />
        )}
        </div>
      </div>

      {error && <p role="alert" className="text-sm text-danger">Could not save the pin. Check browser storage and try again.</p>}
      {(onlyPinned || inUse || category || query) && (
        <p role="status" className="flex flex-wrap items-center gap-3 text-sm text-content-secondary">
          {shown ? `Showing ${shown} of ${types.length} configuration types` : 'No matching configuration types.'}
          <button className="min-h-10 underline" type="button" onClick={() => {
            setOnlyPinned(false)
            setInUse(false)
            setCategory('')
            setQuery('')
          }}>Clear filters</button>
        </p>
      )}

      {groups.map(({ group, types: grouped }) => (
        <div key={group ?? 'ungrouped'} className="space-y-2">
          {group && (
            <h3 className="text-xs font-semibold uppercase tracking-wider text-content-tertiary">{group}</h3>
          )}
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {grouped.map((type) => (
              <li key={type.id} className="relative min-w-0">
                <Link
                  to={`/apps/${appId}/config/${type.id}`}
                  className={`${available ? 'pr-14' : 'pr-4'} flex h-full flex-col gap-1 rounded-lg border border-border bg-surface-raised py-4 pl-4 hover:border-primary/50 hover:bg-surface-hover focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary`}
                >
                  <span className="flex flex-wrap items-start justify-between gap-2">
                    <span className="font-medium text-content-primary">{type.name}</span>
                    <span className="flex-shrink-0 text-xs text-content-tertiary">
                      {!countsAvailable ? 'Count unavailable' : type.count === 0 ? 'None yet' : `${type.count} configuration${type.count === 1 ? '' : 's'}`}
                    </span>
                  </span>
                  {type.description && (
                    <span className="line-clamp-2 text-sm text-content-secondary">{type.description}</span>
                  )}
                </Link>
                {available && <div className="absolute right-2 top-2">
                  <PinPage label={type.name} pinned={pinned.has(type.id)}
                    onToggle={() => toggle(shortcutId(appId, '/config/' + type.id), setError)} />
                </div>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
