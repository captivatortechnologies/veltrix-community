import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, CircleDashed, Undo2 } from 'lucide-react'
import {
  startDeploymentPlan,
  readDeploymentPlan,
  checkPromotion,
  promoteDeployment,
  pollDeployment,
  type RelationshipNode,
  type PlanProgress,
  type PlatformTag,
} from '../appConfigResources'

const action =
  'rounded-lg border border-border px-3 py-2 font-medium disabled:opacity-50 bg-primary text-primary-foreground'
export function Promote({ node, env, tags }: { node: RelationshipNode; env: string; tags: PlatformTag[] }) {
  const destinations = tags.filter(t => t.id !== env)
  const [selection, setTarget] = useState('')
  const target = destinations.length === 1 ? destinations[0].id
    : destinations.some(t => t.id === selection) ? selection : ''
  const [names, setNames] = useState<string[]>([])
  const [ready, setReady] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const run = node.deploymentId
  useEffect(() => {
    let active = true
    setNames([])
    setReady('')
    if (target && run && node.status === 'DEPLOYED') {
      setNote('Checking version, approval and linked configurations…')
      checkPromotion(run, target)
        .then(({ version, groupNames }) => {
          if (!active) return
          if (version !== node.version) {
            setNote('Refresh the source version before continuing.')
            return
          }
          setNames(groupNames ?? [])
          setReady(target)
          setNote(
            'Destination approval and dependencies verified. Linked IDs will resolve in the destination.',
          )
        })
        .catch((e: Error) => {
          if (active) setNote(e.message)
        })
    }
    return () => {
      active = false
    }
  }, [target, run, node.version, node.status])
  async function promote() {
    if (!run || ready !== target || !target || busy) return
    setBusy(true)
    try {
      const result = await promoteDeployment(run, target)
      setNote('Promotion queued. Track progress in the pipeline.')
      const status = await pollDeployment(result.deploymentId)
      setNote(
        status?.status === 'SUCCEEDED'
          ? 'Promotion completed.'
          : 'Check deployment history for the latest status.',
      )
    } catch (e) {
      setNote((e as Error).message)
    } finally {
      setBusy(false)
      setReady('')
    }
  }
  if (!run || node.status !== 'DEPLOYED')
    return <p>Select a configuration successfully deployed in this environment.</p>
  if (!destinations.length) return <p>No other saved environment. Assign a destination and request approval first.</p>
  return (
    <div className="rounded-xl border border-border p-4 space-y-3">
      <h4 className="font-semibold">Promote version {node.version}</h4>
      <div className="flex items-center flex-wrap gap-3">
        <span>{tags.find((t) => t.id === env)?.name}</span>
        <ArrowRight size={16} />
        <select
          aria-label="Destination environment"
          value={target}
          disabled={busy}
          className="rounded-lg bg-surface-raised border border-border p-2 max-w-full"
          onChange={(e) => {
            setReady('')
            setTarget(e.target.value)
          }}
        >
          {destinations.length > 1 && <option value="">Choose a saved destination</option>}
          {destinations
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </select>
      </div>
      {names.length > 0 && (
        <div className="p-3 bg-surface-hover rounded-lg break-all">
          <strong>
            Destination{' '}
            {node.type === 'groups'
              ? names.length === 1
                ? 'group'
                : 'groups'
              : names.length === 1
                ? 'object'
                : 'objects'}
          </strong>
          {names.map((name) => (
            <div key={name} className="mt-1 font-mono text-xs">
              {name}
            </div>
          ))}
        </div>
      )}
      <p role="status" className="text-content-secondary">
        {target
          ? note
          : 'Only the latest successful version can be promoted. The destination must be assigned and approved.'}
      </p>
      <button
        type="button"
        disabled={busy || !target || target !== ready}
        onClick={promote}
        className={action}
      >
        Promote to {tags.find((t) => t.id === target)?.name || 'destination'}
      </button>
    </div>
  )
}

export function Execution({
  appId,
  env,
  plan,
  nodes,
  blocked,
  refresh,
}: {
  appId: string
  env: string
  plan: RelationshipNode[]
  nodes: Map<string, RelationshipNode>
  blocked: boolean
  refresh: () => void
}) {
  const key = 'veltrix.plan.' + appId + '.' + env
  const [number, setNumber] = useState('')
  const [job, setJob] = useState(() => sessionStorage.getItem(key) || '')
  const [progress, setProgress] = useState<PlanProgress>()
  const [reviewed, setReviewed] = useState('')
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState('')
  const pending = plan.filter((n) => !n.deploymentId)
  const allowed =
    !blocked &&
    pending.length > 0 &&
    plan.length <= 50 &&
    plan.every((n) => n.version && (n.deploymentId ? n.status === 'DEPLOYED' : n.status === 'APPROVED'))
  const signature = JSON.stringify(plan)
  const terminal =
    !!progress && ['Completed', 'Stopped', 'Recovered', 'Review required'].includes(progress.state)
  useEffect(() => {
    if (!job) return
    let active = true,
      timer: ReturnType<typeof setTimeout>
    async function tick() {
      try {
        const data = await readDeploymentPlan(job, appId, env)
        if (!active) return
        setMessage('')
        setProgress(data)
        if (['Queued', 'Deploying', 'Recovering'].includes(data.state)) timer = setTimeout(tick, 1400)
        else refresh()
      } catch (e) {
        if (active) setMessage((e as Error).message + ' Check deployment history before retrying.')
      }
    }
    void tick()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [job, appId, env, refresh])
  async function run() {
    if (sending || !allowed || reviewed !== signature) return
    setSending(true)
    try {
      const result = await startDeploymentPlan(appId, env, plan)
      setJob(result.id)
      sessionStorage.setItem(key, result.id)
      setMessage('')
    } catch (e) {
      setMessage((e as Error).message)
      refresh()
    } finally {
      setReviewed('')
      setSending(false)
    }
  }
  if (job)
    return (
      <div className="border border-border rounded-xl p-4 space-y-3" role="status">
        <div className="flex justify-between gap-2">
          <strong>Deployment plan #{job}</strong>
          <span
            className={
              'font-semibold rounded-full px-2 py-1 text-xs ' +
              (progress?.state === 'Recovered' || progress?.state === 'Completed'
                ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100'
                : 'bg-surface-hover')
            }
          >
            {progress?.state || 'Checking status…'}
          </span>
        </div>
        {progress?.outcomes.map((o) => (
          <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3" key={o.id}>
            {o.state.includes('rolled back') || o.state === 'Rolled back' ? (
              <Undo2 size={16} />
            ) : o.state === 'Deployed' ? (
              <CheckCircle2 size={16} />
            ) : (
              <CircleDashed size={16} />
            )}
            <span className="flex-1">{nodes.get(o.id)?.name || 'Configuration'}</span>
            <span className="font-medium text-xs">{o.state}</span>
          </div>
        ))}
        <p className="text-content-secondary">
          {message ||
            (progress?.state === 'Recovered' && progress.outcomes.length > 1
              ? 'The failed step and earlier changes from this plan were rolled back. Existing prerequisites were preserved.'
              : '') ||
            progress?.note ||
            (!terminal ? 'You can close this page. The server will continue the plan.' : '')}
        </p>
        {(terminal || message) && (
          <button
            className="underline"
            type="button"
            onClick={() => {
              sessionStorage.removeItem(key)
              setJob('')
              setProgress(undefined)
              setMessage('')
              refresh()
            }}
          >
            Return to plan
          </button>
        )}
      </div>
    )
  return (
    <>
      <details className="text-content-secondary">
        <summary className="cursor-pointer">Find a previous plan</summary>
        <form
          className="flex gap-2 mt-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!/^[1-9]\d{0,19}$/.test(number)) return
            setMessage('')
            setJob(number)
            sessionStorage.setItem(key, number)
          }}
        >
          <input
            aria-label="Plan number"
            inputMode="numeric"
            pattern="[1-9][0-9]{0,19}"
            required
            className="w-36 min-w-0 bg-surface-raised border rounded-lg border-border p-2"
            placeholder="Plan number"
            value={number}
            onChange={(e) => setNumber(e.target.value)}
          />
          <button type="submit" className="underline">
            View outcome
          </button>
        </form>
      </details>
      <ol className="space-y-2">
        {plan.map((n, i) => (
          <li key={n.id} className="flex items-start gap-2">
            <span>{i + 1}.</span>
            <span className="flex-1 break-words">
              {n.name} · v{n.version}
            </span>
            <span className="text-xs text-content-secondary">
              {n.deploymentId ? 'Already deployed' : n.status.toLowerCase().replace(/_/g, ' ')}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-content-secondary">
        If a step fails, the server first confirms its rollback, then reverses earlier changes in this plan
        where safe. It pauses for review if the result is uncertain.
      </p>
      {allowed ? (
        <>
          <label className="flex gap-2">
            <input
              type="checkbox"
              disabled={sending}
              checked={reviewed === signature}
              onChange={(e) => setReviewed(e.target.checked ? signature : '')}
            />
            I reviewed the destination, {pending.length} pending {pending.length === 1 ? 'step' : 'steps'} and
            automatic recovery.
          </label>
          <button type="button" className={action} disabled={sending || reviewed !== signature} onClick={run}>
            Deploy in order
          </button>
        </>
      ) : (
        <p>
          {blocked
            ? 'Resolve blocked dependencies first.'
            : plan.length > 50
              ? 'Choose at most 50 steps.'
              : pending.length
                ? 'Approval is required for each pending step.'
                : 'All steps deployed.'}
        </p>
      )}
      <p role="status">{message}</p>
    </>
  )
}
