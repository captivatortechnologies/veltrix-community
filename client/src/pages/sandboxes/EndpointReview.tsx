import { useId, useState } from 'react'
import { ChevronDown, Copy, ExternalLink, Network } from 'lucide-react'
import assurance from './assurance.json'
import report from './api-review.json'

const apps = [...report.apps].sort((a, b) => a.name.localeCompare(b.name))
type ObservedRoute = (typeof apps)[number]['routes'][number]
const routes = apps.flatMap<ObservedRoute>((a) => a.routes)
const matched = routes.filter((r) => r.state === 'matched').length
const unverified = routes.filter((r) => r.state === 'unverified').length
const review = routes.filter((r) => r.state === 'review').length
const internal = routes.filter((r) => r.state === 'internal').length
const deprecated = routes.filter((r) => r.state === 'deprecated').length
const needsReview = apps.filter((a) => a.routes.some((r) => r.state !== 'matched'))

function routeAdvice(appId: string, route: ObservedRoute) {
  if (route.state === 'internal') return 'Internal API. Repeat the rollback test after each server upgrade.'
  if (route.state === 'review' && appId === 'cyberark' && route.route.includes('/UserGroups/'))
    return 'Confirm that your PVWA version returns the group ID and complete membership list before deploying.'
  if (route.state === 'review' && appId === 'cortex-xdr')
    return 'Check the exact operation in your tenant’s API reference and confirm the required license.'
  if ('source' in route && route.source === 'tanium-xsoar')
    return 'Matched the Cortex XSOAR client for Tanium REST v2. Confirm support on your server.'
  if ('source' in route && route.source === 'darktrace-admin')
    return 'Darktrace’s integration uses a batch payload. Confirm that this appliance accepts individual entries.'
  if ('source' in route && route.source === 'cybereason-pack')
    return 'Matched the Cybereason integration for Cortex XSOAR.'
  if ('source' in route && route.source === 'jf-web') return 'Matched the JFrog Xray Terraform provider.'
  if ('source' in route && route.source === 'imperva-cli')
    return 'Legacy v1 operation found in the Imperva CLI. Confirm availability in your account.'
  return ''
}
const sources: Record<string, string> = report.sources
const count = (n: number) => n.toLocaleString('en-US')
const labels: Record<string, string> = {
  matched: 'Matched',
  review: 'Review',
  deprecated: 'Deprecated',
  internal: 'Internal API',
  unverified: 'Unverified',
}
const transportNames: Record<string, string> = {
  gmp: 'Greenbone Management Protocol',
  grpc: 'gRPC',
  database: 'Platform database',
  blocked: 'App-only access unavailable',
}
const transportLinks: Record<string, string> = {
  gmp: 'https://docs.greenbone.net/API/GMP/gmp-22.7.html',
  grpc: 'https://github.com/Velocidex/velociraptor/blob/v0.77.6/api/proto/api.proto',
  blocked:
    'https://learn.microsoft.com/en-us/graph/api/termsofusecontainer-list-agreements?view=graph-rest-1.0',
}
const field =
  'min-w-0 max-w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-content-primary'

