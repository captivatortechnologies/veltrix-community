import React, { useEffect, useMemo, useState } from 'react'
import { Building2, ChevronDown, FileText, KeyRound, Search, Shield } from 'lucide-react'
import { configurationCanvasApi, type ConfigurationCanvasListItem as Canvas } from '@/components/shared/ConfigurationCanvas'
import { ConfigDetailsModal } from './ConfigDetailsModal'
import { profileConnection, accessTypes, buildDirectory, matchesIdentity, type Identity } from './directoryModel'
import './userDirectory.css'

const pageSize = 20
const control = 'rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm text-content-primary'
const tones = [
  'bg-info-subtle text-info-subtle-foreground',
  'bg-success-subtle text-success-subtle-foreground',
  'bg-warning-subtle text-warning-subtle-foreground',
]

type Props = {
  profiles: Canvas[]
  onProfile: (canvas: Canvas) => void
  badge: (canvas: Canvas) => React.ReactNode
}

export function UserDirectory({ profiles, onProfile, badge }: Props) {
  const [links, setLinks] = useState<Canvas[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [search, setSearch] = useState('')
  const [environment, setEnvironment] = useState('')
  const [expanded, setExpanded] = useState('')
  const [detail, setDetail] = useState<Canvas | null>(null)
  const [page, setPage] = useState(1)

  useEffect(() => {
    let active = true
    setLinks(null)
    setFailed(false)
    if (profiles.length) {
      Promise.all(Object.keys(accessTypes).map(entityType =>
        configurationCanvasApi.getAll({ toolType: 'auth0', entityType })
      )).then(data => { if (active) setLinks(data.flat()) })
        .catch(() => { if (active) setFailed(true) })
    }
    return () => { active = false }
  }, [profiles, retry])

  const people = useMemo(() => buildDirectory(profiles, links ?? []), [profiles, links])
  const environments = [...new Map(profiles.flatMap(row =>
    (row.tags ?? []).map(({ tagId, tag }) => [tagId, tag.name] as const)
  ))].sort((a,b) => a[1].localeCompare(b[1]))
  const filtered = people.filter(person => (!environment || person.profiles[0].tags?.some(t => t.tagId === environment)) &&
    matchesIdentity(person, search))
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const current = Math.min(page, pages)
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize)

  function history(person: Identity) {
    const items = [
      ...person.profiles.map(canvas => ({ canvas, label: 'User profile', summary: profileConnection(canvas), open: onProfile })),
      ...person.changes.map(({ canvas, kind, summary }) => ({ canvas, label: accessTypes[kind], summary, open: setDetail })),
    ]
    return <div className="border-t border-border bg-surface px-4 py-3 sm:px-6">
      <p className="mb-2 break-all text-xs text-content-secondary">User ID <code>{person.id || 'Unspecified'}</code></p>
      {items.map(({ canvas, label, summary, open }) =>
        <button type="button" key={canvas.id} onClick={() => open(canvas)}
          className="flex w-full flex-wrap items-center gap-2 rounded-lg p-2 text-left text-sm hover:bg-surface-raised">
          <FileText size={16} aria-hidden className="text-content-secondary" />
          <span className="min-w-0 flex-1 basis-52 [overflow-wrap:anywhere]">
            <span className="font-medium text-content-primary hover:underline">{canvas.name}</span>
            <span className="block text-xs text-content-secondary">{label}{summary && ' · ' + summary}</span>
          </span>
          <span className="text-xs text-content-secondary">v{canvas.version}</span>{badge(canvas)}
        </button>)}
    </div>
  }

  return <section className="user-directory space-y-4" aria-label="Managed user directory">
    <div className="flex flex-wrap items-center gap-3">
      <label className="relative min-w-0 flex-1 basis-72 max-w-lg">
        <Search size={16} aria-hidden className="absolute left-3 top-3 text-content-tertiary" />
        <input type="search" aria-label="Search directory" placeholder="Search name, email, ID or access…"
          className={control + ' w-full pl-9'} value={search}
          onChange={e => { setSearch(e.target.value); setPage(1) }} />
      </label>
      <select aria-label="Filter directory by environment" className={control + ' max-w-full'}
        value={environment} onChange={e => { setEnvironment(e.target.value); setPage(1) }}>
        <option value="">All environments</option>
        {environments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
      <span role="status" className="ml-auto text-sm text-content-secondary">
        {filtered.length} {filtered.length === 1 ? 'profile' : 'profiles'}
      </span>
    </div>
    {failed && <p role="alert" className="text-sm text-content-secondary">
      Access changes unavailable. <button className="underline" onClick={() => setRetry(n => n + 1)}>Retry</button>
    </p>}
    <div className="overflow-hidden rounded-xl border border-border bg-surface-raised">
      {visible.length > 0 && <div className="user-directory-row user-directory-head bg-surface text-xs font-medium text-content-secondary" aria-hidden>
        <span>User</span><span>Environment</span><span>Linked changes</span><span>Profile status</span><span />
      </div>}
      {visible.map(person => {
        const initials = person.name.split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()
        const open = expanded === person.key
        const count = (type: string) => person.changes.filter(c => c.kind === type).length
        return <div key={person.key} className="border-t border-border first:border-t-0">
          <button type="button" className="user-directory-row w-full text-left text-sm hover:bg-surface-hover focus-visible:outline-offset-[-3px]"
            aria-expanded={open} onClick={() => setExpanded(open ? '' : person.key)}>
            <span className="flex min-w-0 items-center gap-3">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-semibold ${tones[(initials.charCodeAt(1) || 0) % tones.length]}`} aria-hidden>{initials}</span>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <span className="block font-semibold text-content-primary">{person.name}</span>
                <span className="block text-xs text-content-secondary">{person.email || person.id || 'No user ID'}</span>
              </span>
            </span>
            <span className="text-content-secondary [overflow-wrap:anywhere]">{person.environments.join(', ') || 'Unassigned'}</span>
            <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-content-secondary">
              {links === null ? (failed ? 'Unavailable' : 'Loading…') :
                ([[Shield, count('user-roles') + count('organization-member-roles'), 'role'],
                  [KeyRound, count('user-permissions'), 'permission'],
                  [Building2, count('organization-members'), 'membership']] as const)
                  .map(([Icon, n, label]) => <span key={label} className="inline-flex items-center gap-1 whitespace-nowrap">
                    <Icon size={14} aria-hidden />{n} {label}{n === 1 ? '' : 's'}
                  </span>)}
            </span>
            <span>{badge(person.profiles[0])}</span>
            <ChevronDown aria-hidden size={17} className={open ? 'rotate-180' : ''} />
          </button>
          {open && history(person)}
        </div>
      })}
      {!visible.length && <div className="p-8 text-center text-sm text-content-secondary">
        {people.length ? <>No matching profiles. <button className="underline" onClick={() => {
          setSearch(''); setEnvironment(''); setPage(1)
        }}>Clear filters</button></> : 'No user configurations yet. Create one to start your directory.'}
      </div>}
    </div>
    {pages > 1 && <div className="flex items-center justify-end gap-3 text-sm">
      <button className={control} disabled={current <= 1} onClick={() => setPage(current - 1)}>Previous</button>
      {current} / {pages}
      <button className={control} disabled={current >= pages} onClick={() => setPage(current + 1)}>Next</button>
    </div>}
    {detail && <ConfigDetailsModal config={detail} onClose={() => setDetail(null)} />}
  </section>
}
