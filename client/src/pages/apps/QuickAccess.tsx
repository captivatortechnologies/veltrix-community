import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Clock3, FileSliders, Layers, Pin, Settings2 } from 'lucide-react'
import type { EnabledApp } from '../../services/appService'
import { buildAppNavItems, type AppNavPermissionCheck } from './AppShell'
import { PinPage } from './PinPage'
import { shortcutId, useAppShortcuts } from './useAppShortcuts'

interface Props {
  apps: EnabledApp[]
  hasPermission: AppNavPermissionCheck
}

export function QuickAccess({ apps, hasPermission }: Props) {
  const { pins, recent, toggle, clear } = useAppShortcuts()
  const [mode, setMode] = useState<'recent' | 'pins' | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState(false)
  const pages = useMemo(() => {
    const wanted = new Set([...pins, ...recent])
    if (!wanted.size) return []
    return apps.flatMap(app => buildAppNavItems(app, hasPermission).flatMap(item => {
      const id = shortcutId(app.appId, item.path)
      return wanted.has(id) ? [{ id, appId: app.appId, name: app.name, item }] : []
    }))
  }, [apps, hasPermission, pins, recent])
  const resolve = (ids: string[]) => ids.flatMap(id => pages.find(page => page.id === id) ?? [])
  const saved = resolve(pins)
  const history = resolve(recent)
  if (!saved.length && !history.length) return null
  const showRecent = !!history.length && (!saved.length || mode === 'recent')
  const visible = showRecent ? history : saved

  return (
    <section aria-label="Quick access" className="space-y-3 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-content-primary">Quick access</h2>
        <div className="inline-flex rounded-xl border border-border bg-surface p-1 text-sm font-medium">
          {(['pins', 'recent'] as const).map(key => {
            const pinned = key === 'pins'
            const Icon = pinned ? Pin : Clock3
            return <button key={key} type="button" disabled={!(pinned ? saved : history).length}
              aria-pressed={pinned !== showRecent} onClick={() => { setMode(key); setExpanded(false) }}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-content-secondary aria-pressed:bg-surface-raised aria-pressed:text-content-primary aria-pressed:shadow-sm disabled:opacity-50">
              <Icon size={15} aria-hidden />{pinned ? 'Pinned' : 'Recent'}
            </button>
          })}
        </div>
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {visible.slice(0, expanded ? undefined : 3).map(({ id, appId, name, item }) => {
          const Icon = item.group === 'config' ? FileSliders : item.group === 'settings' ? Settings2 : Layers
          return (
            <li key={id} className="flex items-center gap-1 rounded-xl border border-border bg-surface-raised pr-2 hover:border-primary">
              <Link to={'/apps/' + encodeURIComponent(appId) + item.path} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-3 hover:bg-surface-hover">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary-subtle text-primary-subtle-foreground"><Icon size={19} aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-content-secondary">{name}</span>
                  <span className="block text-sm font-semibold text-content-primary">{item.label}</span>
                </span>
                <ArrowRight size={15} className="shrink-0 text-content-secondary" aria-hidden />
              </Link>
              <PinPage label={name + ' ' + item.label} pinned={pins.includes(id)} onToggle={() => toggle(id, setError)} />
            </li>
          )
        })}
      </ul>
      {error && <p role="alert" className="text-sm text-danger">Could not update browser storage. Please try again.</p>}
      <div className="flex flex-wrap items-center gap-x-4 text-xs text-content-secondary">
        <p className="mr-auto">{showRecent ? 'Pages visited in this tab.' : 'Pinned on this browser. Use Find a page to add more.'}</p>
        {visible.length > 3 && <button type="button" className="min-h-10 font-medium underline" aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}>{expanded ? 'Show less' : 'Show all (' + visible.length + ')'}</button>}
        {showRecent && <button type="button" className="min-h-10 underline" onClick={() => { setError(!clear()); setMode(null); setExpanded(false) }}>Clear recent pages</button>}
      </div>
    </section>
  )
}
