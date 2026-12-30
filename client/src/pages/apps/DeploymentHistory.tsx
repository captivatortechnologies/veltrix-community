import type { ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas'
import { Promote } from './overview/PlanControls'
import { RunSignals } from './RunSignals'
import { useState } from 'react'
import { CheckCircle2, Clock3, RefreshCw, RotateCcw, XCircle } from 'lucide-react'
import { control, useDeploymentHistory } from './useDeploymentHistory'
import { deploymentTime, environmentName, rollbackChoices } from './rollbackTargets'

export function DeploymentHistory({ canvasId, onReview, promotionConfig }: { canvasId: string; promotionConfig?: ConfigurationCanvasListItem; onReview?: (id: string) => void }) {
  const { rows, state, reload, live, stale } = useDeploymentHistory(canvasId, true)
  const [promotion, setPromotion] = useState('')
  const savedTags = promotionConfig?.tags?.map(t => t.tag) ?? []
  const [environment, setEnvironment] = useState('')
  const [status, setStatus] = useState('')
  const environments = new Map(rows.filter(row => row.environmentId).map(row => [row.environmentId, environmentName(row)]))
  const latest = new Map<string, string>()
  for (const row of rows) {
    if (row.environmentId && !latest.has(row.environmentId)) latest.set(row.environmentId, row.id)
  }
  const scoped = rows.filter(row => !environment || row.environmentId === environment)
  const views = [
    { id: 'attention', label: 'Needs attention', states: ['FAILED', 'PAUSED'] },
    { id: 'running', label: 'In progress', states: ['QUEUED', 'IN_PROGRESS', 'HEALTH_CHECKING'] },
    { id: 'rollback', label: 'Rollback records', states: ['ROLLING_BACK', 'ROLLED_BACK'] },
  ]
  const view = views.find(item => item.id === status)
  const matches = scoped.filter(row => !status || (view ? view.states.includes(row.status) : row.status === status))
  const targets = new Set(rollbackChoices(rows).map(row => row.id))
  const statuses = Array.from(new Set(rows.map(row => row.status)))
  return (
    <div className="space-y-4 text-sm text-content-primary [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">Deployment history</h3>
          <p className="text-xs text-content-secondary">{live ? 'Updating every 10 seconds while runs are active' : 'Up to 100 recent runs, newest first'}</p>
        </div>
        <button type="button" disabled={state === 'loading'} onClick={reload} className={control}>
          <RefreshCw className="mr-2 inline" size={15} aria-hidden />{state === 'failed' ? 'Retry' : 'Refresh'}
        </button>
      </div>
      {stale && state === 'ready' && <p role="alert" className="rounded-lg bg-warning-subtle p-3 text-warning-subtle-foreground">Updates stopped. Showing the last available runs. Refresh before choosing a rollback.</p>}
      {state === 'loading' ? <p role="status">Loading deployment history…</p>
        : state === 'failed' ? <p role="alert">Deployment history is unavailable. Try again.</p>
        : !rows.length ? <p>No deployments recorded for this configuration.</p> : <>
          <div className="grid grid-cols-3 gap-2" role="group" aria-label="Filter runs by outcome">
            {views.map(item => (
              <button type="button" key={item.id} aria-pressed={item.id === status}
                onClick={() => setStatus(item.id === status ? '' : item.id)}
                className="flex min-w-0 flex-col items-start justify-between gap-1 rounded-xl border border-border bg-surface-raised p-2 text-left hover:bg-surface-hover aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground sm:p-3">
                <span className="text-xs font-medium">{item.label}</span>
                <span className="text-xl font-semibold tabular-nums">{scoped.filter(row => item.states.includes(row.status)).length}</span>
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select className={control} aria-label="Deployment environment" value={environment} onChange={event => setEnvironment(event.target.value)}>
              <option value="">All environments</option>
              {Array.from(environments, ([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <select className={control} aria-label="Deployment result" value={status} onChange={event => setStatus(event.target.value)}>
              <option value="">All results</option>
              {view && <option value={view.id}>{view.label}</option>}
              {statuses.map(value => <option key={value} value={value}>{value.replace(/_/g, ' ').toLowerCase()}</option>)}
            </select>
            <span role="status" className="text-xs text-content-secondary">{matches.length} of {rows.length} runs</span>
            {(environment || status) && <button type="button" className="min-h-10 underline" onClick={() => { setStatus(''); setEnvironment('') }}>Reset</button>}
          </div>
          {view?.id === 'rollback' && <p className="text-xs text-content-secondary">Manual rollback records include the original deployment and the run that reversed it. Automatic recovery updates the original run.</p>}
          {!matches.length && <p>No deployments match these filters.</p>}
          <ol className="divide-y divide-border rounded-xl border border-border">
            {matches.map(row => {
              const ok = row.status === 'SUCCEEDED'
              const failed = row.status === 'FAILED'
              const reverted = row.status === 'ROLLED_BACK'
              const Icon = ok ? CheckCircle2 : failed ? XCircle : reverted ? RotateCcw : Clock3
              return (
                <li key={row.id} className="flex items-start gap-3 px-3 py-4 sm:px-4">
                  <Icon size={19} aria-hidden className={`mt-0.5 shrink-0 ${ok ? 'text-success' : failed ? 'text-danger' : 'text-content-secondary'}`} />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <strong className="font-semibold">{environmentName(row)}</strong>
                      <span className={`rounded-md px-2 py-1 text-xs font-medium capitalize ${reverted ? 'bg-warning-subtle text-warning-subtle-foreground' : ok ? 'bg-success-subtle text-success-subtle-foreground' : failed ? 'bg-danger-subtle text-danger-subtle-foreground' : 'bg-surface'}`}>{row.status.replace(/_/g, ' ').toLowerCase()}</span>
                      <span className="text-xs text-content-secondary sm:ml-auto">{deploymentTime(row)}</span>
                    </div>
                    <p className="text-xs text-content-secondary">{[row.triggeredBy?.name || row.triggeredBy?.email, row.strategy?.toLowerCase().replace(/_/g, ' ')].filter(Boolean).join(' · ')}</p>
                    <RunSignals row={row} latest={!stale && !!row.environmentId && latest.get(row.environmentId) === row.id} />
                    <details>
                      <summary className="cursor-pointer py-1 text-xs text-content-secondary">Run <code>{row.id.slice(0, 8)}</code></summary>
                      <p className="mt-1 select-all font-mono text-xs">{row.id}</p>
                      {row.completedAt && <p className="mt-1 text-xs text-content-secondary">Finished {new Date(row.completedAt).toLocaleString()}</p>}
                    </details>
                    {row.error && <p className="rounded-lg bg-danger-subtle p-2 text-sm text-danger-subtle-foreground">{row.error}</p>}
                    {!stale && ok && row.environmentId && latest.get(row.environmentId) === row.id &&
                      promotionConfig?.status === 'DEPLOYED' && savedTags.length > 1 &&
                      savedTags.some(t => t.id === row.environmentId) && (
                      <div>
                        <button className={control} type="button" aria-expanded={promotion === row.id}
                          onClick={() => setPromotion(promotion === row.id ? '' : row.id)}>
                          {promotion === row.id ? 'Close promotion' : 'Review promotion'}
                        </button>
                        {promotion === row.id && <Promote key={row.id} env={row.environmentId} tags={savedTags}
                          node={{ ...promotionConfig, type: promotionConfig.entityType, deploymentId: row.id }} />}
                      </div>
                    )}
                    {!stale && onReview && targets.has(row.id) && (
                      <button type="button" className={control} onClick={() => onReview(row.id)}>
                        <RotateCcw className="mr-2 inline" size={14} aria-hidden />Review rollback
                      </button>
                    )}
                    {ok && !row.creationRollback && !row.canRemoveCreatedGroups && !row.canRemoveCreatedLinks && row.previousDeploymentId === null && <p className="text-xs text-content-secondary">No earlier deployment to restore.</p>}
                  </div>
                </li>
              )
            })}
          </ol>
        </>}
    </div>
  )
}
