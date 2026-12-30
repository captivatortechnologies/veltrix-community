import { useEffect, useState } from 'react'
import { CheckCircle2, Clock3, MessageSquare, RefreshCw } from 'lucide-react'
import { configurationCanvasApi, type ApprovalStatus } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import { control } from './useDeploymentHistory'

interface Props {
  canvasId: string
  onReview?: () => void
  onRequest?: () => void
}

export function ApprovalOverview({ canvasId, onReview, onRequest }: Props) {
  const [data, setData] = useState<ApprovalStatus>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    configurationCanvasApi.getApprovals(canvasId)
      .then(result => { if (current) setData(result) })
      .catch(() => { if (current) setError(true) })
    return () => { current = false }
  }, [canvasId, attempt])
  function refresh() {
    setError(false)
    setData(undefined)
    setAttempt(value => value + 1)
  }
  if (error) return <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
    Could not load approvals. <button type="button" onClick={refresh} className={control}>Retry</button>
  </div>
  if (!data) return <p role="status">Loading approvals…</p>
  const { approvals, summary } = data
  const description = approvals.find(entry => entry.submissionComment)?.submissionComment
  return (
    <div className="space-y-4 text-sm text-content-primary [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Approval progress</h3>
        <button type="button" className={control} onClick={refresh}><RefreshCw size={14} className="mr-2 inline" aria-hidden />Refresh</button>
      </div>
      {summary.total ? (
        <>
          <div className="space-y-3 rounded-xl border border-border bg-surface p-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <strong>{summary.approved} of {summary.total} approved</strong>
              <span className="text-content-secondary">{summary.pending} pending</span>
              {summary.rejected > 0 && <span className="text-danger">{summary.rejected} requested changes</span>}
            </div>
            <div className="flex h-2 overflow-hidden rounded-full bg-border" aria-hidden>
              <div className="bg-success" style={{ width: summary.approved / summary.total * 100 + '%' }} />
              <div className="bg-danger" style={{ width: summary.rejected / summary.total * 100 + '%' }} />
            </div>
            {description && <p className="whitespace-pre-wrap text-content-secondary">{description}</p>}
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border">
            {approvals.map(entry => {
              const pending = entry.status === 'PENDING'
              const approved = entry.status === 'APPROVED'
              const Icon = pending ? Clock3 : approved ? CheckCircle2 : MessageSquare
              return (
                <li key={entry.id} className="space-y-1.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">{entry.approver?.name || entry.approver?.email || 'Former reviewer'}</span>
                    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${pending ? 'text-content-secondary' : approved ? 'text-success' : 'text-danger'}`}>
                      <Icon size={15} aria-hidden />{pending ? 'Pending' : approved ? 'Approved' : 'Changes requested'}
                    </span>
                  </div>
                  <p className="text-xs text-content-secondary">{entry.environments?.map(env => env.name).join(', ') || 'No environment recorded'} · {entry.respondedAt ? 'Responded' : 'Requested'} {new Date(entry.respondedAt || entry.createdAt).toLocaleString()}</p>
                  {entry.comment && <p className="whitespace-pre-wrap">{entry.comment}</p>}
                </li>
              )
            })}
          </ul>
        </>
      ) : <p>No reviewers assigned yet.</p>}
      <div className="flex flex-wrap gap-2">
        {onRequest && data.canvasStatus === 'DRAFT' && <button type="button" className={control} onClick={onRequest}>Request approval</button>}
        {onReview && <button type="button" className={control} onClick={onReview}>Open reviews and comments</button>}
      </div>
    </div>
  )
}
