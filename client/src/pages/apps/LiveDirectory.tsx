import { LiveAccess } from './LiveAccess'
import { useEffect, useState } from 'react'
import { Ban, CheckCircle2, ChevronDown, CircleDashed, Cloud, RefreshCw, Search, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import { readAuth0Directory } from './appConfigResources'
import './userDirectory.css'

interface Source { id: string; name: string }
interface Person {
  id: string; name: string; email: string; verified: boolean; blocked: boolean
  created: string; lastLogin: string; logins: number | null
}
interface Result { users: Person[]; total: number; pageSize: number; syncedAt: string }
const control = 'rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm text-content-primary disabled:opacity-50'
const date = (value: string) => value ? new Date(value).toLocaleDateString() : 'Unknown'

export function LiveDirectory({ revision, focus }: { revision: number; focus?: string }) {
  const [sources, setSources] = useState<Source[]>([])
  const [source, setSource] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const ctrl = new AbortController()
    setLoading(true)
    setError('')
    readAuth0Directory<{connections: Source[]}>(ctrl.signal).then(({ connections }) => {
      if (ctrl.signal.aborted) return
      setSources(connections)
      setSource(current => connections.some(c => c.id === current) ? current : connections.length === 1 ? connections[0].id : '')
    }).catch(e => { if (!ctrl.signal.aborted) setError(e.message) })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false) })
    return () => ctrl.abort()
  }, [retry, revision])

  if (error) return <p role="alert">{error} <button className={control} onClick={() => setRetry(n => n + 1)}>Retry</button></p>
  if (!sources.length) return loading ? <p role="status">Loading connections...</p> :
    <p>Register an Auth0 tenant in <Link className="underline" to="/apps/auth0/connections">Connections</Link> to sync users.</p>
  return <section aria-label="Live Auth0 directory" className="user-directory space-y-4">
    <DirectoryPage focus={focus} key={source} connectionId={source} revision={revision} selector={
      <select aria-label="Auth0 connection" className={control + ' max-w-full'} value={source} onChange={e => setSource(e.target.value)}>
        {!source && <option value="">Choose an Auth0 connection</option>}
        {sources.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    } />
  </section>
}

