import { EndpointReview } from './EndpointReview'
import { VendorReadiness } from './VendorReadiness'
import { CollectorStatus } from './CollectorStatus'
import type { CollectorRuntime } from '../../services/sandboxApi'
import type { CollectorCheck } from '../../services/sandboxApi'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleDashed,
  RotateCcw,
  ChevronDown,
  Download,
  Layers,
  CircleAlert,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { sandboxApi, type Sandbox, type SandboxDetail } from '../../services/sandboxApi'
import { SandboxRunPanel } from './components/SandboxRunPanel'
import { ExportChecks } from './ExportChecks'
import report from './assurance.json'

type Edition = 'Main' | 'Community'
interface Config {
  id: string
  name: string
  outage: string
  rollback: string
  followUp: boolean
  healthOnly: boolean
  permissionDenied?: boolean
  rateLimited?: boolean
  live: {
    version: string
    recorded: string
    passed: boolean
    blocked?: string
    steps: string[]
    runners: Record<Edition, string[]>
  } | null
}
interface App {
  id: string
  name: string
  configs: Config[]
}
interface QueueReport {
  edition: string
  recorded: string
  count: number
  collectorChecks?: string[]
  driftCount?: number
  exportChecks?: string[]
  steps: string[]
}
const snapshot: { recorded: string; apps: App[]; queues?: QueueReport[] } = report
type Row = { app: App; config: Config }
const rows: Row[] = snapshot.apps.flatMap((app) => app.configs.map((config) => ({ app, config })))
const group = (config: Config) => (!config.live ? 'offline' : config.live.passed ? 'live' : 'failed')
const gap = (c: Config) => c.outage === 'unsupported'
const priority = (c: Config) => (c.live ? (c.live.passed ? 1 : 0) : gap(c) ? 2 : 3)
rows.sort(
  (x, y) =>
    priority(x.config) - priority(y.config) ||
    x.app.name.localeCompare(y.app.name) ||
    x.config.name.localeCompare(y.config.name),
)
const filters = [
  { id: 'all', label: 'Configurations', icon: Layers, accept: (_: Config) => true },
  { id: 'live', label: 'Vendor tested', icon: ShieldCheck, accept: (c: Config) => group(c) === 'live' },
  { id: 'offline', label: 'Offline only', icon: CircleDashed, accept: (c: Config) => group(c) === 'offline' },
  { id: 'failed', label: 'Incomplete runs', icon: CircleAlert, accept: (c: Config) => group(c) === 'failed' },
  { id: 'gaps', label: 'Drift collectors', icon: AlertTriangle, accept: gap },
]
const size = 8
const number = (n: number) => n.toLocaleString('en-US')
const date = (value: string) =>
  new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
const box = 'rounded-xl border border-border bg-surface-raised'
const field =
  'min-w-0 rounded-lg border border-border bg-surface-raised text-sm text-content-primary px-3 py-2.5'
const action =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm font-medium hover:bg-surface-hover disabled:opacity-50'
const runners: Record<string, string> = {
  validate: 'Validation',
  getStatus: 'Status lookup',
  healthCheck: 'Health check',
  driftDetect: 'Drift comparison',
  driftAfterChange: 'Change detected',
}

function exportData(items: Row[], edition: Edition) {
  const records = items.map(({ app, config }) => ({
    application: app.id,
    applicationName: app.name,
    ...config,
  }))
  const blob = new Blob(
    [
      JSON.stringify(
        {
          edition,
          offlineRecorded: snapshot.recorded,
          catalogQueueEvidence: snapshot.queues?.find((q) => q.edition === edition),
          records,
        },
        null,
        2,
      ),
    ],
    {
      type: 'application/json',
    },
  )
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'veltrix-assurance-' + edition.toLowerCase() + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function Coverage({ config: c }: { config: Config }) {
  if (c.live?.blocked)
    return (
      <span className="rounded-md bg-warning-subtle px-2 py-1 text-warning-subtle-foreground">
        License required
      </span>
    )
  if (c.live && !c.live.passed) return <span className="text-danger">Review run</span>
  if (c.live)
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-success-subtle px-2 py-1 text-success-subtle-foreground">
        <CheckCircle2 size={14} />
        Vendor tested
      </span>
    )
  if (gap(c))
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-warning-subtle px-2 py-1 text-warning-subtle-foreground">
        <AlertTriangle size={14} />
        Collector
      </span>
    )
  return (
    <span className="inline-flex items-center gap-1 text-content-secondary">
      <CircleDashed size={14} />
      Offline only
    </span>
  )
}

