import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Play,
  CheckCircle2,
  Info,
  XCircle,
  Clock,
  AlertTriangle,
  ListChecks,
  ChevronDown,
  ChevronRight,
  Loader2,
} from 'lucide-react'
import { checkOutcome, parseDraft } from '../checkOutcome'
import { Card, CardHeader, CardBody } from '../../../components/shared/Card'
import { Select, type SelectOption } from '../../../components/shared/Select'
import { Button } from '../../../components/shared/Button'
import { Badge } from '../../../components/shared/Badge'
import {
  sandboxApi,
  SandboxApiError,
  RUNNABLE_SANDBOX_HANDLERS,
  type SandboxManifestConfigType,
  type SandboxStatus,
  type SandboxTarget,
  type RunnableSandboxHandler,
  type RunSandboxResponse,
} from '../../../services/sandboxApi'

export interface SandboxRunPanelProps {
  sandboxId: string
  sandboxStatus: SandboxStatus
  configTypes: SandboxManifestConfigType[]
}

const HANDLER_LABELS: Record<RunnableSandboxHandler, string> = {
  validate: 'Validation',
  getStatus: 'Deployment status',
  healthCheck: 'Health check',
  driftDetect: 'Drift detection',
}

const LOG_LEVEL_CLASSES: Record<string, string> = {
  error: 'text-danger',
  warn: 'text-warning',
  info: 'text-info',
  log: 'text-content-inverse',
  debug: 'text-content-tertiary',
}

/** Why the sandbox can't run a handler right now, mirrored from run.service's assertRunnable(). */
const NOT_RUNNABLE_REASON: Partial<Record<SandboxStatus, string>> = {
  SYNCING: 'A sync is in progress. Handlers will be runnable again once it completes.',
  ERROR: 'The last sync failed validation. Fix the reported errors (see the manifest card above) and resync before running handlers.',
  EXPIRED: 'This sandbox has expired. Create a new one to continue.',
}

/** Turn a thrown error into a plain message + optional HTTP status for the banner. */
function describeRunError(error: unknown): { message: string; status: number | null } {
  if (error instanceof SandboxApiError) {
    return { message: error.message, status: error.status }
  }
  return { message: error instanceof Error ? error.message : 'Failed to run handler', status: null }
}

/** A sandbox-level failure (never synced/syncing, expired, runner concurrency) makes running
 * the remaining checks in a batch meaningless — these are the statuses that abort the batch
 * rather than just failing the one check. */
const BATCH_ABORTING_STATUSES = new Set([401, 403, 409, 410, 429])

function needsTarget(handler: RunnableSandboxHandler | '') {
  return handler === 'healthCheck' || handler === 'driftDetect'
}

interface PlannedCheck {
  configTypeId: string
  configTypeName: string
  handler: RunnableSandboxHandler
}

interface CheckRunState extends PlannedCheck {
  status: 'pending' | 'running' | 'skipped' | ReturnType<typeof checkOutcome>['status']
  outcome?: ReturnType<typeof checkOutcome>
  result?: RunSandboxResponse
  error?: { message: string; status: number | null }
}

/**
 * Checks panel: a manifest-driven "Run all checks" batch (every runnable handler each
 * config type declares — validate/healthCheck/driftDetect/getStatus, whichever the type
 * actually lists; deploy/rollback are never offered) plus the original single-handler
 * manual run for ad-hoc testing. Config types/handlers are read entirely from the synced
 * manifest — nothing here is hardcoded to any particular app.
 */
export const SandboxRunPanel: React.FC<SandboxRunPanelProps> = props => {
  const manifest = props.configTypes.map(c => [c.id, c.handlers])
  return <RunPanel key={JSON.stringify([props.sandboxId, props.sandboxStatus, manifest])} {...props} />
}

