import { Activity, ArrowUpRight } from 'lucide-react'
import type { CanvasDeployment } from './appConfigResources'

export function HealthScore({ score }: { score?: number | null }) {
  const known = typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 100
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium tabular-nums ${
      !known ? 'bg-surface text-content-secondary' : score >= 80 ? 'bg-success-subtle text-success-subtle-foreground'
        : score >= 50 ? 'bg-warning-subtle text-warning-subtle-foreground' : 'bg-danger-subtle text-danger-subtle-foreground'
    }`}>
      <Activity size={14} aria-hidden />
      {known ? 'Health ' + Math.round(score * 10) / 10 + '%' : 'Health unavailable'}
    </span>
  )
}

const guidance: Record<string,string> = {
  PAUSED: 'Review completed steps before resuming. Some steps may run again.',
  FAILED: 'Check the logs and target state before retrying.',
  ROLLING_BACK: 'Restoring the previous version. Wait for the rollback result.',
  ROLLED_BACK: 'Check for drift to verify the restored configuration.',
  HEALTH_CHECKING: 'Waiting for target health checks to finish.',
}

export function RunSignals({ row, latest }: { row: CanvasDeployment; latest: boolean }) {
  const recoverable = row.status === 'FAILED' || row.status === 'PAUSED'
  const elapsed = row.startedAt && row.completedAt ? Date.parse(row.completedAt) - Date.parse(row.startedAt) : NaN
  const seconds = Math.floor(elapsed / 1000)
  const duration = seconds < 1 ? 'Under 1s' : seconds < 60 ? seconds + 's' : Math.floor(seconds / 60) + 'm ' + seconds % 60 + 's'
  return <>
    <div className="flex flex-wrap items-center gap-2 text-xs text-content-secondary">
      <HealthScore score={row.healthScore} />
      {Number.isFinite(elapsed) && elapsed >= 0 && <span>Duration {duration}</span>}
      <a href={'/pipeline?deploymentId=' + encodeURIComponent(row.id)}
        className="inline-flex min-h-10 items-center gap-1 rounded-md px-2 font-medium text-content-primary underline underline-offset-4 hover:bg-surface-hover sm:ml-auto">
        {recoverable && latest ? 'Review recovery' : 'View run'} <ArrowUpRight size={14} aria-hidden />
      </a>
    </div>
    {latest && guidance[row.status] && <p className="text-xs leading-5 text-content-secondary">{guidance[row.status]}</p>}
  </>
}