function Retest({ app, config, sandboxes }: { app: App; config: Config; sandboxes: Sandbox[] | null }) {
  const [detail, setDetail] = useState<SandboxDetail>()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const options = sandboxes?.filter(
    (s) => s.appId === app.id && s.status === 'ACTIVE' && Date.parse(s.expiresAt) > Date.now(),
  )
  async function open(id: string) {
    setLoading(true)
    setError('')
    try {
      const current = await sandboxApi.get(id)
      if (
        current.appId !== app.id ||
        current.status !== 'ACTIVE' ||
        !(Date.parse(current.expiresAt) > Date.now()) ||
        current.id !== id ||
        !current.manifest?.valid ||
        current.manifest.appId !== app.id ||
        !current.manifest.configTypes.some((t) => t.id === config.id)
      ) {
        setError('Sync a valid app containing this configuration, then try again.')
      } else setDetail(current)
    } catch {
      setError('Could not open the sandbox. Check your access and try again.')
    } finally {
      setLoading(false)
    }
  }
  if (detail)
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>{detail.name}</strong>
          <button className={action} onClick={() => setDetail(undefined)}>
            Close checks
          </button>
        </div>
        <p className="text-xs text-content-secondary">
          Read-only checks use the synced app. They do not change the recorded report.
        </p>
        <SandboxRunPanel
          sandboxId={detail.id}
          sandboxStatus={detail.status}
          configTypes={detail.manifest?.configTypes.filter((t) => t.id === config.id) ?? []}
        />
      </div>
    )
  return (
    <div className="space-y-2">
      <h3 className="font-semibold">Retest in a sandbox</h3>
      {sandboxes === null ? (
        <p>
          Workspace sandboxes could not be loaded.{' '}
          <Link className="underline" to="/sandboxes">
            Check access
          </Link>
        </p>
      ) : !options?.length ? (
        <p className="leading-5 text-content-secondary">
          No active sandbox for {app.name}. Sync the app using the Veltrix CLI to run read-only checks here.
        </p>
      ) : (
        options.map((s) => (
          <button key={s.id} disabled={loading} onClick={() => open(s.id)} className={action + ' w-full'}>
            {s.name}
            <ArrowRight size={15} />
          </button>
        ))
      )}
      {loading && <p role="status">Loading checks…</p>}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

function Evidence({
  checks: collectorChecks,
  runtime,
  row: { app, config: c },
  edition,
  sandboxes,
}: {
  checks?: CollectorCheck[] | null
  runtime?: CollectorRuntime | null
  row: Row
  edition: Edition
  sandboxes: Sandbox[] | null
}) {
  const recorded = c.live
  const passed = recorded?.steps ?? []
  const checks = recorded?.runners[edition] ?? []
  const outage = gap(c)
    ? c.healthOnly
      ? 'Only the health check reached the simulated outage. Use a separate export to check drift.'
      : 'Reading agreements requires delegated authentication. Compare the exported acceptance flags.'
    : c.outage === 'read failed'
      ? 'The simulated outage caused a read error. Verify connectivity before comparing values.'
      : 'The comparison returned unverified during a simulated outage.'
  return (
    <aside
      aria-label="Configuration evidence"
      className={box + ' min-w-0 self-start text-sm [overflow-wrap:anywhere]'}
    >
      <div className="border-b border-border p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-content-secondary">
          <span>{app.name}</span>
          <Coverage config={c} />
        </div>
        <h2 className="mt-2 text-xl font-semibold tracking-tight">{c.name}</h2>
        <div className="mt-1 text-xs text-content-secondary">
          {recorded
            ? 'Local server ' + recorded.version + ' · ' + date(recorded.recorded)
            : 'Offline suite · ' + date(snapshot.recorded)}
        </div>
      </div>
      <div className="space-y-5 p-5">
        {gap(c) && (
          <ExportChecks
            checks={collectorChecks}
            lab={runtime?.lab.find((reading) => reading.key === app.id + '/' + c.id)}
            configKey={app.id + '/' + c.id}
            tested={
              !!snapshot.queues
                ?.find((q) => q.edition === edition)
                ?.collectorChecks?.includes(app.id + '/' + c.id)
            }
          />
        )}
        {recorded ? (
          <>
            <div>
              <h3 className="mb-2 font-semibold">
                {recorded.blocked ? 'Vendor access check' : 'Vendor lifecycle'}
              </h3>
              <p className="mb-3 text-xs text-content-secondary">
                Recorded on a temporary server. The session has ended.
              </p>
              <ul className="space-y-2">
                {passed.map((step) => (
                  <li key={step} className="flex items-center gap-2 text-[13px]">
                    <CheckCircle2 className="shrink-0 text-success" size={15} />
                    {step}
                  </li>
                ))}
              </ul>
              {!recorded.passed && (
                <p className="mt-2 text-danger">
                  {recorded.blocked === 'cribl-license'
                    ? 'The local Cribl license does not include this feature. No changes were made. Use a licensed test leader to complete this check.'
                    : recorded.blocked === 'ml-license'
                      ? 'Elasticsearch refused ML job creation under the sandbox license. No job was created. Retest on an ML-enabled test cluster.'
                      : recorded.blocked === 'vault-enterprise'
                        ? 'The local Vault server does not provide this Enterprise endpoint. Retest on a licensed Vault Enterprise sandbox.'
                        : 'Run incomplete. Inspect the vendor test log and repeat the failed operation.'}
                </p>
              )}
            </div>
            <div>
              <h3 className="mb-2 font-semibold">{edition} runner</h3>
              <p className="text-xs leading-5 text-content-secondary">
                {checks.length
                  ? checks.map((id) => runners[id]).join(' · ')
                  : recorded.blocked
                    ? 'Read checks stopped at the license check.'
                    : 'No runner evidence for this edition.'}
              </p>
            </div>
          </>
        ) : gap(c) ? null : (
          <div className="rounded-lg bg-surface p-3 text-[13px] leading-5">
            <strong>Vendor verification pending</strong>
            <p className="mt-1 text-content-secondary">
              Test deployment, read back the changed fields and verify rollback on a disposable server before
              relying on this configuration.
            </p>
          </div>
        )}
        <details open={!gap(c) && !recorded} className="border-t border-border pt-3">
          <summary className="cursor-pointer font-semibold">Offline lifecycle</summary>
          <ul className="mt-2 space-y-2 text-[13px] text-content-secondary">
            <li>Deployment refused without a target.</li>
            <li>
              {c.rollback === 'success'
                ? 'Rollback made no request.'
                : 'Rollback refused without saved changes.'}
            </li>
            <li>Health reported an unavailable target.</li>
            {c.rateLimited && <li>The simulated rate limit (HTTP 429) left drift unverified.</li>}
            {c.permissionDenied && (
              <li>When the simulated vendor denied access (HTTP 403), the drift check stayed unverified.</li>
            )}
            <li>Restored history showed the successful deployment.</li>
            <li className={gap(c) ? 'rounded-lg bg-warning-subtle p-3 text-warning-subtle-foreground' : ''}>
              {outage}
            </li>
          </ul>
        </details>
        <div className="border-t border-border pt-4">
          <Retest app={app} config={c} sandboxes={sandboxes} />
        </div>
      </div>
    </aside>
  )
}

export function AssuranceCenter({
  edition,
  sandboxes,
  checks,
  runtime,
}: {
  edition: Edition
  sandboxes: Sandbox[] | null
  checks?: CollectorCheck[] | null
  runtime?: CollectorRuntime | null
}) {
  const [showQueue, setShowQueue] = useState(false)
  const [query, setQuery] = useState('')
  const [appId, setApp] = useState('')
  const [filter, setFilter] = useState('all')
  const [page, setPage] = useState(0)
  const [picked, setPicked] = useState<Row>()
  const term = query.trim().toLowerCase()
  const matched = rows.filter(
    ({ app, config }) =>
      (!appId || app.id === appId) &&
      [app.name, app.id, config.name, config.id].join(' ').toLowerCase().includes(term),
  )
  const queue = snapshot.queues?.find((run) => run.edition === edition)
  const followUp = matched.filter((r) => r.config.followUp)
  const waiting = followUp.filter((r) => !r.config.live)
  const incomplete = followUp.filter((r) => r.config.live && !r.config.live.passed)
  const verified = followUp.length - waiting.length - incomplete.length
  const active = filters.find((f) => f.id === filter)
  const results = active
    ? matched.filter(({ config }) => active.accept(config))
    : filter === 'waiting'
      ? waiting
      : filter === 'incomplete'
        ? incomplete
        : followUp
  const visible = results.slice(page * size, (page + 1) * size)
  const selected = picked && visible.includes(picked) ? picked : visible[0]
  function resetPage() {
    setPage(0)
    setPicked(undefined)
  }
  function clear() {
    setQuery('')
    setApp('')
    setFilter('all')
    resetPage()
  }
  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5 px-1 py-3 text-content-primary">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/sandboxes"
          className="inline-flex items-center gap-2 text-sm font-medium text-content-secondary hover:underline"
        >
          <ArrowLeft size={16} /> Sandboxes
        </Link>
        <button
          type="button"
          className={action}
          disabled={!results.length}
          onClick={() => exportData(results, edition)}
        >
          <Download size={16} /> Export results
        </button>
      </div>
      <div>
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Configuration Assurance Center</h1>
        <p className="mt-1 text-sm text-content-secondary">
          Recorded tests across {snapshot.apps.length} apps · {edition} edition · Offline suite from{' '}
          {date(snapshot.recorded)}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {filters.map(({ id, label, icon: Icon, accept }) => (
          <button
            key={id}
            aria-pressed={filter === id}
            onClick={() => {
              setFilter(id)
              resetPage()
            }}
            className={
              box +
              (id === 'all' ? ' col-span-2 lg:col-span-1' : '') +
              ' p-4 text-left transition-colors hover:bg-surface-hover aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary'
            }
          >
            <span className="flex items-center justify-between gap-1 text-xs font-medium text-content-secondary sm:text-sm">
              {label}
              <Icon
                className={
                  id === 'live'
                    ? 'text-success'
                    : id === 'gaps' || id === 'failed'
                      ? 'text-warning'
                      : 'text-content-secondary'
                }
                size={18}
              />
            </span>
            <strong className="mt-1 block text-2xl font-semibold tabular-nums">
              {number(matched.filter((r) => accept(r.config)).length)}
            </strong>
          </button>
        ))}
      </div>
      {runtime !== undefined && (
        <CollectorStatus
          runtime={runtime} checks={checks} total={rows.filter((r) => gap(r.config)).length}
          inspect={() => { clear(); setFilter('gaps') }}
        />
      )}
      <EndpointReview key={appId} appId={appId} />
      {filter === 'gaps' && runtime ? (
        <VendorReadiness
          entries={rows.filter(row => gap(row.config)).map(({ app, config }) => ({
            key: app.id + '/' + config.id, vendor: app.name, title: config.name,
          }))}
          runtime={runtime}
          selected={selected && selected.app.id + '/' + selected.config.id}
          inspect={key => {
            setApp('')
            setQuery('')
            setPage(0)
            setPicked(rows.find(row => row.app.id + '/' + row.config.id === key))
            requestAnimationFrame(() => document.getElementById('assurance-detail')?.scrollIntoView?.({ block: 'start' }))
          }}
        />
      ) : (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
          <section className={box + ' p-4'} aria-label="Follow-up progress">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Follow-up progress</h2>
              <span className="text-xs font-medium tabular-nums text-content-secondary">
                {verified} of {followUp.length} vendor verified
              </span>
            </div>
            <div className="my-3 flex h-2 overflow-hidden rounded-full bg-surface-hover" aria-hidden="true">
              <div className="bg-success" style={{ width: (100 * verified) / (followUp.length || 1) + '%' }} />
              <div
                className="bg-warning"
                style={{ width: (100 * incomplete.length) / (followUp.length || 1) + '%' }}
              />
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {(
                [
                  ['waiting', 'Awaiting vendor test', waiting.length],
                  ['incomplete', 'Incomplete', incomplete.length],
                ] as const
              ).map(([key, label, count]) => (
                <button
                  key={key}
                  disabled={!count}
                  aria-pressed={filter === key}
                  onClick={() => {
                    setFilter(filter === key ? 'follow' : key)
                    resetPage()
                  }}
                  className="rounded-md border border-border px-2 py-1 font-medium hover:bg-surface-hover disabled:opacity-50 aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground"
                >
                  {label} · {count}
                </button>
              ))}
            </div>
          </section>
          {queue && (
            <button
              type="button"
              aria-expanded={showQueue}
              aria-controls="recovery-evidence"
              onClick={() => setShowQueue(!showQueue)}
              className={
                box +
                ' flex items-center gap-3 p-4 text-left hover:bg-surface-hover aria-expanded:border-primary'
              }
            >
              <RotateCcw size={20} className="shrink-0 text-success" />
              <span className="min-w-0 flex-1">
                <strong className="block text-sm font-semibold">Deployment recovery · {edition}</strong>
                <span className="mt-1 block text-[13px] leading-5 text-content-secondary">
                  {number(queue.count)} simulated recoveries passed across {snapshot.apps.length} apps. Live
                  rollback verified on Vault policies.
                </span>
                <span className="mt-1 block text-xs font-medium text-content-primary underline underline-offset-2">
                  {showQueue ? 'Hide queue test' : 'View queue test'}
                </span>
              </span>
              <ChevronDown size={18} className={showQueue ? 'shrink-0 rotate-180' : 'shrink-0'} />
            </button>
          )}
          {queue && (
            <section
              id="recovery-evidence"
              hidden={!showQueue}
              className={box + ' p-4 text-[13px] lg:col-span-2'}
            >
              <p className="text-content-secondary">
                Vault policy test · {date(queue.recorded)} · PostgreSQL and Redis
              </p>
              <ol className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {queue.steps.map((step) => (
                  <li key={step} className="flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0 text-success" />
                    {step}
                  </li>
                ))}
              </ol>
              <p className="mt-3 leading-5 text-content-secondary">
                {queue.driftCount
                  ? 'Workers detected and cleared ' +
                    number(queue.driftCount) +
                    ' simulated changes after repair. '
                  : ''}
                The catalog run used simulated writes and health failures. Only completed vendor tests count
                toward live coverage.
              </p>
            </section>
          )}
        </div>
      )}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)]">
        <section
          id="assurance-results"
          aria-label="Configuration results"
          className={box + ' min-w-0 overflow-hidden'}
        >
          <div className="space-y-3 p-4">
            <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(150px,38%)]">
              <label className={field + ' flex items-center gap-2'}>
                <Search size={17} className="shrink-0 text-content-secondary" />
                <input
                  type="search"
                  aria-label="Search configurations"
                  className="min-w-0 flex-1 bg-transparent"
                  value={query}
                  placeholder="Find an app or configuration"
                  onChange={(e) => {
                    setQuery(e.target.value)
                    resetPage()
                  }}
                />
              </label>
              <select
                aria-label="Application"
                value={appId}
                className={field}
                onChange={(e) => {
                  setApp(e.target.value)
                  resetPage()
                }}
              >
                <option value="">All applications</option>
                {snapshot.apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.configs.length})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-content-secondary">
              <span role="status" className="mr-auto">
                {number(results.length)} {results.length === 1 ? 'result' : 'results'}
              </span>
              <button
                type="button"
                aria-pressed={filter === 'follow'}
                onClick={() => {
                  setFilter(filter === 'follow' ? 'all' : 'follow')
                  resetPage()
                }}
                className="rounded-md border border-border px-2 py-1 font-medium aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground"
              >
                Follow-up cases · {followUp.length}
              </button>
              {(term || appId || filter !== 'all') && (
                <button className="inline-flex items-center gap-1 underline" onClick={clear}>
                  <X size={13} />
                  Reset
                </button>
              )}
            </div>
          </div>
          <div className="flex justify-between border-y border-border bg-surface px-4 py-2 text-xs font-semibold text-content-secondary">
            <span>Configuration</span>
            <span className="mr-6">Evidence</span>
          </div>
          {visible.map((row) => {
            const { app, config } = row
            const sample = runtime?.lab.find((item) => item.key === app.id + '/' + config.id)
            return (
              <button
                type="button"
                key={app.id + '/' + config.id}
                aria-pressed={row === selected}
                onClick={() => {
                  setPicked(row)
                  if (window.innerWidth < 1280)
                    document.getElementById('assurance-detail')?.scrollIntoView?.({ block: 'start' })
                }}
                className="flex w-full items-center gap-2 border-b border-border px-3 py-3 text-left hover:bg-surface-hover aria-pressed:bg-primary-subtle sm:gap-3 sm:px-4"
              >
                <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-surface-raised text-xs font-bold uppercase text-content-secondary sm:flex">
                  {app.name
                    .split(/\s+/)
                    .map((word) => word[0])
                    .join('')
                    .slice(0, 2)}
                </span>
                <span className="min-w-0 flex-1 text-sm font-medium [overflow-wrap:anywhere]">
                  {config.name}
                  <span className="mt-0.5 block text-xs font-normal text-content-secondary">{app.name}</span>
                </span>
                <span className="text-xs font-medium">
                  {sample ? (
                    <span className={sample.state === 'matched' && Date.now() - Date.parse(sample.at) < 125000 ? 'text-success' : 'text-warning'}>
                      Lab · {Date.now() - Date.parse(sample.at) >= 125000 ? 'Stale' :
                        { matched: 'Matched', failed: 'Failed', changed: 'Changed' }[sample.state]}
                    </span>
                  ) : <Coverage config={config} />}
                </span>
                <ChevronRight size={16} className="shrink-0 text-content-secondary" />
              </button>
            )
          })}
          {!visible.length && (
            <div className="p-8 text-center text-sm">
              <p>No configurations match these filters.</p>
              <button className="mt-3 underline" onClick={clear}>
                Show all configurations
              </button>
            </div>
          )}
          {!!visible.length && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs text-content-secondary">
              <span>
                {number(page * size + 1)}–{number(page * size + visible.length)} of {number(results.length)}
              </span>
              <div className="flex gap-2">
                <button
                  aria-label="Previous page"
                  className={action}
                  disabled={!page}
                  onClick={() => {
                    setPicked(undefined)
                    setPage(page - 1)
                  }}
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  aria-label="Next page"
                  className={action}
                  disabled={(page + 1) * size >= results.length}
                  onClick={() => {
                    setPicked(undefined)
                    setPage(page + 1)
                  }}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          )}
        </section>
        <div id="assurance-detail" className="min-w-0 scroll-mt-16">
          {selected && (
            <button
              type="button"
              className={action + ' mb-2 xl:hidden'}
              onClick={() =>
                document.getElementById('assurance-results')?.scrollIntoView?.({ block: 'start' })
              }
            >
              <ArrowLeft size={14} />
              Back to results
            </button>
          )}
          {selected && (
            <Evidence
              checks={checks} runtime={runtime}
              key={selected.app.id + '/' + selected.config.id}
              row={selected}
              edition={edition}
              sandboxes={sandboxes}
            />
          )}
        </div>
      </div>
    </div>
  )
}