function DirectoryPage({ connectionId, revision, selector, focus }: { focus?: string; connectionId: string; revision: number; selector: React.ReactNode }) {
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState({ search: '', page: 0 })
  const [result, setResult] = useState<Result>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState('')
  const [sync, setSync] = useState(0)
  useEffect(() => {
    if (!connectionId) return
    const ctrl = new AbortController()
    let pending = false
    const run = async () => {
      if (pending) return
      pending = true
      setBusy(true)
      try {
        const data = await readAuth0Directory<Result>(ctrl.signal, { connectionId, ...query })
        if (ctrl.signal.aborted) return
        if (query.page && !data.users.length) {
          setQuery({ ...query, page: 0 })
          setResult(undefined)
          return
        }
        setResult(data)
        setError('')
      } catch (e) {
        if (ctrl.signal.aborted) return
        setResult(undefined)
        setError(e instanceof Error ? e.message : 'Sync failed.')
      } finally {
        pending = false
        if (!ctrl.signal.aborted) setBusy(false)
      }
    }
    void run()
    const refresh = () => { if (!document.hidden) void run() }
    const timer = window.setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      ctrl.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [connectionId, revision, query, sync])

  const change = (term: string, page = 0) => {
    setExpanded('')
    setResult(undefined)
    setQuery({ search: term, page })
  }
  const start = query.page * (result?.pageSize || 0)
  return <>
    <div className="flex flex-wrap items-center gap-3">
      {selector}
      <form className="relative min-w-0 flex-1 basis-64" onSubmit={e => { e.preventDefault(); change(search.trim()) }}>
        <input aria-label="Search Auth0 users" type="search" maxLength={128} disabled={!connectionId}
          placeholder="Name, email or user ID" value={search}
          onChange={e => { setSearch(e.target.value); if (!e.target.value && query.search) change('') }}
          className={control + ' w-full pr-12'} />
        <button type="submit" aria-label="Search" disabled={!connectionId}
          className="absolute inset-y-0 right-0 rounded-r-lg border-l border-border px-3 text-content-secondary hover:bg-surface-hover"><Search size={17} /></button>
      </form>
      <button className={control + ' inline-flex items-center gap-2 font-medium hover:bg-surface-hover'} disabled={busy || !connectionId}
        onClick={() => setSync(n => n + 1)}><RefreshCw size={15} aria-hidden className={busy ? 'animate-spin' : ''} />Sync now</button>
    </div>
    {error && <p role="alert" className="rounded-lg border border-border p-4 text-sm text-content-primary">{error}</p>}
    {busy && !result && <p role="status" className="text-sm text-content-secondary">Syncing users from Auth0...</p>}
    {result && <div className="overflow-hidden rounded-xl border border-border bg-surface-raised">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
        <span className="inline-flex items-center gap-2 font-semibold text-content-primary"><Users size={18} />
          {result.total >= 1000 ? '1,000+' : result.total} {result.total === 1 ? 'user' : 'users'}
          {query.search && <button className="text-xs font-normal underline" onClick={() => { setSearch(''); change('') }}>Clear &ldquo;{query.search}&rdquo;</button>}
        </span>
        <span role="status" className="inline-flex items-center gap-2 text-xs text-content-secondary">
          <Cloud size={16} aria-hidden />{busy ? 'Syncing...' : 'Synced ' + new Date(result.syncedAt).toLocaleTimeString()} &middot; Auto-sync every minute
        </span>
      </div>
      {result.users.length > 0 ? <div className="live-row live-head bg-surface text-xs font-medium text-content-secondary" aria-hidden>
        <span>User</span><span>Email status</span><span>Last login</span><span>Account</span><span />
      </div> : <p className="px-5 py-10 text-center text-sm text-content-secondary">
        {query.search ? 'No matching Auth0 users.' : 'No users in this Auth0 tenant yet.'}
      </p>}
      {result.users.map((u, i) => {
        const open = expanded === u.id
        const Icon = u.verified ? CheckCircle2 : CircleDashed
        return <div key={u.id} className="border-t border-border">
          <button type="button" className="live-row w-full text-left text-sm hover:bg-surface-hover focus-visible:outline-offset-[-3px]"
            aria-expanded={open} onClick={() => setExpanded(open ? '' : u.id)}>
            <span className="flex min-w-0 items-center gap-3">
              <span aria-hidden className={'flex h-10 w-10 shrink-0 items-center justify-center rounded-full font-semibold ' +
                ['bg-info-subtle text-info-subtle-foreground', 'bg-success-subtle text-success-subtle-foreground', 'bg-warning-subtle text-warning-subtle-foreground'][i % 3]}>
                {u.name.split(/\s+/).slice(0, 2).map(n => n[0]).join('').toUpperCase()}
              </span>
              <span className="min-w-0 [overflow-wrap:anywhere]"><span className="block font-semibold text-content-primary">{u.name}</span>
                <span className="text-xs text-content-secondary">{u.email && u.name !== u.email ? u.email : u.id}</span></span>
            </span>
            <span className="inline-flex items-center gap-1.5 text-content-secondary"><Icon size={15} />{!u.email ? 'No email' : u.verified ? 'Verified' : 'Unverified'}</span>
            <span className="text-content-secondary"><span className="live-caption">Last login &middot; </span>{u.lastLogin ? date(u.lastLogin) : 'Never'}</span>
            <span className={'inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ' +
              (u.blocked ? 'bg-warning-subtle text-warning-subtle-foreground' : 'bg-success-subtle text-success-subtle-foreground')}>
              {u.blocked ? <Ban size={13} /> : <CheckCircle2 size={13} />}{u.blocked ? 'Blocked' : 'Unblocked'}</span>
            <ChevronDown size={16} aria-hidden className={open ? 'rotate-180' : ''} />
          </button>
          {open && <><dl className="flex flex-wrap gap-x-12 gap-y-3 bg-surface px-5 py-4 text-sm text-content-primary">
            <div className="min-w-0"><dt className="text-xs text-content-secondary">Auth0 user ID</dt><dd className="break-all font-mono">{u.id}</dd></div>
            <div><dt className="text-xs text-content-secondary">Created</dt><dd>{date(u.created)}</dd></div>
            <div><dt className="text-xs text-content-secondary">Logins</dt><dd>{u.logins ?? (u.lastLogin ? 'Unknown' : 0)}</dd></div>
          </dl>
          <LiveAccess focus={focus} connectionId={connectionId} userId={u.id} refresh={result.syncedAt} />
          </>}
        </div>
      })}
      {result.total >= 1000 && <p className="p-4 text-sm">Auth0 shows the first 1,000 matches. Narrow your search to find other users.</p>}
      {result.total > result.pageSize && <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border p-3 text-sm">
        <button className={control} disabled={!query.page} onClick={() => change(query.search, query.page - 1)}>Previous</button>
        {start + 1}&ndash;{start + result.users.length}
        <button className={control} disabled={start + result.pageSize >= Math.min(1000, result.total)}
          onClick={() => change(query.search, query.page + 1)}>Next</button>
      </div>}
    </div>}
  </>
}
