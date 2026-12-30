import { useState } from 'react'
import { Key, Shield } from 'lucide-react'
import { DirectorySearch } from '../../components/ui/DirectorySearch'
import type { ApiKey } from '../../services/apiKeyService'

const labels = { api: 'API', admin: 'Admin', webhook: 'Webhook' }
function date(value: string | null) {
  if (!value) return 'Never'
  const timestamp = Date.parse(value)
  return Number.isNaN(timestamp) ? 'Unknown' : new Date(timestamp).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

function keyStatus(key: ApiKey, now: number) {
  if (key.revoked) return 'Revoked'
  if (!key.expiresAt) return 'No expiry'
  const expiry = Date.parse(key.expiresAt)
  if (!Number.isFinite(expiry)) return 'Unknown'
  if (expiry <= now) return 'Expired'
  return expiry - now <= 30 * 86400000 ? 'Expires soon' : 'Active'
}

export function KeyDirectory({ keys, onDelete }: { keys: ApiKey[]; onDelete?: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All keys')
  const now = Date.now()
  const term = query.trim().toLowerCase()
  const rows = keys.map(key => ({ key, status: keyStatus(key, now) }))
  const matches = rows.filter(({ key, status }) =>
    (filter === 'All keys' || filter === status) &&
    [key.name, key.roleName, labels[key.type]].join(' ').toLowerCase().includes(term))
  return (
    <section aria-label="API key directory" className="space-y-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by expiry">
        {['All keys', 'Expires soon', 'Expired', 'No expiry', 'Revoked', 'Active', 'Unknown'].map(value => {
          const count = value === 'All keys' ? rows.length : rows.filter(row => row.status === value).length
          if (!count && value !== filter) return null
          return <button key={value} type="button" onClick={() => setFilter(value)} aria-pressed={filter === value}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium hover:bg-surface-hover aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground">
            {value}<span className="text-xs">{count}</span>
          </button>
        })}
      </div>
      <DirectorySearch label="Search keys" value={query} onChange={setQuery} placeholder="Search name, role or key type"
        result={matches.length + ' of ' + keys.length + (keys.length === 1 ? ' key' : ' keys')} />
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface-raised shadow-sm">
        {matches.map(({ key, status }) => {
          const Icon = key.type === 'admin' ? Shield : Key
          return <li key={key.id} className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-lg bg-surface"><Icon size={18} aria-hidden /></span>
              <div className="min-w-0 flex-1 basis-36">
                <h2 className="font-semibold">{key.name}</h2>
                <p className="text-sm text-content-secondary">{labels[key.type]} · {key.roleName || 'No role listed'}</p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                status === 'Expired' || status === 'Revoked' ? 'bg-danger-subtle text-danger-subtle-foreground' :
                status === 'Expires soon' ? 'bg-warning-subtle text-warning-subtle-foreground' :
                status === 'Active' ? 'bg-success-subtle text-success-subtle-foreground' : 'bg-surface text-content-secondary'}`}>{status}</span>
              {onDelete && <button type="button" aria-label={'Delete ' + key.name} onClick={() => onDelete(key.id)}
                className="min-h-10 rounded-lg px-2 text-sm font-medium text-danger hover:bg-danger-subtle">Delete</button>}
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm xl:grid-cols-4">
              {[['Key', key.key], ['Created', date(key.createdAt)], ['Last used', date(key.lastUsed)], ['Expires', date(key.expiresAt)]].map(([label, value]) =>
                <div key={label}><dt className="mb-1 text-xs text-content-secondary">{label}</dt><dd className={label === 'Key' ? 'font-mono' : ''}>{value}</dd></div>)}
            </dl>
          </li>
        })}
      </ul>
      {!matches.length && <p className="text-sm">No matching keys. <button className="min-h-10 underline" onClick={() => { setQuery(''); setFilter('All keys') }}>Clear filters</button></p>}
    </section>
  )
}
