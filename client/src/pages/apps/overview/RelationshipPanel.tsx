import { configurationCanvasApi } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import { OktaOrgCheck } from './OktaOrgCheck'
import { useEffect, useState, useCallback } from 'react'
import { ChevronDown, GitFork, Search, ShieldCheck } from 'lucide-react'
import {
  fetchRelationships,
  fetchTags,
  type RelationshipGraph,
  type RelationshipNode,
  type PlatformTag,
} from '../appConfigResources'
import { Execution, Promote } from './PlanControls'
import { Inventory } from './Inventory'

const titles: Record<string, string> = {
  apps: 'Application',
  users: 'User',
  groups: 'Group',
  policies: 'Policy',
  'resource-sets': 'Resource set',
  'group-push': 'Group Push',
  sourceGroupId: 'source group',
  authServerId: 'authorization server',
  clientInclude: 'OAuth clients',
  'group-rules': 'Group rule',
  'app-group-assignments': 'Group assignment',
  'app-user-assignments': 'Direct assignment',
  'app-scope-grants': 'Scope grant',
  appId: 'application',
  groupId: 'assigned group',
  memberUserIds: 'members',
  userId: 'user',
  groupIds: 'target groups',
  groupIncludeIds: 'included groups',
}
function environmentStatus(n?: RelationshipGraph['nodes'][number]) {
  if (n?.deploymentId) return 'deployed'
  if (n?.status === 'DEPLOYED') return 'not deployed here'
  return n?.status.toLowerCase().replace(/_/g, ' ') ?? ''
}
const title = (v?: string) => (v ? (titles[v] ?? v.replace(/-/g, ' ')) : '')
const input =
  'rounded-lg border border-border bg-surface-raised px-3 py-2 min-w-0 text-sm text-content-primary'
