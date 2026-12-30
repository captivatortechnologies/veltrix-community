import { useState } from 'react'
import { PinPage } from './PinPage'
import { shortcutId, useAppShortcuts } from './useAppShortcuts'
import { ConfigDetailsModal } from './ConfigDetailsModal'
import type { ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas'
import { Link } from 'react-router-dom'
import { ArrowRight, CircleAlert, GitBranch, Layers, Settings, ShieldCheck, Clock3 } from 'lucide-react'
import { DirectorySearch } from '@/components/ui/DirectorySearch'
import type { AppDetail } from '../../../../shared/types/app'
import { useAppConfigurations } from './useAppConfigurations'

import { attentionStatuses as needsReview, pipelinePath } from './pipelineStatus'
const filters = [
  { label: 'All configurations', status: undefined, icon: Layers, matches: () => true, color: 'text-content-primary' },
  { label: 'Awaiting approval', status: 'PENDING_APPROVAL', icon: Clock3, matches: (s: string) => s === 'PENDING_APPROVAL', color: 'text-content-secondary' },
  { label: 'Needs attention', status: 'attention', icon: CircleAlert, matches: (s: string) => needsReview.has(s), color: 'text-danger' },
  { label: 'Deployed', status: 'DEPLOYED', icon: ShieldCheck, matches: (s: string) => s === 'DEPLOYED', color: 'text-success' },
]
const action = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium hover:bg-surface-hover'

export function AppDashboard({ app, canRead }: { app: AppDetail; canRead: boolean }) {
  const { rows, failed, retry } = useAppConfigurations(canRead ? app.appId : undefined)
  const [details, setDetails] = useState<ConfigurationCanvasListItem | null>(null)
  const { available, pins, toggle } = useAppShortcuts()
  const [pinError, setPinError] = useState(false)
  const [active, setActive] = useState(0)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(5)
  const base = '/apps/' + encodeURIComponent(app.appId)
  const types = new Map(app.configurationTypes.map(type => [type.id, type.name]))
  const countLabel = (type: string) => {
    const count = rows?.filter(item => item.entityType === type).length
    return count === 1 ? '1 configuration' : count + ' configurations'
  }
  const term = query.trim().toLowerCase()
  const visible = rows?.filter(row => filters[active].matches(row.status) &&
    [row.name, types.get(row.entityType), row.status.replace(/_/g, ' '), ...(row.tags ?? []).map(({ tag }) => tag.name)]
      .join(' ').toLowerCase().includes(term)) ?? []
  return (
    <div className="mx-auto max-w-7xl space-y-5 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-content-primary sm:text-3xl">{app.name}</h1>
          <p className="mt-1 text-sm text-content-secondary">{app.category} · v{app.version}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to={base + '?manage=1'} className={action}><Settings size={16} aria-hidden />Manage app</Link>
          {canRead && <Link to={pipelinePath(app.appId, filters[active].status)} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary-hover"><GitBranch size={16} aria-hidden />Open pipeline</Link>}
        </div>
      </header>
      {!canRead ? <p className="text-sm">Configuration access is required to view deployment activity.</p> : failed ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-raised p-4">
          <p>Could not load configurations.</p><button type="button" onClick={retry} className={action}>Retry</button>
        </div>
      ) : !rows ? <p role="status">Loading configurations…</p> : (
        <>
          <div role="group" aria-label="Filter configurations" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {filters.map(({ label, icon: Icon, matches, color }, index) => (
              <button key={label} type="button" aria-pressed={active === index}
                onClick={() => { setActive(index); setLimit(5) }}
                className={`flex min-w-0 flex-col justify-between gap-3 rounded-xl border bg-surface-raised p-3 text-left shadow-sm hover:border-primary sm:p-4 ${active === index ? 'border-primary ring-1 ring-primary' : 'border-border'}`}>
                <span className="text-sm font-medium text-content-secondary">{label}</span>
                <span className={`flex w-full items-center justify-between ${color}`}><strong className="text-2xl">{rows.filter(row => matches(row.status)).length}</strong><Icon size={19} aria-hidden /></span>
              </button>
            ))}
          </div>
          {rows.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-raised p-5">
              <div><h2 className="font-semibold">No configurations yet</h2><p className="mt-1 text-sm text-content-secondary">Check your environment and choose a configuration type.</p></div>
              <Link to={'/?setup=1&app=' + encodeURIComponent(app.appId)} className={action}>Get started<ArrowRight size={16} aria-hidden /></Link>
            </div>
          )}
        </>
      )}
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)]">
        {rows && rows.length > 0 && (
          <section className="min-w-0 space-y-4 rounded-xl border border-border bg-surface-raised p-4 shadow-sm sm:p-5">
            <h2 className="text-lg font-semibold">Recent configurations</h2>
            <DirectorySearch label="Search configurations" placeholder="Search name, type or environment" value={query}
              onChange={value => { setQuery(value); setLimit(5) }} result={`${visible.length} of ${rows.length} configurations`} />
            <ul className="divide-y divide-border border-y border-border">
              {visible.slice(0, limit).map(row => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-0 flex-1 basis-52">
                    <button type="button" onClick={() => setDetails(row)} className="text-left text-sm font-semibold hover:underline [overflow-wrap:anywhere]">{row.name}</button>
                    <p className="mt-1 text-xs text-content-secondary">
                      {[types.get(row.entityType) || row.entityType, ...(row.tags ?? []).map(({ tag }) => tag.name), new Date(row.updatedAt).toLocaleDateString()].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium capitalize ${needsReview.has(row.status) ? 'bg-danger-subtle text-danger-subtle-foreground' :
                    row.status === 'DEPLOYED' ? 'bg-success-subtle text-success-subtle-foreground' : 'bg-surface text-content-secondary'}`}>
                    {row.status.toLowerCase().replace(/_/g, ' ')}
                  </span>
                </li>
              ))}
            </ul>
            {!visible.length && <div className="text-sm">No matches. <button type="button" className="min-h-10 underline" onClick={() => { setQuery(''); setActive(0); setLimit(5) }}>Clear filters</button></div>}
            {visible.length > limit && <button className={action} type="button" onClick={() => setLimit(n => n + 10)}>Show more</button>}
          </section>
        )}
        <section className="min-w-0 rounded-xl border border-border bg-surface-raised p-4 shadow-sm sm:p-5">
          <h2 className="text-lg font-semibold">Configuration types</h2>
          {!types.size && <p className="mt-3 text-sm text-content-secondary">This app has no configuration types.</p>}
          {pinError && <p role="alert" className="mt-3 text-sm text-danger">Could not save the pin. Check browser storage and try again.</p>}
          {app.configurationTypes.map(type => {
            const id = shortcutId(app.appId, '/config/' + type.id)
            return <div key={type.id} className="mt-3 flex items-center gap-2 border-t border-border pt-3">
              <Link to={base + '/config/' + encodeURIComponent(type.id)}
                className="flex min-h-10 min-w-0 flex-1 items-center justify-between gap-3 text-sm hover:underline">
                <div><p className="font-semibold">{type.name}</p>
                  {rows && <p className="mt-1 text-xs text-content-secondary">{countLabel(type.id)}</p>}
                </div><ArrowRight size={16} className="shrink-0" aria-hidden />
              </Link>
              {canRead && available && <PinPage label={type.name} pinned={pins.includes(id)} onToggle={() => toggle(id, setPinError)} />}
            </div>
          })}
        </section>
      </div>
      {details && canRead && <ConfigDetailsModal config={details} onClose={() => setDetails(null)} />}
    </div>
  )
}