const RunPanel: React.FC<SandboxRunPanelProps> = ({
  sandboxId,
  sandboxStatus,
  configTypes,
}) => {
  const [configTypeId, setConfigTypeId] = useState('')
  const [handler, setHandler] = useState<RunnableSandboxHandler | ''>('')
  const [running, setRunning] = useState(false)
  const [result, setResult] = useState<RunSandboxResponse | null>(null)
  const [runError, setRunError] = useState<{ message: string; status: number | null } | null>(null)

  const stop = useRef(false)
  const [stopping, setStopping] = useState(false)
  const [draft, setDraft] = useState('')
  const [batch, setBatch] = useState(0)
  useEffect(() => () => { stop.current = true }, [])

  const [checks, setChecks] = useState<CheckRunState[] | null>(null)
  const [runningAll, setRunningAll] = useState(false)

  const configTypeOptions: SelectOption[] = useMemo(
    () => configTypes.map((ct) => ({ value: ct.id, label: `${ct.name} (${ct.id})` })),
    [configTypes],
  )

  const selectedConfigType = configTypes.find((ct) => ct.id === configTypeId)

  const runnableHandlerOptions: SelectOption[] = useMemo(() => {
    const declared = new Set(selectedConfigType?.handlers ?? [])
    return RUNNABLE_SANDBOX_HANDLERS.filter((h) => declared.has(h)).map((h) => ({
      value: h,
      label: HANDLER_LABELS[h],
    }))
  }, [selectedConfigType])

  // Every runnable handler each config type declares, derived purely from the manifest —
  // never a hardcoded list of config type ids/names/handlers.
  const plannedChecks: PlannedCheck[] = useMemo(() => {
    const list: PlannedCheck[] = []
    for (const ct of configTypes) {
      for (const h of RUNNABLE_SANDBOX_HANDLERS) {
        if (ct.handlers.includes(h)) {
          list.push({ configTypeId: ct.id, configTypeName: ct.name, handler: h })
        }
      }
    }
    return list
  }, [configTypes])

  // Default to the first configType/handler once the manifest loads, and re-derive the
  // handler selection whenever the configType changes so it never points at a handler
  // the newly-selected configType doesn't declare.
  useEffect(() => {
    if (!configTypeId && configTypeOptions.length > 0) {
      setConfigTypeId(configTypeOptions[0].value)
    }
  }, [configTypeId, configTypeOptions])

  useEffect(() => {
    if (runnableHandlerOptions.length === 0) {
      setHandler('')
      return
    }
    if (!runnableHandlerOptions.some((o) => o.value === handler)) {
      setHandler(runnableHandlerOptions[0].value as RunnableSandboxHandler)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runnableHandlerOptions])

  const showTargets = sandboxStatus === 'ACTIVE' && plannedChecks.some(c => needsTarget(c.handler))
  const [targets, setTargets] = useState<SandboxTarget[]>([])
  const [targetId, setTargetId] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [loadingTargets, setLoadingTargets] = useState(showTargets)
  const [targetError, setTargetError] = useState(false)
  useEffect(() => {
    if (!showTargets) return
    let cancelled = false
    sandboxApi.targets(sandboxId).then(list => {
      if (cancelled) return
      setTargets(list)
      if (list.length === 1 && refresh === 0) setTargetId(list[0].id)
    }).catch(() => {
      if (!cancelled) setTargetError(true)
    }).finally(() => {
      if (!cancelled) setLoadingTargets(false)
    })
    return () => { cancelled = true }
  }, [sandboxId, showTargets, refresh])

  const changeTarget = (id: string) => {
    setTargetId(id)
    setChecks(null)
    setResult(null)
    setRunError(null)
  }
  const target = targets.find(t => t.id === targetId)
  const targetReason = (id: string) => {
    if (loadingTargets) return 'Loading sandbox targets…'
    if (targetError) return 'Could not load sandbox targets. Retry to enable health and drift checks.'
    if (!targets.length) return 'Tag a compatible test component “sandbox” to enable health and drift checks.'
    if (!target) return 'Select a target to include health and drift checks.'
    if (!target.configTypeIds.includes(id)) return 'The selected target does not support this configuration.'
    return ''
  }
  const available = plannedChecks.filter(c => !needsTarget(c.handler) || !targetReason(c.configTypeId)).length
  const unavailable = plannedChecks.length - available
  const singleReason = needsTarget(handler) ? targetReason(configTypeId) : ''
  const notRunnableReason = NOT_RUNNABLE_REASON[sandboxStatus]
  const canRun = !singleReason && sandboxStatus === 'ACTIVE' && Boolean(configTypeId) && runnableHandlerOptions.some(option => option.value === handler) && !running && !runningAll
  const canRunAll = sandboxStatus === 'ACTIVE' && !loadingTargets && available > 0 && !runningAll && !running

  const handleRun = async () => {
    if (!canRun || !handler) return
    setResult(null)
    let canvas
    try {
      canvas = parseDraft(draft)
    } catch {
      setRunError({ message: 'Enter a JSON object with field values or an array of 1 to 200 nonempty objects.', status: null })
      return
    }
    setRunning(true)
    setRunError(null)
    try {
      const response = await sandboxApi.run(sandboxId, {
        configTypeId,
        handler,
        ...(needsTarget(handler) ? { componentId: targetId } : {}),
        ...(canvas ? { canvas } : {}),
      })
      setResult(response)
    } catch (error) {
      setResult(null)
      setRunError(describeRunError(error))
    } finally {
      setRunning(false)
    }
  }

  const handleRunAll = async () => {
    if (!canRunAll) return
    stop.current = false
    setStopping(false)
    setBatch(n => n + 1)
    setRunningAll(true)
    setChecks(plannedChecks.map((check) => ({ ...check, status: 'pending' })))

    for (let i = 0; i < plannedChecks.length; i += 1) {
      if (stop.current) {
        setChecks(prev => prev?.map(c => c.status === 'pending' ? { ...c, status: 'skipped' } : c) ?? prev)
        break
      }
      const { handler, configTypeId } = plannedChecks[i]
      const reason = needsTarget(handler) && targetReason(configTypeId)
      if (reason) {
        setChecks(prev => prev?.map((c, idx) => idx === i
          ? { ...c, status: 'skipped', error: { message: reason, status: null } }
          : c) ?? prev)
        continue
      }
      setChecks((prev) => prev?.map((c, idx) => (idx === i ? { ...c, status: 'running' } : c)) ?? prev)
      try {
        // Sequential (not Promise.all): the runner caps concurrent runs per tenant, and
        // running checks one at a time gives honest incremental progress in the UI.
        const response = await sandboxApi.run(sandboxId, {
          configTypeId,
          handler,
          ...(needsTarget(handler) ? { componentId: targetId } : {}),
        })
        const outcome = checkOutcome(response, plannedChecks[i].handler)
        setChecks(
          (prev) =>
            prev?.map((c, idx) =>
              idx === i ? { ...c, status: outcome.status, outcome, result: response } : c,
            ) ?? prev,
        )
      } catch (error) {
        const described = describeRunError(error)
        const isBatchAborting = described.status !== null && BATCH_ABORTING_STATUSES.has(described.status)
        setChecks((prev) => {
          if (!prev) return prev
          const next = prev.map((c, idx) => (idx === i ? { ...c, status: 'failed' as const, error: described } : c))
          return isBatchAborting ? next.map((c, idx) => (idx > i ? { ...c, status: 'skipped' as const } : c)) : next
        })
        if (isBatchAborting) {
          setRunningAll(false)
          return
        }
      }
    }
    setRunningAll(false)
  }

  return (
    <Card variant="bordered">
      <CardHeader>
        <h2 className="text-base font-semibold text-content-primary flex items-center gap-2">
          <ListChecks size={18} className="text-primary" aria-hidden="true" />
          Sandbox checks
        </h2>
      </CardHeader>
      <CardBody>
        {configTypes.length === 0 ? (
          <p className="text-sm text-content-tertiary">
            Sync a valid app before running handlers — see the manifest card above.
          </p>
        ) : (
          <div className="space-y-6">
            {notRunnableReason && (
              <div
                className="rounded-md border border-warning-subtle bg-warning-subtle px-3 py-2 text-sm text-warning-subtle-foreground flex items-start gap-2"
                role="status"
              >
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                {notRunnableReason}
              </div>
            )}

            {showTargets && (
              <section className="rounded-xl border border-border bg-surface p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-content-primary" htmlFor="sandbox-target">Sandbox target</label>
                  <button type="button" disabled={running || runningAll || loadingTargets}
                    className="text-xs font-medium text-primary hover:underline disabled:opacity-50"
                    onClick={() => {
                      changeTarget('')
                      setTargets([])
                      setTargetError(false)
                      setLoadingTargets(true)
                      setRefresh(n => n + 1)
                    }}>
                    {targetError ? 'Retry targets' : 'Refresh targets'}
                  </button>
                </div>
                <select id="sandbox-target" value={targetId} onChange={e => changeTarget(e.target.value)}
                  disabled={running || runningAll || loadingTargets || !targets.length}
                  className="block w-full min-w-0 rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm text-content-primary focus:ring-2 focus:ring-primary">
                  <option value="">{loadingTargets ? 'Loading…' : 'No target selected'}</option>
                  {targets.map(t => <option key={t.id} value={t.id}>
                    {t.hostname}{t.port ? ':' + t.port : ''}{targets.some(o => o.id !== t.id && o.hostname === t.hostname && o.port === t.port) ? ' · ' + t.id : ''}
                  </option>)}
                </select>
                <p aria-live="polite" className="text-xs leading-5 text-content-secondary">
                  {target ? 'Health and drift checks use this target only.' : targetReason('')}
                  {!loadingTargets && unavailable > 0 && ` ${unavailable} ${unavailable === 1 ? 'check' : 'checks'} will be skipped.`}
                </p>
              </section>
            )}

            {/* Run all checks — every runnable handler each manifest config type declares. */}
            <section className="space-y-3 [overflow-wrap:anywhere]">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h3 className="text-sm font-semibold text-content-primary">{plannedChecks.length} checks across {configTypes.length} configuration types</h3>
                  <p className="mt-1 text-xs text-content-secondary">Runs against empty drafts. Deployment and rollback are disabled.</p>
                </div>
                {runningAll ? <Button size="sm" variant="secondary" disabled={stopping} onClick={() => { stop.current = true; setStopping(true) }}>
                  {stopping ? 'Stopping…' : 'Stop after current check'}
                </Button> : <Button
                  variant="primary"
                  size="sm"
                  onClick={handleRunAll}
                  disabled={!canRunAll}
                  isLoading={runningAll}
                  leftIcon={<ListChecks size={16} aria-hidden="true" />}
                >
                  Run all checks
                </Button>}
              </div>

              {plannedChecks.length === 0 ? (
                <p className="text-sm text-content-tertiary">
                  No configuration type declares a runnable handler (validate, healthCheck, driftDetect or
                  getStatus) — nothing to check.
                </p>
              ) : (
                checks && <CheckResults key={batch} checks={checks} />
              )}
            </section>

            {/* Sample fields apply only to the selected configuration. */}
            <section className="space-y-4 border-t border-border pt-4">
              <h3 className="text-sm font-medium text-content-primary">Run a single handler</h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label="Configuration type"
                  options={configTypeOptions}
                  value={configTypeId}
                  disabled={running}
                  onChange={value => { setConfigTypeId(value); setResult(null); setRunError(null); setDraft('') }}
                  aria-label="Configuration type"
                />
                <Select
                  label="Handler"
                  options={runnableHandlerOptions}
                  value={handler}
                  onChange={v => { setHandler(v as RunnableSandboxHandler); setResult(null); setRunError(null) }}
                  disabled={running || runnableHandlerOptions.length === 0}
                  placeholder={runnableHandlerOptions.length === 0 ? 'No runnable handlers' : 'Select…'}
                  aria-label="Handler"
                />
              </div>

              <label className="block text-sm font-medium text-content-primary">
                Sample fields (optional)
                <textarea value={draft} disabled={running} rows={3} spellCheck={false}
                  placeholder={'{"name": "example"}'}
                  onChange={e => { setDraft(e.target.value); setResult(null); setRunError(null) }}
                  className="mt-1 block w-full resize-y rounded-lg border border-border bg-surface-raised p-3 font-mono text-xs" />
              </label>
              <p className="text-xs leading-5 text-content-secondary">
                Enter one JSON object per item, or an array of items. Leave blank for an empty draft. Use sample values only.
                Drift compares this draft with the selected target.
              </p>

              {singleReason && <p className="text-xs text-content-secondary">{singleReason}</p>}
              <Button
                variant="secondary"
                onClick={handleRun}
                disabled={!canRun}
                isLoading={running}
                leftIcon={<Play size={16} aria-hidden="true" />}
              >
                Run handler
              </Button>

              {runError && (
                <div
                  className="rounded-md border border-danger-subtle bg-danger-subtle px-3 py-2 text-sm text-danger-subtle-foreground flex items-start gap-2"
                  role="alert"
                >
                  <XCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                  <span>
                    {runError.status && (
                      <span className="font-mono text-xs mr-1.5 opacity-75">[{runError.status}]</span>
                    )}
                    {runError.message}
                  </span>
                </div>
              )}

              {result && handler && <RunResult result={result} outcome={checkOutcome(result, handler, !!draft.trim())} />}
            </section>
          </div>
        )}
      </CardBody>
    </Card>
  )
}

function CheckResults({ checks }: { checks: CheckRunState[] }) {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const groups = [
    { id: 'all', label: 'All checks', states: [] },
    { id: 'review', label: 'Needs attention', states: ['failed', 'issue'] },
    { id: 'unknown', label: 'Unverified', states: ['unknown', 'skipped'] },
  ]
  const selected = groups.find(g => g.id === filter) ?? groups[0]
  const visible = checks.filter(c => (!selected.states.length || selected.states.includes(c.status)) &&
    [c.configTypeName, c.configTypeId, c.handler, HANDLER_LABELS[c.handler], c.outcome?.label].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const finished = checks.filter(c => !['pending','running','skipped'].includes(c.status)).length
  const skipped = checks.filter(c => c.status === 'skipped').length
  return <div className="space-y-3">
    <div className="space-y-1">
      <p role="status" className="text-xs text-content-secondary">{finished} of {checks.length} checks completed{skipped ? ' · ' + skipped + ' skipped' : ''}</p>
      <progress className="block h-1.5 w-full accent-primary" aria-label="Checks completed" value={finished} max={checks.length} />
    </div>
    <div className="grid grid-cols-3 gap-2" role="group" aria-label="Filter check results">
      {groups.map(group => <button key={group.id} type="button" aria-pressed={filter === group.id}
        onClick={() => setFilter(group.id)}
        className="flex min-w-0 flex-col items-start justify-between gap-1 rounded-xl border border-border p-2 text-left text-content-primary hover:bg-surface-hover aria-pressed:border-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary-subtle-foreground sm:p-3">
        <span className="text-xs font-medium">{group.label}</span>
        <strong className="text-xl font-semibold tabular-nums">{checks.filter(c=>!group.states.length || group.states.includes(c.status)).length}</strong>
      </button>)}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <input type="search" aria-label="Search check results" placeholder="Find a configuration or handler" value={query}
        onChange={e=>setQuery(e.target.value)} className="min-h-10 min-w-0 flex-1 rounded-lg border border-border bg-surface-raised px-3 text-sm text-content-primary" />
      {(filter !== 'all' || query) && <button type="button" className="min-h-10 px-2 text-sm underline" onClick={()=>{setFilter('all');setQuery('')}}>Reset</button>}
    </div>
    {visible.length === 0 && <p className="text-sm text-content-secondary">No checks match these filters.</p>}
    <ul className="max-h-[32rem] space-y-2 overflow-y-auto" aria-label="Check results">
      {visible.map(check => <li key={check.configTypeId + '/' + check.handler}><CheckResultRow check={check} /></li>)}
    </ul>
  </div>
}

const STATUS_ICON: Record<CheckRunState['status'], React.ReactNode> = {
  info: <Info size={16} className="text-content-secondary" aria-hidden />,
  unknown: <AlertTriangle size={16} className="text-warning" aria-hidden />,
  issue: <XCircle size={16} className="text-danger" aria-hidden />,
  pending: <Clock size={14} className="text-content-tertiary" aria-hidden="true" />,
  running: <Loader2 size={14} className="animate-spin text-primary" aria-hidden="true" />,
  success: <CheckCircle2 size={14} className="text-success" aria-hidden="true" />,
  failed: <XCircle size={14} className="text-danger" aria-hidden="true" />,
  skipped: <AlertTriangle size={14} className="text-content-tertiary" aria-hidden="true" />,
}

const STATUS_LABEL: Record<CheckRunState['status'], string> = {
  issue: 'Needs attention',
  unknown: 'Unverified',
  info: 'Status',
  pending: 'Pending',
  running: 'Running…',
  success: 'Passed',
  failed: 'Failed',
  skipped: 'Skipped',
}

/** One row of a "Run all checks" batch — collapsed by default, expandable to the same
 * result/log detail the manual run panel shows. */
const CheckResultRow: React.FC<{ check: CheckRunState }> = ({ check }) => {
  const [expanded, setExpanded] = useState(false)
  const hasDetails = Boolean(check.result)

  return (
    <div className="rounded-md border border-border overflow-hidden">
      <button
        type="button"
        onClick={() => hasDetails && setExpanded((v) => !v)}
        disabled={!hasDetails}
        aria-expanded={hasDetails ? expanded : undefined}
        className="w-full flex flex-wrap items-center justify-between gap-2 px-3 py-3 text-sm text-left disabled:cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <span className="flex items-center gap-2 min-w-0 flex-1 basis-48">
          {STATUS_ICON[check.status]}
          <span className="min-w-0">
            <span className="block font-medium text-content-primary">{check.configTypeName}</span>
            <span className="block text-xs text-content-secondary">{HANDLER_LABELS[check.handler]}</span>
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2 text-xs text-content-secondary">
          <span className={`rounded-md px-2 py-1 font-medium ${
            check.status === 'failed' || check.status === 'issue' ? 'bg-danger-subtle text-danger-subtle-foreground'
              : check.status === 'unknown' ? 'bg-warning-subtle text-warning-subtle-foreground'
                : check.status === 'success' ? 'bg-success-subtle text-success-subtle-foreground' : 'bg-surface text-content-secondary'
          }`}>{check.outcome?.label ?? STATUS_LABEL[check.status]}</span>
          {check.result?.timedOut && (
            <Badge variant="warning" size="sm">
              Timed out
            </Badge>
          )}
          {check.result && <span>{check.result.durationMs}ms</span>}
          {hasDetails &&
            (expanded ? (
              <ChevronDown size={14} aria-hidden="true" />
            ) : (
              <ChevronRight size={14} aria-hidden="true" />
            ))}
        </span>
      </button>

      {check.error && (
        <p className={`px-3 pb-2 text-xs flex items-start gap-1.5 ${check.status === 'skipped' ? 'text-content-secondary' : 'text-danger'}`}>
          {check.error.status !== null && (
            <span className="font-mono opacity-75">[{check.error.status}]</span>
          )}
          {check.error.message}
        </p>
      )}

      {expanded && check.result && check.outcome && (
        <div className="border-t border-border px-3 py-2">
          <RunResult result={check.result} outcome={check.outcome} showSummary={false} />
        </div>
      )}
    </div>
  )
}

const RunResult: React.FC<{ result: RunSandboxResponse; outcome: ReturnType<typeof checkOutcome>; showSummary?: boolean }> = ({
  result,
  outcome,
  showSummary = true,
}) => (
  <div className="space-y-3" role="status" aria-label="Run result">
    {showSummary && (
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={outcome.status === 'success' ? 'success' : outcome.status === 'info' ? 'info' : outcome.status === 'unknown' ? 'warning' : 'danger'} size="sm">
          {outcome.status === 'success' ? 'Completed' : outcome.label}
        </Badge>
        {outcome.status === 'success' && <span className="text-sm font-medium">{outcome.label}</span>}
        {result.timedOut && (
          <Badge variant="warning" size="sm">
            Timed out
          </Badge>
        )}
        <span className="text-xs text-content-tertiary flex items-center gap-1">
          <Clock size={12} aria-hidden="true" />
          {result.durationMs}ms
        </span>
        <span className="text-xs text-content-tertiary font-mono">
          {result.configTypeId} / {HANDLER_LABELS[result.handler]}
        </span>
      </div>
    )}

    {!result.error && <p className="text-sm text-content-secondary">{outcome.detail}</p>}
    {result.error && (
      <p className="text-sm text-danger bg-danger-subtle rounded-md px-3 py-2">{result.error}</p>
    )}

    <div>
      <h3 className="text-xs font-medium uppercase tracking-wide text-content-tertiary mb-1">Result</h3>
      <pre className="bg-surface-sunken border border-border rounded-md px-3 py-2 text-xs font-mono overflow-x-auto max-h-64 overflow-y-auto">
        {JSON.stringify(result.result, null, 2) ?? 'null'}
      </pre>
    </div>

    <div>
      <h3 className="text-xs font-medium uppercase tracking-wide text-content-tertiary mb-1">
        Logs ({result.logs.length})
      </h3>
      {result.logs.length === 0 ? (
        <p className="text-xs text-content-tertiary">No console output was captured for this run.</p>
      ) : (
        // Theme-stable terminal look — see SandboxesPage.tsx for why bg-content-primary
        // isn't used here (it resolves near-white in dark mode; text-content-inverse
        // above is already a constant white, so this pairs correctly in both themes).
        <div className="bg-gray-900 rounded-md px-3 py-2 font-mono text-xs max-h-64 overflow-y-auto">
          {result.logs.map((entry, i) => (
            <div key={i} className={LOG_LEVEL_CLASSES[entry.level] ?? 'text-content-inverse'}>
              <span className="opacity-60 mr-1.5">[{entry.level}]</span>
              {entry.line}
            </div>
          ))}
        </div>
      )}
    </div>
  </div>
)

export default SandboxRunPanel
