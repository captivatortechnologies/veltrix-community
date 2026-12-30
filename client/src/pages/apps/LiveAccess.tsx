import { useEffect, useState } from 'react'
import { Building2, KeyRound, Shield, Users } from 'lucide-react'
import { readAuth0Access } from './appConfigResources'

const cards = [
  ['roles', 'Tenant roles', Shield, 'No tenant roles'],
  ['permissions', 'API permissions', KeyRound, 'No direct or role-based permissions'],
  ['groups', 'Enterprise groups', Users, 'No group memberships'],
  ['organizations', 'Organizations', Building2, 'No organization memberships'],
] as const
type Kind = typeof cards[number][0] | 'memberRoles'
interface Entry { id: string; name: string; detail: string; api?: string; sources?: string[] }
interface Result { rows: Entry[]; fallback: boolean; truncated: boolean; syncedAt: string }
type Target = { userId: string; connectionId: string; refresh: string }

function useAccess(kind: Kind, { connectionId, userId, refresh }: Target, orgId?: string, apiIdentifier?: string) {
  const [data, setData] = useState<Result>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [pending, setPending] = useState(true)
  useEffect(() => {
    const ctrl = new AbortController()
    setPending(true)
    setError('')
    readAuth0Access<Result>(kind, ctrl.signal, { connectionId, userId, orgId, ...(apiIdentifier ? { apiIdentifier } : {}) })
      .then(value => {
        if (!ctrl.signal.aborted) setData(value)
      })
      .catch(e => {
        if (ctrl.signal.aborted) return
        setData(undefined)
        setError(e instanceof Error ? e.message : 'Access unavailable.')
      })
      .finally(() => { if (!ctrl.signal.aborted) setPending(false) })
    return () => ctrl.abort()
  }, [connectionId, userId, kind, orgId, apiIdentifier, refresh, retry])
  const status = error ? <span role="alert" className="block text-xs text-content-secondary">
    {error} <button type="button" className="font-medium underline" onClick={() => setRetry(n => n + 1)}>Retry</button>
  </span> : pending ? <span role="status" className="text-xs text-content-secondary">Syncing...</span> : null
  return { data, status }
}

function MemberRoles({ target, orgId }: {target: Target; orgId: string}) {
  const { data, status } = useAccess('memberRoles', target, orgId)
  return <div className="mt-1 text-xs text-content-secondary">
    {status}
    {data && (data.rows.length ? <span>Member roles &middot; {data.rows.map(row => row.name).join(', ')}{data.truncated && ' (partial)'}</span> : 'No member roles')}
  </div>
}

function Membership({ row, target, initial }: {row: Entry; target: Target; initial: boolean}) {
  const [open, setOpen] = useState(initial)
  return <>
    <button type="button" className="mt-1 text-xs text-content-secondary underline" aria-expanded={open}
      onClick={() => setOpen(!open)}>{open ? 'Hide member roles' : 'Show member roles'}</button>
    {open && <MemberRoles target={target} orgId={row.id} />}
  </>
}

function PermissionsLookup({ target, entries }: { target: Target; entries: Entry[] }) {
  const [value, setValue] = useState('')
  const [identifier, setIdentifier] = useState('')
  const apis = Array.from(new Set(entries.map(row => row.api).filter(Boolean)))
  return <details className="mt-2 text-xs text-content-secondary">
    <summary className="cursor-pointer font-medium">Check effective permissions by API</summary>
    <p className="mt-2">Includes permissions inherited through groups.</p>
    <form className="my-2 flex gap-2" onSubmit={e => { e.preventDefault(); setIdentifier(value.trim()) }}>
      <input type="text" className="min-w-0 flex-1 rounded-lg border border-border bg-surface p-2 text-content-primary"
        aria-label="API identifier" placeholder="API identifier" value={value} maxLength={600}
        list="directory-apis" onChange={e => { setValue(e.target.value); setIdentifier('') }} />
      <datalist id="directory-apis">{apis.map(api => <option key={api} value={api} />)}</datalist>
      <button type="submit" disabled={!value.trim()} className="rounded-lg border border-border px-3 font-semibold disabled:opacity-50">Check</button>
    </form>
    {identifier && <EffectivePermissions key={identifier} target={target} identifier={identifier} />}
  </details>
}

function EffectivePermissions({ target, identifier }: { target: Target; identifier: string }) {
  const { data, status } = useAccess('permissions', target, undefined, identifier)
  return <div aria-label="Effective permissions" role="region" className="space-y-1">
    {status}
    {data && !data.rows.length && <p>No effective permissions on this API</p>}
    {data?.rows.map(row => <p key={row.id} className="[overflow-wrap:anywhere]">
      <strong>{row.name}</strong> &middot; {row.sources?.join(', ') || 'Source unavailable'}
    </p>)}
    {data?.truncated && <p>Showing partial results</p>}
  </div>
}

function AccessCard({ card, target }: { card: typeof cards[number]; target: Target }) {
  const [kind, label, Icon, empty] = card
  const { data, status } = useAccess(kind, target)
  return <section aria-label={label} className="min-w-0 rounded-xl border border-border bg-surface-raised p-4">
    <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-content-primary">
      <Icon size={16} aria-hidden />{label}
      {data && <span className="ml-auto rounded-md bg-surface-overlay px-2 py-0.5 text-xs">{data.rows.length}{data.truncated && '+'}</span>}
    </h3>
    {status}
    {data && <>
      {kind === 'permissions' && <p className="text-xs text-content-secondary">Direct and role-based access</p>}
      {data.fallback && <p className="mb-1 text-xs text-content-secondary">Group-derived access unavailable</p>}
      {!data.rows.length && <p className="text-sm text-content-secondary">{data.fallback ? 'No other assignments' : empty}</p>}
      <ul className="max-h-56 divide-y divide-border overflow-auto [overflow-wrap:anywhere]">
        {data.rows.map((row, i) => <li key={row.id} className="py-1.5">
          <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-content-primary">
            {row.name}
            {row.sources?.map(s => <span key={s} className="rounded-md bg-info-subtle px-2 py-0.5 text-xs capitalize text-info-subtle-foreground">
              {s.replace('_', ' ')}
            </span>)}
          </div>
          {row.detail && <p className="text-xs text-content-secondary">{row.detail}</p>}
          {kind === 'organizations' && <Membership row={row} target={target} initial={i === 0} />}
        </li>)}
      </ul>
      {kind === 'permissions' && <PermissionsLookup target={target} entries={data.rows} />}
      {data.truncated && <p className="text-xs text-content-secondary">Showing partial results</p>}
    </>}
  </section>
}

export function LiveAccess({ focus, ...target }: Target & { focus?: string }) {
  return <div className="grid gap-3 bg-surface px-5 pb-5 [grid-template-columns:repeat(auto-fit,minmax(min(100%,22rem),1fr))]">
    {cards.filter(card => !focus || card[0] === focus).map(card => <AccessCard key={card[0]} target={target} card={card} />)}
  </div>
}
