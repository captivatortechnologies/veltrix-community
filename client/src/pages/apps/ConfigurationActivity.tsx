import { useEffect, useState } from 'react'
import { configurationCanvasApi, type ConfigurationCanvasHistoryEntry, type ApprovalStatus } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import type { DriftRecord } from '@/components/shared/Pipeline/api/pipelineApi'
import { useDeploymentHistory } from './useDeploymentHistory'
import { environmentName } from './rollbackTargets'

type Event = { date: string; title: string; detail: string }
const actions: Record<string, string> = {
  CREATED: 'Configuration created', UPDATED: 'Configuration edited', APPROVED: 'Configuration approved',
  REJECTED: 'Changes requested', REVERTED: 'Rollback requested', DEPLOYED: 'Deployment requested',
}
export function ConfigurationActivity({ id, drift, driftError }: { id: string; drift: DriftRecord[]; driftError: boolean }) {
  const deployments = useDeploymentHistory(id, true)
  const [data, setData] = useState<{ history?: ConfigurationCanvasHistoryEntry[]; approvals?: ApprovalStatus }>()
  useEffect(() => {
    let active = true
    Promise.allSettled([configurationCanvasApi.getHistory(id), configurationCanvasApi.getApprovals(id)]).then(([h, a]) => {
      if (active) setData({
        history: h.status === 'fulfilled' ? h.value : undefined,
        approvals: a.status === 'fulfilled' ? a.value : undefined,
      })
    })
    return () => { active = false }
  }, [id])
  const events: Event[] = []
  for (const h of data?.history ?? []) {
    events.push({ date: h.createdAt, title: h.submitted ? 'Submitted for approval' : actions[h.action] ?? h.action.toLowerCase().replace(/_/g, ' '),
      detail: ['v' + h.version, h.user?.name, h.independentReview && 'Independent review'].filter(Boolean).join(' · ') })
  }
  for (const approval of data?.approvals?.approvals ?? []) {
    if (approval.respondedAt) events.push({ date: approval.respondedAt, title: approval.status === 'APPROVED' ? 'Reviewer approved' : 'Reviewer requested changes',
      detail: approval.approver?.name ?? 'Reviewer' })
  }
  const reverted = new Set(deployments.rows.filter(row => row.status === 'ROLLED_BACK').map(row => row.previousDeploymentId))
  for (const run of deployments.rows) {
    const date = run.completedAt || run.startedAt
    if (date) events.push({ date, title: reverted.has(run.id) ? 'Deployment completed · later rolled back' : 'Deployment ' + run.status.replace(/_/g, ' ').toLowerCase(),
      detail: [environmentName(run), run.healthScore != null && 'Health ' + run.healthScore + '/100'].filter(Boolean).join(' · ') })
  }
  for (const record of drift) {
    const target = record.environment?.name || 'Environment'
    events.push({ date: record.detectedAt, title: 'Drift detected', detail: target + ' · ' + record.diffs.length + (record.diffs.length === 1 ? ' difference' : ' differences') })
    if (record.resolvedAt) events.push({ date: record.resolvedAt, title: record.resolvedAction === 'rolled_back' ? 'Drift closed after rollback' : 'Drift resolved', detail: target })
  }
  const missing = [!data?.history && 'versions', !data?.approvals && 'reviewers', (deployments.state === 'failed' || deployments.stale) && 'deployments', driftError && 'drift'].filter(Boolean)
  return <section className="space-y-3 text-sm text-content-primary">
    <h3 className="font-semibold">Recent activity</h3>
    {!data || deployments.state === 'loading' ? <p role="status">Loading activity…</p>
      : !!missing.length && <p role="alert">Unavailable activity for {missing.join(', ')}.</p>}
    <ol className="ml-1 border-l border-border">
      {events.sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).map((event, i) => (
        <li key={i} className="relative flex flex-wrap justify-between gap-2 pb-4 pl-4">
          <span className="absolute -left-1 top-1.5 h-2 w-2 rounded-full bg-content-secondary" />
          <div><p className="font-medium">{event.title}</p><p className="text-xs text-content-secondary">{event.detail}</p></div>
          <time dateTime={event.date} className="text-xs text-content-secondary">{new Date(event.date).toLocaleString()}</time>
        </li>
      ))}
    </ol>
    {data && !missing.length && !events.length && <p>No activity recorded yet.</p>}
  </section>
}
