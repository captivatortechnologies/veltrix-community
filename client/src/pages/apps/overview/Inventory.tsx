import { useEffect, useState } from 'react'
import { configurationCanvasApi } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import { fetchInventory, type InventoryItem } from '../appConfigResources'
import { fetchCanvasTemplate, makeCanvasItem } from '../canvasTemplate'
const sources: Record<string, string> = {
  groups: 'Groups',
  users: 'Users',
  'user-types': 'User types',
  'group-rules': 'Group rules',
  apps: 'Applications',
  'app-user-assignments': 'Direct app assignments',
  'app-group-assignments': 'Group assignments',
  grants: 'OAuth grants',
  secrets: 'Client secret metadata',
  'app-policies': 'App sign-in policies',
  'routing-policies': 'Identity provider routing policies',
  'routing-rules': 'Routing rules',
  enrollment: 'Profile enrollment',
  'group-push': 'Group Push mappings',
  provisioning: 'Provisioning connection',
  brands: 'Brands',
  'email-templates': 'Email templates',
  'authorization-servers': 'Authorization servers',
  'trusted-origins': 'Trusted origins',
  'network-zones': 'Network zones',
  'admin-roles': 'User administrator roles',
  organization: 'Organization',
  devices: 'Devices',
  'api-tokens': 'API token metadata',
  realms: 'Realms',
  campaigns: 'Certification campaigns',
  requests: 'Access requests',
  entitlements: 'Entitlements',
}
const parents: Record<string, string> = {
  'email-templates': 'Brand',
  'admin-roles': 'User',
  'routing-rules': 'Policy',
}
for (const k of [
  'app-user-assignments',
  'app-group-assignments',
  'grants',
  'secrets',
  'group-push',
  'provisioning',
  'entitlements',
])
  parents[k] = 'Application'
const style =
  'min-w-0 max-w-full rounded-lg border border-border bg-surface-raised px-3 py-2 text-content-primary disabled:opacity-50'
export function Inventory({ environmentId }: { environmentId: string }) {
  const [kind, setKind] = useState('groups'),
    [parent, setParent] = useState(''),
    [query, setQuery] = useState('')
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchInventory>>>()
  const [chosen, setChosen] = useState<InventoryItem>()
  const [busy, setBusy] = useState(false),
    [notice, setNotice] = useState('')
  const [parentsList, setParentsList] = useState<InventoryItem[]>([])
  useEffect(() => {
    let current = true
    setParentsList([])
    const source: Record<string, string> = {
      User: 'users',
      Brand: 'brands',
      Application: 'apps',
      Policy: 'routing-policies',
    }
    if (parents[kind])
      fetchInventory(environmentId, source[parents[kind]], '')
        .then((r) => {
          if (current) setParentsList(r.items)
        })
        .catch(() => {
          if (current) setParentsList([])
        })
    return () => {
      current = false
    }
  }, [kind, environmentId])
  const reset = () => {
    setData(undefined)
    setChosen(undefined)
    setNotice('')
    setQuery('')
  }
  const load = async () => {
    reset()
    setBusy(true)
    try {
      setData(await fetchInventory(environmentId, kind, parent.trim()))
    } catch (e) {
      setNotice((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const entityType = kind === 'grants' ? 'app-scope-grants' : kind
  const adopt = async () => {
    if (!chosen?.seed || !data || busy) return
    setBusy(true)
    try {
      const [template, current] = await Promise.all([
        fetchCanvasTemplate('okta-identity', entityType),
        fetchInventory(environmentId, kind, parent.trim()),
      ])
      const match = current.items.find((r) => r.id === chosen.id)
      if (
        current.componentId !== data.componentId ||
        !match?.seed ||
        JSON.stringify(match.seed) !== JSON.stringify(chosen.seed)
      )
        throw Error('This object changed or is already managed. Refresh and review again.')
      const item = makeCanvasItem(template, { seed: chosen.seed, displayName: chosen.label })
      await configurationCanvasApi.create(
        {
          name: ('Okta / ' + chosen.label).slice(0, 150),
          description: 'Imported from Okta. Review the current object before deployment.',
          toolType: 'okta-identity',
          entityType,
          tagIds: [environmentId],
        },
        [item],
      )
      setData({
        ...data,
        items: data.items.map((r) => (r.id === chosen.id ? { ...r, saved: true, seed: undefined } : r)),
      })
      setChosen(undefined)
      setNotice('Draft saved. Open the pipeline to validate and request approval.')
    } catch (e) {
      setNotice((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const items = data?.items.filter((r) =>
    (r.label + ' ' + r.id + ' ' + r.status).toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <select
          disabled={busy}
          aria-label="Okta inventory"
          className={style}
          value={kind}
          onChange={(e) => {
            setKind(e.target.value)
            setParent('')
            reset()
          }}
        >
          {Object.entries(sources).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
        {parents[kind] && (
          <>
            <input
              list="okta-parent-objects"
              className={style}
              placeholder={parents[kind] + ' ID'}
              aria-label={parents[kind] + ' ID'}
              disabled={busy}
              value={parent}
              onChange={(e) => {
                setParent(e.target.value)
                reset()
              }}
            />
            <datalist id="okta-parent-objects">
              {parentsList.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </datalist>
          </>
        )}
        <button
          type="button"
          className="bg-primary text-primary-foreground rounded-lg px-4 py-2 disabled:opacity-50"
          disabled={busy || (!!parents[kind] && !parent.trim())}
          onClick={load}
        >
          {busy ? 'Working…' : 'Read from Okta'}
        </button>
      </div>
      <p className="text-content-secondary">
        Discovery reads live metadata. Importing creates a draft for review. Imported groups leave membership
        unmanaged. User imports leave activation emails off.
      </p>
      <p role="status">{notice}</p>
      {data && items && (
        <>
          <div className="flex gap-2 flex-wrap items-center justify-between">
            <span>
              {items.length} {items.length === 1 ? 'result' : 'results'} ·{' '}
              {items.filter((r) => r.saved).length} matched to configurations{' '}
              {data.partial ? '· Partial inventory' : ''}
            </span>
            <input
              type="search"
              placeholder="Filter results"
              aria-label="Filter results"
              className={style}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {chosen && (
            <div className="bg-surface-hover p-3 space-y-3 rounded-lg">
              <strong>Review draft</strong>
              {Object.entries(chosen.seed ?? {}).map(([k, v]) => (
                <div key={k} className="grid grid-cols-2 gap-2 break-words">
                  <span className="capitalize">{k.replace(/([a-z])([A-Z])/g, '$1 $2')}</span>
                  <span>{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v ?? '') || '—'}</span>
                </div>
              ))}
              <button className={style} type="button" disabled={busy} onClick={adopt}>
                Save as draft
              </button>{' '}
              <button className={style} disabled={busy} type="button" onClick={() => setChosen(undefined)}>
                Cancel
              </button>
            </div>
          )}
          <div className="max-h-72 overflow-auto divide-y divide-border">
            {items.map((r, i) => (
              <div key={r.id + i} className="flex gap-3 flex-wrap items-center py-3">
                <div className="flex-1 min-w-0 break-words">
                  <strong>{r.label}</strong>
                  <p className="text-xs text-content-secondary">{r.id}</p>
                </div>
                <span className="text-xs">{r.status}</span>
                {r.seed ? (
                  <button disabled={busy} type="button" className={style} onClick={() => setChosen(r)}>
                    Review import
                  </button>
                ) : (
                  <span className="text-content-secondary">{r.saved ? 'Matched' : 'Inventory only'}</span>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
