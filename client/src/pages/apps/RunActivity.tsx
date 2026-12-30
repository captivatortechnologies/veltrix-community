import { HealthScore } from './RunSignals'
import { useState } from 'react'
import { CheckCircle2, CircleAlert, Clock3, X } from 'lucide-react'
import { Spinner } from '@/components/shared/Spinner'
import { Modal } from '@/components/shared/Modal/Modal'
import { DeploymentHistory } from './DeploymentHistory'
import type { Activity } from './useRunActivity'

function RunCard({ run, dismiss }: { run: Activity; dismiss: () => void }) {
  const [open, setOpen] = useState(false)
  const status = run.result?.status
  const success = status === 'SUCCEEDED' || (run.action === 'Rollback' && status === 'ROLLED_BACK')
  const issue = status === 'FAILED' || (status === 'ROLLED_BACK' && !success)
  const Icon = success ? CheckCircle2 : issue ? CircleAlert : run.watching && status !== 'PAUSED' ? null : Clock3
  const label = success ? 'Complete' : status ? status.replace(/_/g, ' ').toLowerCase() : 'Submitted'
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-raised p-4 text-sm text-content-primary [overflow-wrap:anywhere]">
      <div role="status" className="flex min-w-0 flex-1 basis-60 items-start gap-3">
        {Icon ? <Icon aria-hidden size={20} className={`mt-0.5 shrink-0 ${success ? 'text-success' : issue ? 'text-danger' : 'text-primary'}`} />
          : <Spinner size="sm" />}
        <div className="min-w-0">
          <p className="font-semibold">{run.action} · <span className="inline-block first-letter:uppercase">{label}</span></p>
          <p className="mt-1">{run.name} · {run.environment}</p>
          <p className="mt-1 text-xs text-content-secondary">Run <code>{run.id.slice(0, 8)}</code>
            {run.stale ? (run.watching ? ' · Connection interrupted. Retrying…' : ' · Latest status unavailable. Check history.')
              : run.watching ? ' · Updating automatically' : !success && !issue ? ' · Tracking ended. Check history for updates.' : ''}
          </p>
          {run.result?.healthScore != null && <div className="mt-2"><HealthScore score={run.result.healthScore} /></div>}
          {run.result?.error && <p className="mt-1 text-danger">{run.result.error}</p>}
        </div>
      </div>
      <div className="ml-auto flex gap-2">
        <button type="button" className="min-h-10 rounded-lg border border-border px-3 font-medium hover:bg-surface-hover" onClick={() => setOpen(true)}>View history</button>
        <button type="button" className="rounded-lg p-2.5 hover:bg-surface-hover" aria-label={'Dismiss update for ' + run.name} onClick={dismiss}><X size={18} aria-hidden /></button>
      </div>
      {open && <Modal isOpen onClose={() => setOpen(false)} title={run.name} subtitle={run.environment} size="lg">
        <DeploymentHistory canvasId={run.canvasId} />
      </Modal>}
    </div>
  )
}

export function RunActivity({ runs, dismiss }: { runs: Activity[]; dismiss: (id: string) => void }) {
  return runs.length ? <section aria-label="Recent runs" className="space-y-2">
    {runs.map(run => <RunCard key={run.id} run={run} dismiss={() => dismiss(run.id)} />)}
  </section> : null
}
