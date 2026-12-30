import type { CollectorCheck } from '../../services/sandboxApi'
import { useState } from 'react'
import { CalendarClock, CheckCircle2, Download, FileJson2 } from 'lucide-react'
import { comparisons } from './compareSnapshots'
import { SnapshotComparison } from './SnapshotComparison'

export function ExportChecks({
  configKey,
  tested,
  checks,
  lab,
}: {
  configKey: string
  tested: boolean
  lab?: Pick<CollectorCheck, 'state' | 'at'>
  checks?: CollectorCheck[] | null
}) {
  const [manual, setManual] = useState(false)
  const isEntra = configKey === 'microsoft-entra-id/terms-of-use-agreements'
  const isSoc = configKey === 'security-onion/soc-users'
  const [feedSelected, setFeedSelected] = useState(false)
  const graph = isEntra && !feedSelected
  const soc = isSoc && !feedSelected
  const source = graph ? 'graph' : soc ? 'soc' : 'feed'
  const rule = comparisons[configKey]
  if (!rule) return null
  const [appId, configTypeId] = configKey.split('/')
  const scope = {
    appId,
    configTypeId,
    customerId: '<tenant>',
    environmentId: '<environment>',
    canvasId: '<canvas>',
    componentId: '<component>',
    targetHostname: '<target hostname>',
  }
  const observedAt = '<UTC timestamp ending in Z>'
  const complete = false
  const template = JSON.stringify(
    { ...scope, deploymentId: '<successful deployment>', observedAt, complete, rows: [rule.example] },
    null,
    2,
  )
  const sample = rule.example
  const examples: Record<string, object> = {
    'soc-users': { email: sample.email, enabled: true },
    'firewall-access': { group: sample.group, host: sample.host, included: true },
    'zeek-config': { logType: sample.logType, enabled: true },
    'suricata-rules': { sid: sample.sid, enabled: true },
    'hash-exceptions': { sha256: sample.hash, allowlisted: false, blocklisted: true },
    'terms-of-use-agreements': {
      displayName: sample.name,
      isViewingBeforeAcceptanceRequired: true,
      isPerDeviceAcceptanceRequired: false,
    },
  }
  const profile = JSON.stringify(
    {
      ...scope,
      source,
      auth: 'bearer',
      ...(source === 'feed' && { url: 'https://collector.example.invalid/' + configKey }),
    },
    null,
    2,
  )
  const feed = JSON.stringify({ ...scope, observedAt, complete, items: [examples[configTypeId]] }, null, 2)
  const latest = checks?.find((check) => check.key === configKey)
  const status = latest
    ? { failed: 'Check failed', changed: 'Drift detected', matched: 'Matched' }[latest.state]
    : checks === null
      ? 'Status unavailable'
      : checks === undefined
        ? 'Offline preview'
        : 'No checks recorded'
  const sourceName = {
    feed: 'HTTPS feed',
    graph: 'Microsoft Graph',
    soc: 'Security Onion Connect',
    file: 'File import',
    unknown: 'Source unavailable',
  }
  return (
    <section className="space-y-4" aria-label="Drift verification">
      <div className="flex gap-1 rounded-lg bg-surface p-1">
        {(['Scheduled checks', 'Compare manually'] as const).map((label, i) => {
          const Icon = i ? FileJson2 : CalendarClock
          return (
            <button
              key={label}
              type="button"
              aria-pressed={manual === !!i}
              onClick={() => setManual(!!i)}
              className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-md border border-transparent px-1 text-xs font-semibold text-content-secondary hover:text-content-primary aria-pressed:border-border aria-pressed:bg-surface-raised aria-pressed:text-content-primary aria-pressed:shadow-sm"
            >
              <Icon size={15} className="shrink-0" />
              {label}
            </button>
          )
        })}
      </div>
      <div hidden={manual} className="space-y-3">
        {lab && (
          <div className="rounded-lg bg-surface px-3 py-2 text-xs leading-5">
            <strong>
              Synthetic feed ·{' '}
              {Date.now() - Date.parse(lab.at) >= 125000
                ? 'Stale'
                : { changed: 'Drift detected', matched: 'Matched', failed: 'Check failed' }[lab.state]}
            </strong>
            <div className="text-content-secondary">
              Last read attempt at {new Date(lab.at).toLocaleTimeString()}
            </div>
          </div>
        )}
        <div className="rounded-lg border border-border p-3 space-y-2" aria-label="Latest collector result">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold">Latest target check</h3>
            <span
              className={
                'text-xs font-medium ' +
                (latest?.state === 'matched'
                  ? 'text-success'
                  : latest
                    ? 'text-warning'
                    : 'text-content-secondary')
              }
            >
              {status}
            </span>
          </div>
          <p className="text-xs leading-5 text-content-secondary">
            {latest
              ? sourceName[latest.source] + ' · ' + new Date(latest.at).toLocaleString()
              : checks === undefined
                ? 'Open a connected workspace to see the latest result.'
                : checks === null
                  ? 'Unable to load the latest check for this workspace.'
                  : 'The first result will appear after the worker checks a configured target.'}
          </p>
          {latest?.state === 'failed' && (
            <p className="text-xs leading-5">
              Review the worker profile and source access. Failed checks leave incidents open.
            </p>
          )}
        </div>
        <div>
          <h3 className="font-semibold">Automatic drift collection</h3>
          {(isEntra || isSoc) && (
            <label className="mt-2 flex items-center justify-between gap-2 text-xs">
              Read from
              <select
                value={source}
                onChange={(e) => setFeedSelected(e.target.value === 'feed')}
                className="rounded-lg border border-border bg-surface px-2 py-2"
              >
                {isSoc ? (
                  <option value="soc">Security Onion Connect</option>
                ) : (
                  <option value="graph">Microsoft Graph</option>
                )}
                <option value="feed">HTTPS feed</option>
              </select>
            </label>
          )}
          <p className="mt-1 text-xs leading-5 text-content-secondary">
            {graph
              ? 'The worker reads agreements with delegated Graph access. It compares the two acceptance flags.'
              : soc
                ? 'The worker reads login status from the deployed SOC over HTTPS. An empty list or missing user leaves the check unverified.'
                : 'The worker reads a trusted HTTPS feed on each scheduled check. Your integration supplies the vendor values.'}
          </p>
        </div>
        <dl className="divide-y divide-border rounded-lg border border-border px-3 text-xs">
          {[
            ...(soc
              ? [
                  ['Request', 'GET /connect/users'],
                  ['Required scope', 'users/read'],
                ]
              : []),
            ['Match by', rule.identity.join(' + ')],
            ['Compare', rule.fields.join(', ')],
            ['Maximum age', '15 minutes'],
          ].map(([name, value]) => (
            <div key={name} className="flex justify-between gap-3 py-2.5">
              <dt className="shrink-0 text-content-secondary">{name}</dt>
              <dd className="text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {tested && (
          <div className="flex items-start gap-2 rounded-lg bg-success-subtle p-3 text-xs leading-5 text-success-subtle-foreground">
            <CheckCircle2 className="mt-0.5 shrink-0" size={15} />
            <div>
              <strong>Queue simulation passed</strong>
              <p>Two authenticated reads from a local test feed detected a change and verified the repair.</p>
            </div>
          </div>
        )}
        <details>
          <summary className="cursor-pointer text-xs font-semibold">Connect the collector</summary>
          <ol className="my-3 list-decimal space-y-2 break-words pl-4 text-xs leading-5 text-content-secondary">
            <li>
              Set <code>VELTRIX_DRIFT_COLLECTOR_DIR</code> on the worker. Keep profiles outside uploads and
              give the worker read access only.
            </li>
            <li>
              Fill in the target identifiers in the profile. Save it as{' '}
              <code>{'<customerId>.<environmentId>.<canvasId>.<componentId>.json'}</code>.
            </li>
            <li>
              {graph
                ? 'Provide a rotating delegated Agreement.Read.All token for this tenant.'
                : soc
                  ? 'Use the SOC hostname on port 443 with a trusted certificate and a rotating Connect bearer token scoped to users/read.'
                  : 'Set the feed URL and supply a read-only bearer token.'}{' '}
              Keep the token in a separate file with the same name ending in <code>.token</code> instead of{' '}
              <code>.json</code>.
            </li>
          </ol>
          {source === 'feed' && (
            <>
              <h4 className="text-xs font-medium">Feed response example</h4>
              <p className="my-2 text-xs leading-5 text-content-secondary">
                Set complete to true only after reading every managed item. Keep the observation time from the
                source.
              </p>
              <pre className="max-h-52 overflow-y-auto whitespace-pre-wrap break-all rounded-lg bg-surface p-3 text-xs">
                {feed}
              </pre>
            </>
          )}
        </details>
        <a
          download={appId + '-' + configTypeId + '.collector.json'}
          href={'data:application/json;charset=utf-8,' + encodeURIComponent(profile)}
          className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-content-primary px-3 text-xs font-semibold text-surface-raised hover:opacity-90"
        >
          <Download size={15} />
          Download collector profile
        </a>
        <details>
          <summary className="cursor-pointer text-xs font-semibold">Use a file import</summary>
          <ol className="my-3 list-decimal space-y-2 pl-4 text-xs leading-5 text-content-secondary">
            <li>
              Set <code>VELTRIX_DRIFT_EXPORT_DIR</code> to an absolute directory the worker can read. Only the
              collector should have write access.
            </li>
            <li>
              Collect vendor values after deployment and after the last check. Include every managed identity
              and set <code>complete</code> to true only after a successful read.
            </li>
            <li>
              Publish <code>{'<deploymentId>.<componentId>.json'}</code> by atomic rename. Stale or incomplete
              files leave incidents open.
            </li>
          </ol>
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap break-all rounded-lg bg-surface p-3 text-xs">
            {template}
          </pre>
          <a
            download={appId + '-' + configTypeId + '.template.json'}
            href={'data:application/json;charset=utf-8,' + encodeURIComponent(template)}
            className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-border-strong px-3 text-xs font-semibold hover:bg-surface-hover"
          >
            <Download size={15} />
            Download export template
          </a>
        </details>
      </div>
      <div hidden={!manual}>
        <SnapshotComparison configKey={configKey} />
      </div>
    </section>
  )
}
