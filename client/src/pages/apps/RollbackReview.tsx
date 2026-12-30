import { HealthScore } from './RunSignals'
import { useState } from 'react'
import { ArrowDown, RotateCcw } from 'lucide-react'
import { Modal } from '@/components/shared/Modal/Modal'
import { getCanvasDeployments } from './appConfigResources'
import { control, useDeploymentHistory } from './useDeploymentHistory'
import { deploymentTime, environmentName, rollbackChoices, sameTarget } from './rollbackTargets'

type Config = { id: string; name: string; tags?: Array<{ tagId: string }> }
export type RollbackDecision = { id: string; environment: string; reason: string } | null
export interface RollbackRequest {
  config: Config
  preferred?: string
  resolve: (answer: RollbackDecision) => void
}

export function RollbackReview({ config, preferred, resolve }: RollbackRequest) {
  const { rows, state, reload } = useDeploymentHistory(config.id)
  const [selection, setSelection] = useState<string | undefined>(preferred)
  const [reason, setReason] = useState('')
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')
  const options = rollbackChoices(rows)
  // Prefer the saved scope, but keep previous targets reachable for explicit recovery from history.
  const saved = new Set(config.tags?.map(tag => tag.tagId))
  const matching = saved.size ? options.filter(row => row.environmentId && saved.has(row.environmentId)) : options
  const selected = selection === undefined
    ? matching.length === 1 ? matching[0] : undefined
    : options.find(row => row.id === selection)
  const previous = selected && rows.find(row => row.id === selected.previousDeploymentId)
  const cancel = () => resolve(null)
  async function confirm() {
    if (!selected || checking) return
    setChecking(true)
    setError('')
    try {
      const fresh = await getCanvasDeployments(config.id, 100)
      if (!sameTarget(fresh, selected)) {
        setSelection('')
        setError('Deployment history changed. Review the current selection before continuing.')
        reload()
        return
      }
      resolve({ id: selected.id, environment: environmentName(selected), reason: reason.trim() || 'Rolled back from the configuration view' })
    } catch {
      setError('Could not verify the current deployment. Try again before rolling back.')
    } finally {
      setChecking(false)
    }
  }
  return (
    <Modal isOpen title="Roll back configuration" subtitle={config.name} size="md" onClose={cancel}
      className="flex max-h-[94dvh] flex-col [overflow-wrap:anywhere]"
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className={control} onClick={cancel}>Cancel</button>
        <button type="button" disabled={checking || !selected || state !== 'ready'} onClick={() => void confirm()}
          className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-danger px-4 text-sm font-semibold text-white disabled:opacity-50">
          <RotateCcw size={15} aria-hidden />{checking ? 'Verifying…' : 'Roll back'}
        </button>
      </div>}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {state === 'loading' ? <p role="status">Checking recent deployments…</p>
        : state === 'failed' ? <div role="alert">Could not load deployments. <button type="button" onClick={reload} className={control}>Retry</button></div>
        : !options.length ? <p className="text-sm text-content-secondary">
          No eligible rollback was found in the latest 100 runs. Check for a successful run with a previous version or a supported creation record and no active run.
        </p> : (
          <div className="space-y-4 text-sm text-content-primary">
            <label className="block space-y-1.5 font-medium">Environment
              <select className={control + ' block w-full'} disabled={checking} value={selected?.id ?? ''}
                onChange={event => { setSelection(event.target.value); setError(''); setReason('') }}>
                <option value="" disabled>Choose an environment</option>
                {options.map(row => <option key={row.id} value={row.id}>{environmentName(row)}</option>)}
              </select>
            </label>
            {preferred && !selected && !error && <p role="alert">The selected deployment is no longer available for rollback.</p>}
            {selected && (
              <>
                <div className="space-y-2 rounded-xl border border-border bg-surface p-4">
                  <p className="font-semibold">Undo deployment in {environmentName(selected)}</p>
                  <p className="text-xs text-content-secondary">{deploymentTime(selected)} · {selected.triggeredBy?.name || 'Unknown operator'}</p>
                  <code className="block text-xs">{selected.id}</code>
                  <HealthScore score={selected.healthScore} />
                  <ArrowDown size={16} className="text-content-secondary" aria-hidden />
                  {selected.creationRollback ? (
                    <div className="rounded-lg border border-border p-3">
                      <p className="font-semibold">Undo first deployment</p>
                      <p className="mt-1 text-sm">{selected.creationRollback}</p>
                      <p className="mt-1 text-xs">Check the target and any dependencies before continuing.</p>
                    </div>
                  ) : selected.canRemoveCreatedLinks ? (
                    <div className="rounded-lg border border-border p-3">
                      <p className="font-semibold">Remove newly created Okta access links</p>
                      <p className="mt-1 text-sm">This revokes the direct assignments or scope grants created by this deployment. Existing links and group access are preserved.</p>
                    </div>
                  ) : selected.canRemoveCreatedGroups ? (
                    <div className="rounded-lg border border-border p-3">
                      <p className="font-semibold">Remove newly created Okta groups</p>
                      <p className="mt-1 text-sm">This was the first deployment. The connector will delete the groups it created using their recorded Okta IDs. Check for new memberships or assignments before continuing.</p>
                    </div>
                  ) : <>
                  <p className="font-semibold">Previous deployment</p>
                  {previous && <p className="text-xs text-content-secondary">{deploymentTime(previous)}</p>}
                  <code className="block text-xs">{selected.previousDeploymentId}</code>
                  <HealthScore score={previous?.healthScore} />
                  <p className="text-xs text-content-secondary">Scores are from those runs. Check the target again after rollback.</p>
                  </> }
                </div>
                <p className="rounded-lg bg-warning-subtle p-3 text-warning-subtle-foreground">
                  This starts a new rollback run in <strong>{environmentName(selected)}</strong>. Other environments are unchanged.
                </p>
                <label className="block space-y-1.5 font-medium">Reason for rollback (optional)
                  <textarea className="block w-full rounded-lg border border-border bg-surface-raised p-3 font-normal"
                    rows={2} disabled={checking} placeholder="Describe the issue for the change history" value={reason}
                    onChange={event => setReason(event.target.value)} />
                </label>
              </>
            )}
          </div>
        )}
    </Modal>
  )
}
