import { useCallback, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertCircle, ArrowRight, CheckCircle2, Copy, PauseCircle, Play, RefreshCw, RotateCcw } from 'lucide-react'
import { Button } from '@/components/shared/Button'
import { Modal } from '@/components/shared/Modal/Modal'
import { DataState } from './PipelineLayout'
import { DeploymentProgress, PIPELINE_SUMMARY_QUERY_KEY, pipelineApi, type Deployment } from '@/components/shared/Pipeline'
import { getUser } from '@/services/authService'
import { QUEUE_KEY } from './queueLinks'

const tracking = ['QUEUED', 'IN_PROGRESS', 'HEALTH_CHECKING', 'ROLLING_BACK', 'PAUSED']
const strategies = { DIRECT: 'Direct', ROLLING: 'Rolling', CANARY: 'Canary', BLUE_GREEN: 'Blue/green' }

function RunId({ id }: { id: string }) {
  const [feedback, setFeedback] = useState('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(id)
      setFeedback('Copied')
    } catch {
      setFeedback(id)
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2">
      <button type="button" className="inline-flex items-center gap-2 hover:text-content-primary"
        title={id} aria-label="Copy run ID" onClick={() => void copy()}>
        Run {id.slice(0, 8)} <Copy size={13} aria-hidden />
      </button>
      <span role="status" className="select-all break-all text-xs">{feedback}</span>
    </span>
  )
}

function guidance(run: Deployment) {
  if (run.status === 'PAUSED') return 'Resume when the target is ready. The worker may repeat steps that already ran.'
  const reason = run.error ?? ''
  if (/no target|no component/i.test(reason)) return 'Check that the environment has a connected target for this configuration.'
  if (/health|timeout|timed out/i.test(reason)) return 'Check target availability and health before retrying.'
  if (/credential|unauthorized|authentication|permission/i.test(reason)) return 'Check the connection credentials and permissions before retrying.'
  return 'Review the logs and verify the target state before retrying.'
}

