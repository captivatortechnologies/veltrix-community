import { Activity, CheckCircle2, CircleAlert, Radio } from 'lucide-react'
import type { CollectorRuntime, CollectorCheck } from '../../services/sandboxApi'

export function CollectorStatus({ runtime, checks, total, inspect }: {
  runtime: CollectorRuntime | null
  checks?: CollectorCheck[] | null
  total: number
  inspect: () => void
}) {
  if (!runtime) return <p className="text-sm text-content-secondary">Collector diagnostics unavailable. Retrying in one minute.</p>
  const { broker, lab } = runtime
  if (broker.state === 'off' && !lab.length && !runtime.readiness) return null
  const fresh = (at: string) => Date.now() - Date.parse(at) < 125000
  const matched = lab.filter((c) => fresh(c.at) && c.state === 'matched').length
  const status = broker.state === 'confirmed' && (!broker.at || !fresh(broker.at)) ? 'stale' : broker.state
  const description = { confirmed: 'Confirmed', starting: 'Connecting', unavailable: 'Unavailable', stale: 'Stale', off: 'Off' }
  const confirmed = status === 'confirmed'
  const Badge = confirmed ? CheckCircle2 : CircleAlert
  const changed = lab.filter((c) => c.state === 'changed' && fresh(c.at)).length
  return (
    <section className="rounded-xl border border-border bg-surface-raised px-4 py-3" aria-label="Collector diagnostics">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 text-sm font-semibold"><Activity size={17} /> Collector activity</div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium">
          <span className="inline-flex items-center gap-1.5">
            <Badge size={15} className={confirmed ? 'text-success' : 'text-warning'} />
            RabbitMQ · {description[status]}
          </span>
          {!!lab.length && (
            <span className="inline-flex items-center gap-1.5">
              <Radio size={16} className={matched === total ? 'text-success' : 'text-warning'} />
              Lab feeds · {matched}/{total} matched{changed ? ' · ' + changed + ' changed' : ''}
            </span>
          )}
          <button className="min-h-8 rounded-lg border border-border px-3 hover:bg-surface-hover" onClick={inspect}>
            {checks ? checks.length + '/' + total + ' types checked in workspace' : 'View collectors'} →
          </button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap justify-between gap-1 text-xs leading-5 text-content-secondary">
        <span>
          {!!lab.length && 'Synthetic HTTPS feeds run every minute. They cannot resolve workspace incidents.'}
          {!lab.length && 'RabbitMQ confirms event delivery to the broker. Workspace checks run on the drift schedule.'}
        </span>
        {broker.at && <span>{confirmed ? 'Broker confirmed' : 'Last attempt'} at {new Date(broker.at).toLocaleTimeString()}</span>}
      </div>
    </section>
  )
}