const action = input + ' font-medium hover:bg-surface-hover disabled:opacity-50'
export function RelationshipPanel({ appId }: { appId: string }) {
  const [open, setOpen] = useState(false)
  const [tags, setTags] = useState<PlatformTag[]>([])
  const [env, setEnv] = useState('')
  const [error, setError] = useState('')
  const [view, setView] = useState('Relationships')
  useEffect(() => {
    if (!open) return
    let current = true
    fetchTags(true)
      .then((rows) => {
        if (current) {
          setTags(rows)
          if (rows.length === 1) setEnv(rows[0].id)
        }
      })
      .catch(() => {
        if (current) setError('Could not load environments.')
      })
    return () => {
      current = false
    }
  }, [open])
  return (
    <section
      aria-label="Configuration relationships"
      className="rounded-xl border border-border bg-surface-raised text-sm"
    >
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-4 text-left hover:bg-surface-hover rounded-xl"
      >
        <GitFork size={19} className="text-content-secondary" />
        <span className="flex-1">
          <strong>Relationships & impact</strong>
          <span className="block text-content-secondary mt-1">
            {appId === 'okta-identity'
              ? 'Explore links, review deployment order or discover existing Okta objects.'
              : 'See what depends on each configuration and review deployment order.'}
          </span>
        </span>
        <ChevronDown size={17} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <div className="p-4 border-t border-border space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Relationship environment"
              value={env}
              onChange={(e) => setEnv(e.target.value)}
              className={input + ' max-w-full mr-auto'}
            >
              <option value="">Choose environment</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            {[
              'Relationships',
              'Deployment plan',
              'Promote',
              ...(appId === 'okta-identity' ? ['Check orgs', 'Discover'] : []),
            ].map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={v === view}
                className={
                  v === view ? 'bg-primary text-primary-foreground rounded-lg px-3 py-2 font-medium' : action
                }
                onClick={() => setView(v)}
              >
                {v}
              </button>
            ))}
          </div>
          {error && <p role="alert">{error}</p>}
          {env &&
            (view === 'Check orgs' && appId === 'okta-identity' ? (
              <OktaOrgCheck key={env} env={env} tags={tags} />
            ) : view === 'Discover' ? (
              <Inventory key={env} environmentId={env} />
            ) : (
              <Plan
                key={env}
                promoting={view === 'Promote'}
                appId={appId}
                env={env}
                batch={view === 'Deployment plan'}
              />
            ))}
        </div>
      )}
    </section>
  )
}
export function connected(g: RelationshipGraph, id: string, reverse: boolean) {
  const visited = new Set([id])
  for (const n of visited)
    for (const edge of g.edges) {
      if (reverse ? edge.to === n : edge.from === n) visited.add(reverse ? edge.from : edge.to)
    }
  visited.delete(id)
  return visited
}
function Plan({
  appId,
  env,
  batch,
  promoting,
}: {
  promoting: boolean
  appId: string
  env: string
  batch: boolean
}) {
  const [g, setGraph] = useState<RelationshipGraph>()
  const [id, select] = useState('')
  const [q, search] = useState('')
  const [message, setMessage] = useState('')
  const [extras, setExtras] = useState<string[]>([])
  const refresh = useCallback(() => {
    fetchRelationships(appId, env)
      .then(setGraph)
      .catch(() => setMessage('Refresh the page to check the latest status.'))
  }, [appId, env])
  useEffect(() => {
    let current = true
    fetchRelationships(appId, env)
      .then((graph) => {
        if (current) {
          setGraph(graph)
          select(
            (batch
              ? graph.nodes.find((n) => n.status === 'APPROVED')
              : graph.nodes.find((n) => graph.edges.some((e) => e.from === n.id))
            )?.id ??
              graph.nodes[0]?.id ??
              '',
          )
        }
      })
      .catch((e: Error) => {
        if (current) setMessage(e.message)
      })
    return () => {
      current = false
    }
  }, [appId, env])
  if (!g) return <p role="status">{message || 'Loading configurations…'}</p>
  if (!g.nodes.length) return <p>No configurations in this environment.</p>
  const nodes = new Map(g.nodes.map((n) => [n.id, n]))
  const dependencies = connected(g, id, false),
    downstream = connected(g, id, true)
  // An application is also affected when one of its assignments points at
  // the selected group. Keep these other participants out of the deploy queue.
  const related = new Set([...dependencies, ...downstream])
  for (const edge of g.edges) {
    if (
      downstream.has(edge.from) &&
      ['app-user-assignments', 'app-group-assignments', 'group-push'].includes(
        nodes.get(edge.from)?.type ?? '',
      )
    ) {
      related.add(edge.to)
      if (nodes.get(edge.to)?.type === 'groups') {
        for (const member of connected(g, edge.to, false)) related.add(member)
      }
    }
  }
  related.delete(id)
  const affected = [...related].map((key) => nodes.get(key))
  const include = new Set([id, ...dependencies])
  for (const extra of extras) {
    include.add(extra)
    for (const other of connected(g, extra, false)) include.add(other)
  }
  // Respect selection order for independent roots. Visit shared prerequisites once.
  const ordered = new Set<string>()
  for (const root of [id, ...extras]) {
    const required = connected(g, root, false)
    for (const key of g.order) if (key === root || required.has(key)) ordered.add(key)
  }
  const plan = [...ordered].map((key) => nodes.get(key)!)
  const selected = nodes.get(id)
  const blocked = [...include].some((key) => g.blocked.includes(key))
  const list = g.nodes.filter((n) => (n.name + ' ' + n.type).toLowerCase().includes(q.toLowerCase()))
  const link = (key: string, field?: string) => (
    <button
      key={key + field}

      type="button"
      onClick={() => {
        select(key)
        setExtras([])
        setMessage('')
      }}
      className="block w-full text-left rounded-lg p-2 hover:bg-surface-hover break-words"
    >
      <span className="block font-medium">{nodes.get(key)?.name}</span>
      <span className="text-xs text-content-secondary">
        {title(nodes.get(key)?.type)}
        {field ? ' · ' + title(field) : ''}
      </span>
    </button>
  )
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-3 text-content-secondary text-xs">
        <span>{nodes.size} configurations</span>
        <span>{g.edges.length} links</span>
        <span>{g.blocked.length} dependency issues</span>
      </div>
      <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="rounded-lg border border-border min-w-0">
          <label className="flex items-center gap-2 px-3 py-2 border-b border-border">
            <Search size={15} />
            <input
              type="search"
              aria-label="Find configuration"
              placeholder="Find configuration"
              className="bg-transparent min-w-0 w-full"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="max-h-64 overflow-auto p-1">
            {list.map((n) => (
              <div
                key={n.id}
                className={n.id === id ? 'rounded-lg bg-surface-hover border-l-2 border-current' : ''}
              >
                {link(n.id, environmentStatus(n))}
              </div>
            ))}
            {!list.length && <p className="p-3">No matches</p>}
          </div>
        </div>
        <div className="space-y-3 min-w-0">
          <div className="p-3 rounded-lg bg-surface-hover break-words">
            <div className="font-semibold">{selected?.name}</div>
            <p className="text-xs mt-1 text-content-secondary">
              {dependencies.size} prerequisite{dependencies.size === 1 ? '' : 's'} · {downstream.size}{' '}
              dependent configuration{downstream.size === 1 ? '' : 's'} · {environmentStatus(selected)}
            </p>
          </div>
          {blocked && (
            <p role="alert">
              {g.conflicts.includes(id)
                ? 'Active group rules and static membership both manage this group. Choose one owner.'
                : 'A dependency is missing, ambiguous or circular. Resolve it before deployment.'}
            </p>
          )}
          {!batch && !promoting && affected.length > 0 && (
            <div className="flex flex-wrap gap-2 text-xs text-content-secondary">
              {['users', 'apps', 'groups'].map((type) => {
                const matches = affected.filter((n) => n?.type === type)
                const count = matches.length
                return count ? (
                  <span
                    key={type}
                    title={matches.map((n) => n?.name).join(', ')}
                    className="rounded-full bg-surface-hover px-3 py-1"
                  >
                    {count} linked {title(type).toLowerCase()}
                    {count === 1 ? '' : 's'}
                  </span>
                ) : null
              })}
            </div>
          )}
          {!batch && !promoting && selected && (
            <div className="space-y-2 rounded-xl border border-border p-3" aria-label="Dependency map">
              {[false, true].map((reverse) => {
                const links = g.edges.filter((e) => (reverse ? e.to === id : e.from === id))
                return (
                  <div key={String(reverse)}>
                    {reverse && (
                      <div className="w-fit mx-auto text-center rounded-xl bg-primary text-primary-foreground px-4 py-3 mb-2">
                        <strong className="block">{selected.name}</strong>
                        <span className="text-xs">
                          {title(selected.type)} · v{selected.version}
                        </span>
                      </div>
                    )}
                    <h4 className="text-xs text-content-secondary font-medium">
                      {reverse ? 'Used by' : 'Depends on'} · {links.length}
                    </h4>
                    {links.length ? (
                      <div className={'flex ' + (reverse ? 'flex-col' : 'flex-col-reverse')}>
                        <svg
                          className={'w-full h-6 hidden sm:block ' + (reverse ? '' : 'rotate-180')}
                          viewBox="0 0 100 24"
                          preserveAspectRatio="none"
                          aria-hidden="true"
                        >
                          {links.map((_, i) => (
                            <path
                              key={i}
                              vectorEffect="non-scaling-stroke"
                              d={
                                'M50 0 C50 16 ' +
                                ((i + 0.5) * 100) / links.length +
                                ' 8 ' +
                                ((i + 0.5) * 100) / links.length +
                                ' 24'
                              }
                              stroke="currentColor"
                              opacity=".45"
                              strokeWidth="1.5"
                              fill="none"
                            />
                          ))}
                        </svg>
                        <div
                          className="grid gap-2 my-1"
                          style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 125px),1fr))' }}
                        >
                          {links.map((e) => {
                            const to = reverse ? e.from : e.to
                            const n = nodes.get(to)
                            return (
                              <button
                                key={to + e.field}
                                type="button"
                                onClick={() => {
                                  select(to)
                                  setExtras([])
                                  search('')
                                }}
                                className="p-2 rounded-lg border border-border hover:bg-surface-hover text-left break-words focus-visible:ring-2"
                              >
                                <span className="text-xs text-content-secondary capitalize">
                                  {title(e.field)}
                                </span>
                                <span className="block font-medium my-1">{n?.name}</span>
                                <span className="text-xs flex items-center gap-1.5 text-content-secondary">
                                  <span
                                    className={
                                      'rounded-full w-2 h-2 ' +
                                      (n?.deploymentId ? 'bg-emerald-500' : 'bg-slate-400')
                                    }
                                  />
                                  {environmentStatus(n)}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-content-secondary py-2">No direct links</p>
                    )}
                  </div>
                )
              })}
            </div>
          )}
          {promoting && selected && <SavedPromotion key={[id, env, selected.version, selected.deploymentId].join('/')} node={selected} env={env} />}
          {batch && (
            <>
              {g.nodes.some((n) => n.status === 'APPROVED' && n.id !== id) && (
                <details className="p-2 rounded-lg border border-border">
                  <summary className="cursor-pointer">
                    Add approved configurations ({extras.length} selected)
                  </summary>
                  {g.nodes
                    .filter((n) => n.status === 'APPROVED' && n.id !== id)
                    .map((n) => (
                      <label key={n.id} className="flex gap-2 mt-2">
                        <input
                          type="checkbox"
                          checked={extras.includes(n.id)}
                          onChange={(e) =>
                            setExtras(e.target.checked ? [...extras, n.id] : extras.filter((x) => x !== n.id))
                          }
                        />
                        {n.name}
                      </label>
                    ))}
                </details>
              )}
              <Execution
                appId={appId}
                env={env}
                nodes={nodes}
                plan={plan}
                blocked={blocked}
                refresh={refresh}
              />
            </>
          )}
        </div>
      </div>
      <p className="text-xs text-content-secondary flex items-start gap-2">
        <ShieldCheck size={15} className="shrink-0" />
        Only saved links and known deployment IDs are shown. External assignments may also be affected.
      </p>
    </div>
  )
}

function SavedPromotion({ node, env }: { node: RelationshipNode; env: string }) {
  const [tags, setTags] = useState<PlatformTag[]>()
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    configurationCanvasApi.getById(node.id).then(canvas => {
      if (active) setTags((canvas.tags ?? []).map(t => t.tag))
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [node.id])
  if (failed) return <p role="alert">Could not load saved environments. Reopen promotion to retry.</p>
  if (!tags) return <p role="status">Loading saved environments...</p>
  if (!tags.some(tag => tag.id === env)) return <p>The source environment is no longer assigned.</p>
  return <Promote node={node} env={env} tags={tags} />
}