export function RunDetails({ id, canWrite }: { id: string; canWrite: boolean }) {
  const [params, setParams] = useSearchParams()
  const client = useQueryClient()
  const [confirm, setConfirm] = useState<'FAILED' | 'PAUSED' | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const [resumed, setResumed] = useState(false)
  const key = ['pipeline-run', getUser()?.customerId, id]
  const run = useQuery({
    queryKey: key,
    gcTime: 0,
    staleTime: 0,
    queryFn: () => pipelineApi.getDeploymentStatus(id),
    retry: false,
    refetchInterval: query => query.state.data && tracking.includes(query.state.data.status) ? 5000 : false,
  })
  const data = run.data
  const recovery = data?.recovery
  const paused = data?.status === 'PAUSED'
  const recoverable = data?.status === 'FAILED' || paused
  const available = canWrite && recoverable && !!recovery && recovery.version != null && !recovery.blockedReason
  const reviewing = available && confirm === data?.status
  const close = useCallback(() => {
    const next = new URLSearchParams(params)
    next.delete('deploymentId')
    setParams(next, { replace: true })
  }, [params, setParams])
  const cancel = useCallback(() => {
    setConfirm(null)
    requestAnimationFrame(() => trigger.current?.focus())
  }, [])
  const dismiss = useCallback(() => {
    if (reviewing) cancel()
    else close()
  }, [close, reviewing, cancel])
  const runUrl = (nextId: string) => {
    const next = new URLSearchParams(params)
    next.set('deploymentId', nextId)
    return next
  }
  const previous = useRef(data?.status)
  const refreshQueues = useCallback(() => {
    void client.invalidateQueries({ queryKey: QUEUE_KEY })
    void client.invalidateQueries({ queryKey: PIPELINE_SUMMARY_QUERY_KEY })
  }, [client])
  useEffect(() => {
    if (previous.current && data && data.status !== previous.current) {
      setConfirm(null)
      setResumed(false)
      refreshQueues()
    }
    previous.current = data?.status
  }, [data, refreshQueues])

  const action = useMutation({
    retry: false,
    mutationFn: async (mode: 'FAILED' | 'PAUSED') => {
      if (mode === 'PAUSED') {
        await pipelineApi.resumeDeployment(id)
        return id
      }
      const result = await pipelineApi.retryDeployment(id)
      if (!result.deploymentId) throw new Error('The server did not return a run ID. Check the latest run.')
      return result.deploymentId
    },
    onSettled: refreshQueues,
  })
  const submit = () => {
    if (!reviewing || !confirm || action.isPending) return
    action.mutate(confirm, {
      onSuccess: nextId => {
        setConfirm(null)
        if (nextId !== id) setParams(runUrl(nextId), { replace: true })
        else {
          setResumed(true)
          void run.refetch()
        }
      },
      onError: () => setConfirm(null),
    })
  }
  const busy = action.isPending
  const label = paused ? 'Resume deployment' : 'Retry deployment'
  const env = data?.environment?.name || data?.environmentId
  const name = data?.canvas?.name || 'Deployment details'
  const title = reviewing ? label : name

  return (
    <Modal isOpen onClose={dismiss} title={<span className="[overflow-wrap:anywhere]">{title}</span>}
      subtitle={<RunId id={id} />} size="lg"
      className="flex max-h-[92dvh] flex-col" disableBackdropClose={busy} disableEscapeClose={busy} hideCloseButton={busy}>
      <DataState status={run.isError ? 'error' : data ? 'ready' : 'loading'} errorTitle="Deployment unavailable"
        error={run.error} onRetry={() => void run.refetch()}>
        {data && (reviewing ? (
          <div className="space-y-4 text-sm [overflow-wrap:anywhere]">
            <p className="text-content-secondary">
              {paused ? 'This resumes the same run and may repeat completed steps.' : 'This starts a new run. The failed run and its logs will remain available.'}
            </p>
            <dl className="grid grid-cols-1 gap-3 rounded-xl border border-border bg-surface p-4 sm:grid-cols-2">
              {[['Configuration', name], ['Environment', env], ['Version', 'v' + recovery?.version], ['Strategy', strategies[data.strategy]]].map(([key, value]) => (
                <div key={key}>
                  <dt className="text-xs text-content-secondary">{key}</dt>
                  <dd className="mt-1 font-semibold text-content-primary">{value}</dd>
                </div>
              ))}
            </dl>
            <p>Confirm that the target is ready and any partial changes are safe to reapply.</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>
              <Button isLoading={busy} disabled={busy} onClick={submit}>{paused ? 'Confirm resume' : 'Confirm retry'}</Button>
            </div>
          </div>
        ) : (
          <DeploymentProgress deployment={data}>
            {recoverable && (
              <div className="space-y-3 text-sm [overflow-wrap:anywhere]">
                <div className="flex items-start gap-2 rounded-lg bg-surface p-3">
                  {paused ? <PauseCircle className="mt-0.5 h-4 w-4 shrink-0 text-content-secondary" aria-hidden /> :
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-danger" aria-hidden />}
                  <div>
                    <p className="font-semibold">{paused ? 'Deployment paused' : data.error || (data.logs?.length ? 'Deployment failed' : 'No failure reason was recorded.')}</p>
                    <p className="mt-1 text-content-secondary">{recovery?.blockedReason || guidance(data)}</p>
                  </div>
                </div>
                {action.isError ? (
                  <div role="alert" className="space-y-2 text-danger">
                    <p>{action.error.message || 'Could not confirm recovery.'}</p>
                    <Button variant="secondary" size="sm" disabled={run.isFetching}
                      onClick={async () => { await run.refetch(); action.reset() }}>Refresh run</Button>
                  </div>
                ) : recovery?.newerRunId ? (
                  <Link replace to={'?' + runUrl(recovery.newerRunId)} className="inline-flex min-h-10 items-center gap-2 font-medium text-primary">
                    View newer run <ArrowRight size={15} aria-hidden />
                  </Link>
                ) : available && !resumed ? (
                  <Button size="sm" className="min-h-10 w-full sm:w-auto" ref={trigger} disabled={busy}
                    leftIcon={paused ? <Play size={15} /> : <RotateCcw size={15} />}
                    onClick={() => setConfirm(paused ? 'PAUSED' : 'FAILED')}>{label}</Button>
                ) : !canWrite && !recovery?.blockedReason ? (
                  <p className="text-content-secondary">A team member with configuration write access can {paused ? 'resume' : 'retry'} this deployment.</p>
                ) : null}
              </div>
            )}
            {tracking.includes(data.status) && (
              <p role="status" className="mt-2 flex items-center gap-2 text-xs text-content-secondary">
                <RefreshCw size={13} aria-hidden />{resumed && paused ? 'Resume requested. ' : ''}Checking status every 5 seconds
              </p>
            )}
            {data.status === 'SUCCEEDED' && (
              <p role="status" className="flex items-center gap-2 text-sm font-medium text-success [overflow-wrap:anywhere]">
                <CheckCircle2 size={16} aria-hidden />Deployment succeeded in {env}.
              </p>
            )}
          </DeploymentProgress>
        ))}
      </DataState>
    </Modal>
  )
}
