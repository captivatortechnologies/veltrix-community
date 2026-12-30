import { useState, type ReactNode } from 'react'
import { pipelineApi, type DriftRecord } from '@/components/shared/Pipeline'
import { useDeploymentHistory, control } from './useDeploymentHistory'

/** A first-run removal leaves no deployed baseline to correct or re-check. */
export function RemovedGroupDrift({ id, records, canWrite, refresh, children }: {
  id: string; records: DriftRecord[]; canWrite: boolean; refresh: () => Promise<void>; children: ReactNode
}) {
  const { rows, state } = useDeploymentHistory(id)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (state === 'loading') return <p role="status">Checking deployment history…</p>
  if (state === 'failed') return <p role="alert">Could not verify rollback history. Reopen this panel to retry.</p>
  const latest = rows[0]
  const original = rows.find(r => r.id === latest?.previousDeploymentId)
  if (!original || original.previousDeploymentId || original.status !== 'ROLLED_BACK' ||
      latest.status !== 'ROLLED_BACK' || rows.some(r => r.status === 'SUCCEEDED')) return <>{children}</>
  async function close(record: DriftRecord) {
    setBusy(true)
    setError('')
    try {
      await pipelineApi.resolveDrift(record.id, 'rolled_back')
      await refresh()
    } catch {
      setError('Could not match this incident to a completed rollback. Check deployment history before trying again.')
    } finally { setBusy(false) }
  }
  return <div className="space-y-4 text-sm text-content-primary">
    <h3 className="font-semibold">First deployment rolled back</h3>
    <p>There is no active deployment to compare. Earlier drift remains in Activity.</p>
    {records.map(record => <div key={record.id} className="space-y-2 rounded-xl border border-border p-3">
      <p>{record.environment?.name} · Detected {new Date(record.detectedAt).toLocaleString()}</p>
      <p>{record.isResolved
        ? record.resolvedAction === 'rolled_back' ? 'Closed after rollback' : 'Resolved'
        : 'Verify the restored state before closing this incident.'}</p>
      {!record.isResolved && canWrite && <button type="button" className={control} disabled={busy}
        onClick={() => void close(record)}>Close after rollback</button>}
    </div>)}
    {error && <p role="alert">{error}</p>}
  </div>
}
