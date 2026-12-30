import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, FileSliders, LayoutGrid, Search, Settings2, X } from 'lucide-react'
import { Modal } from '../../components/shared/Modal'
import { PinPage } from './PinPage'
import { shortcutId, useAppShortcuts } from './useAppShortcuts'
import type { AppNavItem } from './AppShell'

interface Props {
  appId: string
  name: string
  items: AppNavItem[]
  active: string | null
}

const sections = [
  { id: 'page', label: 'Pages', icon: LayoutGrid },
  { id: 'settings', label: 'Settings', icon: Settings2 },
  { id: 'config', label: 'Configurations', icon: FileSliders },
] as const

/** Only search the same permission-filtered entries available in the app menu. */
export function AppFinder({ appId, name, items, active }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('all')
  const { available, pins, visit, toggle } = useAppShortcuts()
  const [error, setError] = useState(false)
  const allowed = active !== null && items.some(item => item.path === active)
  useEffect(() => {
    if (allowed && active !== null) visit(shortcutId(appId, active))
  }, [active, allowed, appId, visit])
  const isPinned = (path: string) => pins.includes(shortcutId(appId, path))
  const list = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const terms = query.trim().toLowerCase().split(/\s+/)
  const groups = sections.map(section => ({
    ...section,
    entries: items.filter(item => {
      if ((item.group ?? 'page') !== section.id) return false
      if (group === 'pinned' && !isPinned(item.path)) return false
      const haystack = [item.label, item.path, item.subgroup, section.label].join(' ').toLowerCase()
      return terms.every(term => haystack.includes(term))
    }),
  }))
  const visible = groups.filter(section => group === 'all' || group === 'pinned' || section.id === group)
  const total = visible.reduce((sum, section) => sum + section.entries.length, 0)
  const reset = () => { setQuery(''); setGroup('all'); search.current?.focus() }
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" onClick={() => { reset(); setError(false); setOpen(true) }} aria-haspopup="dialog"
        aria-label={`Find a page in ${name}`} title="Find a page or configuration"
        className="inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised px-2 text-sm font-medium text-content-primary hover:bg-surface-hover sm:px-3">
        <Search size={16} aria-hidden /><span className="hidden sm:inline">Find a page</span>
      </button>
      {open && <Modal isOpen onClose={close} title={`Find a page in ${name}`} size="lg">
        <div className="space-y-4 [overflow-wrap:anywhere]" onKeyDown={event => {
          if (event.altKey || event.metaKey || event.ctrlKey) return
          const links = Array.from(list.current?.querySelectorAll('a') ?? [])
          if (event.target === search.current && event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault()
            links[0]?.click()
          }
          if (!['ArrowDown', 'ArrowUp'].includes(event.key) || !links.length) return
          event.preventDefault()
          const index = links.indexOf(event.target as HTMLAnchorElement)
          if (event.key === 'ArrowUp' && index === 0) search.current?.focus()
          else links[event.key === 'ArrowDown' ? (index + 1) % links.length : index < 0 ? links.length - 1 : index - 1]?.focus()
        }}>
          <div className="relative">
            <Search className="absolute left-3 top-3.5 text-content-secondary" size={16} aria-hidden />
            <input autoFocus type="text" ref={search} role="searchbox" aria-label="Find pages and configuration types"
              placeholder="Search by name or group" value={query} onChange={event => setQuery(event.target.value)}
              className="h-11 w-full rounded-lg border border-border bg-surface-raised pl-10 pr-11 text-sm text-content-primary focus:ring-2 focus:ring-primary" />
            {query && <button type="button" className="absolute right-0 top-0 grid h-11 w-11 place-items-center" aria-label="Clear query"
              onClick={() => { setQuery(''); search.current?.focus() }}><X size={16} aria-hidden /></button>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[{ id: 'all', label: 'All' }, ...(available ? [{ id: 'pinned', label: 'Pinned' }] : []), ...sections].map(tab => (
              <button key={tab.id} type="button" aria-pressed={group === tab.id} onClick={() => setGroup(tab.id)}
                className="min-h-10 rounded-lg border border-border px-3 text-sm font-medium hover:bg-surface-hover aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
                {tab.label}
              </button>
            ))}
            <span className="ml-auto text-sm text-content-secondary" role="status">{total} {total === 1 ? 'result' : 'results'}</span>
          </div>
          {error && <p role="alert" className="text-sm text-danger">Could not save the pin. Check browser storage and try again.</p>}
          <div key={group + query} ref={list} className="max-h-[45vh] space-y-4 overflow-y-auto pr-1">
            {!total && <p className="text-sm">{group === 'pinned' && !query ? 'Pin pages from All to find them here and in Installed Apps.' : 'No matching pages.'} <button type="button" className="min-h-10 underline" onClick={reset}>Clear filters</button></p>}
            {visible.map(({ id, label, icon: Icon, entries }) => entries.length > 0 && (
              <section key={id}>
                <h3 className="mb-1 px-2 text-xs font-semibold uppercase tracking-wide text-content-secondary">{label}</h3>
                {entries.map(item => (
                  <div key={item.path} className="flex items-center gap-1">
                  <Link to={'/apps/' + encodeURIComponent(appId) + item.path}
                    aria-current={active === item.path ? 'page' : undefined}
                    onClick={e => { if (!e.ctrlKey && !e.metaKey && !e.shiftKey) close() }}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-sm hover:bg-surface-hover focus-visible:bg-surface-hover aria-[current=page]:bg-surface">
                    <Icon size={16} className="shrink-0 text-content-secondary" aria-hidden />
                    <span className="min-w-0 flex-1 font-medium">{item.label}
                      {item.subgroup && <span className="block text-xs font-normal text-content-secondary">{item.subgroup}</span>}
                    </span>
                    {active === item.path ? <span className="text-xs text-content-secondary">Current</span> : <ArrowRight size={15} aria-hidden />}
                  </Link>
                  {available && <PinPage label={item.label} pinned={isPinned(item.path)}
                    onToggle={() => toggle(shortcutId(appId, item.path), setError)} />}
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
      </Modal>}
    </>
  )
}