export function EndpointReview({ appId }: { appId: string }) {
  const [open, setOpen] = useState(false)
  const [selection, setSelection] = useState(appId)
  const [pending, setPending] = useState(false)
  const panel = useId()
  const app = apps.find((a) => a.id === selection) ?? apps[0]
  const [configTypeId, setConfigTypeId] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const types = assurance.apps.find((item) => item.id === app.id)?.configs ?? []
  const [filter, setFilter] = useState('')
  const recorded = types.filter((t) => t.live)
  const groups = [
    { key: 'passed', label: 'Passed', items: recorded.filter((t) => t.live?.passed) },
    {
      key: 'blocked',
      label: 'License required',
      items: recorded.filter((t) => t.live && 'blocked' in t.live && t.live.blocked),
    },
    { key: 'incomplete', label: 'Incomplete', items: recorded.filter((t) => t.live && !t.live.passed) },
    { key: 'missing', label: 'No test recorded', items: types.filter((t) => !t.live) },
  ]
  const choices = groups.find((g) => g.key === filter)?.items ?? types
  const run = types.find((type) => type.id === configTypeId)?.live
  const target = JSON.stringify({ appId: app.id, configTypeId: configTypeId || undefined })
  const query = JSON.stringify({
    name: 'veltrix_get_endpoint_evidence',
    arguments: {
      appId: app.id,
      ...(pending
        ? { gap: 'unmatched_routes' }
        : filter === 'missing'
          ? { gap: 'no_vendor_test' }
          : { vendorResult: filter }),
      limit: 20,
    },
  })
  const next = needsReview.find((a) => a.name.localeCompare(app.name) > 0) ?? needsReview[0]
  const selected = app.routes.filter((r) => !configTypeId || r.configs.includes(configTypeId))
  const other = app.nonHttp.filter((entry) => !configTypeId || entry.configTypeId === configTypeId)
  const first = other[0]
  const visible = selected.filter((r) => !pending || r.state !== 'matched')
  return (
    <section
      aria-label="API endpoint review"
      className="min-w-0 rounded-xl border border-border bg-surface-raised"
    >
      <button
        type="button"
        className="flex w-full flex-wrap items-center gap-3 rounded-xl p-4 text-left hover:bg-surface-hover"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen(!open)}
      >
        <Network size={19} className="text-primary" aria-hidden />
        <span className="text-sm font-semibold">API endpoints</span>
        <span className="text-xs text-content-secondary">
          {count(matched)} of {count(routes.length)} matched · {count(unverified)} unverified
          {review > 0 && ' · ' + review + ' for review'}
          {internal > 0 && ' · ' + internal + ' internal'}
          {deprecated > 0 && ' · ' + deprecated + ' deprecated'}
        </span>
        <span className="ml-auto flex items-center gap-1 text-sm font-medium text-primary">
          {open ? 'Hide routes' : 'Review routes'}{' '}
          <ChevronDown size={16} className={open ? 'rotate-180' : ''} />
        </span>
      </button>
      <div hidden={!open} id={panel} className="space-y-3 border-t border-border p-4">
        {open && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Endpoint application"
                className={field}
                value={app.id}
                onChange={(e) => {
                  setSelection(e.target.value)
                  setFilter('')
                  setConfigTypeId('')
                  setCopyStatus('')
                }}
              >
                {apps.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Configuration type"
                className={field}
                value={configTypeId}
                onChange={(e) => {
                  setConfigTypeId(e.target.value)
                  setCopyStatus('')
                }}
              >
                {!filter && <option value="">All configuration types</option>}
                {choices.map((type) => (
                  <option key={type.id} value={type.id}>
                    {type.name}
                  </option>
                ))}
              </select>
              {(pending || selected.length > 0) && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={pending}
                    onChange={(e) => {
                      setPending(e.target.checked)
                      setFilter('')
                      setCopyStatus('')
                    }}
                  />
                  Only unmatched
                </label>
              )}
              <span className="ml-auto text-xs text-content-secondary">
                {selected.length ? (
                  <>
                    {app.traced} of {app.configs} configurations traced over HTTP · {visible.length}{' '}
                    {visible.length === 1 ? 'route' : 'routes'} shown
                  </>
                ) : first?.transport === 'blocked' ? (
                  'Authentication required'
                ) : first ? (
                  <>
                    {app.nonHttp.length} configurations use{' '}
                    {first.transport === 'gmp'
                      ? 'GMP'
                      : first.transport === 'grpc'
                        ? 'gRPC'
                        : 'the platform database'}
                  </>
                ) : (
                  'No trace available'
                )}
              </span>
            </div>
            {recorded.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-2 text-xs"
                role="group"
                aria-label="Vendor test filters"
              >
                <span className="mr-1 font-medium text-content-secondary">Vendor tests</span>
                {[{ key: '', label: 'All', items: types }, ...groups]
                  .filter(
                    (g) =>
                      g.items.length && (g.key !== 'incomplete' || g.items.length !== groups[1].items.length),
                  )
                  .map((g) => (
                    <button
                      type="button"
                      key={g.key}
                      aria-pressed={filter === g.key}
                      className={
                        filter === g.key
                          ? 'rounded-full border border-primary bg-primary/10 px-3 py-1.5 font-medium text-primary'
                          : 'rounded-full border border-border px-3 py-1.5 text-content-secondary hover:bg-surface-hover'
                      }
                      onClick={() => {
                        setFilter(g.key)
                        setConfigTypeId(g.key ? g.items[0].id : '')
                        setPending(false)
                        setCopyStatus('')
                      }}
                    >
                      {g.label} · {g.items.length}
                    </button>
                  ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-surface px-3 py-2 text-xs">
              <span className="font-medium text-content-secondary">API target</span>
              <code className="min-w-0 select-all break-all">{target}</code>
              <button
                type="button"
                className="ml-auto inline-flex items-center gap-1.5 rounded p-1 font-medium text-primary hover:underline"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(target)
                    setCopyStatus('Copied')
                  } catch {
                    setCopyStatus('Select the JSON to copy it manually.')
                  }
                }}
              >
                <Copy size={14} aria-hidden /> Copy JSON
              </button>
              <span role="status">{copyStatus}</span>
            </div>
            {((pending && next) || filter) && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
                {pending && next ? (
                  <>
                    <span className="text-content-secondary">
                      {needsReview.length} apps have unmatched routes
                    </span>
                    <button
                      type="button"
                      className="font-medium text-primary hover:underline"
                      onClick={() => {
                        setSelection(next.id)
                        setFilter('')
                        setConfigTypeId('')
                        setCopyStatus('')
                      }}
                    >
                      Next app · {next.name}
                    </button>
                  </>
                ) : (
                  <span className="text-content-secondary">
                    Showing {choices.findIndex((t) => t.id === configTypeId) + 1} of {choices.length} · Choose
                    a configuration above
                  </span>
                )}
                <button
                  type="button"
                  className="ml-auto inline-flex items-center gap-1.5 rounded p-1 font-medium text-primary hover:underline"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(query)
                      setCopyStatus('App query copied')
                    } catch {
                      setCopyStatus('Copy the MCP query below.')
                    }
                  }}
                >
                  <Copy size={14} aria-hidden /> Copy MCP query for {app.name}
                </button>
                {copyStatus === 'Copy the MCP query below.' && (
                  <code className="w-full select-all break-all">{query}</code>
                )}
              </div>
            )}
            {first && (
              <section
                aria-label="Configuration access"
                className="space-y-2 rounded-lg border border-border p-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={first.transport === 'blocked' ? 'font-semibold text-warning' : 'font-semibold'}
                  >
                    {transportNames[first.transport]}
                  </span>
                  {transportLinks[first.transport] && (
                    <a
                      className="ml-auto inline-flex items-center gap-1 text-xs text-primary hover:underline"
                      href={transportLinks[first.transport]}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Documentation <ExternalLink size={12} aria-hidden />
                    </a>
                  )}
                </div>
                <p className="text-xs leading-5 text-content-secondary">{first.detail}</p>
                <div className="max-h-48 divide-y divide-border overflow-y-auto">
                  {other.map((item) => (
                    <div
                      key={item.configTypeId}
                      className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                    >
                      <button
                        type="button"
                        disabled={!!configTypeId}
                        className="text-left font-medium text-primary enabled:hover:underline disabled:text-content-secondary"
                        onClick={() => {
                          setConfigTypeId(item.configTypeId)
                          setCopyStatus('')
                        }}
                      >
                        {types.find((type) => type.id === item.configTypeId)?.name ?? item.configTypeId}
                      </button>
                      <code className="break-all">{item.operation}</code>
                    </div>
                  ))}
                </div>
              </section>
            )}
            <ul
              key={target + String(pending)}
              hidden={!selected.length && !!other.length}
              className="max-h-56 divide-y divide-border overflow-y-auto rounded-lg border border-border"
              aria-label="Observed routes"
            >
              {visible.map((r) => {
                const advice = routeAdvice(app.id, r)
                const source = 'source' in r && r.source ? r.source : ''
                const href =
                  source === 'imperva-cli'
                    ? 'https://github.com/imperva/incapsula-cli/blob/HEAD/cwafcli/' +
                      (r.route.includes('/dataCenters/') ? 'Sites/dataCenters.py' : 'Rules/rules.py')
                    : sources[source]
                return (
                  <li key={r.route} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2 text-xs">
                    <code className="min-w-0 flex-1 basis-60 break-all">{r.route}</code>
                    <span
                      className={
                        r.state === 'matched'
                          ? 'text-success'
                          : r.state === 'unverified'
                            ? 'text-content-secondary'
                            : 'text-warning'
                      }
                    >
                      {labels[r.state]}
                    </span>
                    {href?.startsWith('https://') && (
                      <a
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                        href={href}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={'Reference for ' + r.route}
                      >
                        Reference <ExternalLink size={12} />
                      </a>
                    )}
                    {advice && <span className="w-full leading-5 text-content-secondary">{advice}</span>}
                  </li>
                )
              })}
              {!visible.length && (selected.length > 0 || !other.length) && (
                <li className="p-3 text-sm text-content-secondary">
                  {selected.length
                    ? 'All observed routes matched.'
                    : 'No HTTP routes observed for this selection.'}
                </li>
              )}
            </ul>
            {configTypeId && (
              <section
                aria-label="Recorded vendor test"
                className="space-y-2 rounded-lg border border-border bg-surface p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-semibold">Recorded vendor test</h3>
                  <span
                    className={
                      run ? (run.passed ? 'text-success' : 'text-warning') : 'text-content-secondary'
                    }
                  >
                    {run
                      ? run.passed
                        ? 'Passed'
                        : 'blocked' in run && run.blocked
                          ? 'License required'
                          : 'Incomplete'
                      : 'No test recorded'}
                  </span>
                </div>
                {run && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-content-secondary">
                    <span>{run.version}</span>
                    <time dateTime={run.recorded}>{new Date(run.recorded).toLocaleString()}</time>
                  </div>
                )}
                {run && run.steps.length > 0 && (
                  <ol className="flex flex-wrap gap-1.5">
                    {run.steps.map((step, index) => (
                      <li key={index} className="rounded-md border border-border bg-surface-raised px-2 py-1">
                        {index + 1}. {step}
                      </li>
                    ))}
                  </ol>
                )}
                <p className="leading-5 text-content-secondary">
                  {run ? 'This result is from a previous configuration test. ' : ''}
                  This view does not contact your tenant.
                </p>
              </section>
            )}
            {selected.length > 0 && (
              <p className="text-xs leading-5 text-content-secondary">
                Offline requests use example IDs. Matches compare the method and path with published API
                references and integration code.
                {!configTypeId && ' Select a configuration to see its recorded vendor test.'}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  )
}
