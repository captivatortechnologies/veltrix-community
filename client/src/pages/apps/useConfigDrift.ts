// ========================================================================
// useConfigDrift — fetches and manages Configuration Drift for ONE
// configuration canvas. Powers ConfigDetailsModal's Drift tab.
//
// "Correct" reuses the platform's existing deploy flow (appConfigResources'
// deployCanvas + pollDeployment — the same helpers AppConfigTypePage's Deploy
// button uses) to re-deploy the approved configuration over a manual change,
// then marks the drift record resolved. It only marks the record resolved
// once the re-deploy actually SUCCEEDED, so a failed correction attempt still
// shows the drift as unresolved.
// ========================================================================

import { useQueryClient } from '@tanstack/react-query'
import { DRIFT_QUERY_KEY, PIPELINE_SUMMARY_QUERY_KEY } from '../../components/shared/Pipeline/api/pipelineApi'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { pipelineApi, type DriftRecord } from '@/components/shared/Pipeline'
import { useToast } from '../../components/shared/Toast'
import { useConfirmDialog } from '../../components/shared/ConfirmationDialog'
import { deployCanvas, pollDeployment, isDeploymentSettled } from './appConfigResources'

export type ConfigDriftAction = 'correct' | 'acknowledge'

export interface UseConfigDriftResult {
  /** All drift records returned for this canvas (resolved + unresolved). */
  records: DriftRecord[]
  lastDriftCheckAt: string | null
  /** The subset still needing attention — what the Drift tab lists as action items. */
  unresolved: DriftRecord[]
  loading: boolean
  error: string | null
  /** True while an explicit "Check drift now" is in flight. */
  checking: boolean
  /** The record currently being corrected/acknowledged, if any. */
  busy: { id: string; action: ConfigDriftAction } | null
  refresh: () => Promise<void>
  checkNow: () => Promise<void>
  correct: (record: DriftRecord) => Promise<void>
  acknowledge: (record: DriftRecord) => Promise<void>
}

export function useConfigDrift(canvasId: string | undefined): UseConfigDriftResult {
  const toast = useToast()
  const queryClient = useQueryClient()
  const refreshDriftCounts = useCallback(() => Promise.all([
    queryClient.invalidateQueries({ queryKey: DRIFT_QUERY_KEY }),
    queryClient.invalidateQueries({ queryKey: PIPELINE_SUMMARY_QUERY_KEY }),
  ]), [queryClient])
  const [lastDriftCheckAt, setLastDriftCheckAt] = useState<string | null>(null)
  const { confirm } = useConfirmDialog()

  const [records, setRecords] = useState<DriftRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState<{ id: string; action: ConfigDriftAction } | null>(null)

  const action = useRef<symbol | null>(null)
  const request = useRef<symbol | null>(null)
  const refresh = useCallback(async () => {
    const token = Symbol()
    request.current = token
    if (!canvasId) {
      setLoading(false)
      setError(null)
      setRecords([])
      return
    }
    setLoading(true)
    setError(null)
    try {
      const body = await pipelineApi.getCanvasDrift(canvasId)
      if (request.current !== token) return
      setRecords(body.data)
      setLastDriftCheckAt(body.checkState === 'CHECKING' ? null : body.lastDriftCheckAt ?? null)
      setError(body.lastDriftCheckError ?? null)
    } catch (err) {
      if (request.current !== token) return
      setError(err instanceof Error ? err.message : 'Failed to load configuration drift')
    } finally {
      if (request.current === token) setLoading(false)
    }
  }, [canvasId])

  useEffect(() => {
    setRecords([])
    setLastDriftCheckAt(null)
    setChecking(false)
    setBusy(null)
    void refresh()
    return () => { request.current = null; action.current = null }
  }, [refresh])

  const checkNow = useCallback(async () => {
    if (!canvasId) return
    const token = Symbol()
    request.current = token
    setLoading(false)
    setChecking(true)
    setLastDriftCheckAt(null)
    setError(null)
    try {
      const result = await pipelineApi.checkCanvasDrift(canvasId)
      if (request.current !== token) return
      if (result.queued) {
        // Async check: poll the drift status until it goes back to IDLE (a managed
        // check hashes files over SSH + can run audit searches — it can take a
        // while). Cap the wait so the button never spins forever.
        const DEADLINE = Date.now() + 120_000
        let body = await pipelineApi.getCanvasDrift(canvasId)
        while (body.checkState === 'CHECKING' && Date.now() < DEADLINE) {
          await new Promise((r) => setTimeout(r, 2_000))
          if (request.current !== token) return
          body = await pipelineApi.getCanvasDrift(canvasId)
        }
        if (request.current !== token) return
        setRecords(body.data)
        setLastDriftCheckAt(body.checkState === 'CHECKING' ? null : body.lastDriftCheckAt ?? null)
        setError(body.lastDriftCheckError ?? null)
        if (body.lastDriftCheckError) toast.error(body.lastDriftCheckError)
        if (body.checkState === 'CHECKING') {
          toast.info('Drift check is still running — results will appear shortly.')
        }
      } else {
        // Inline fallback (no job runner): data is already fresh.
        setChecking(false)
        await refresh()
      }
    } catch (err) {
      if (request.current !== token) return
      const msg = err instanceof Error ? err.message : 'Failed to check for drift'
      setError(msg)
      toast.error(msg)
    } finally {
      if (request.current === token) setChecking(false)
    }
    await refreshDriftCounts()
  }, [canvasId, toast, refresh, refreshDriftCounts])

  const acknowledge = useCallback(
    async (record: DriftRecord) => {
      if (!canvasId || record.canvasId !== canvasId) {
        toast.error('This incident belongs to a different configuration. Refresh and try again.')
        return
      }
      const token = request.current
      const operation = Symbol()
      action.current = operation
      setBusy({ id: record.id, action: 'acknowledge' })
      try {
        await pipelineApi.resolveDrift(record.id, 'acknowledged')
        if (request.current !== token) return
        toast.success('Drift acknowledged.')
        await Promise.all([refresh(), refreshDriftCounts()])
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to acknowledge drift')
      } finally {
        if (action.current === operation) setBusy(null)
      }
    },
    [canvasId, toast, refresh, refreshDriftCounts],
  )

  const correct = useCallback(
    async (record: DriftRecord) => {
      if (!canvasId || record.canvasId !== canvasId) {
        toast.error('This drift incident belongs to a different configuration. Refresh and try again.')
        return
      }
      const token = request.current
      const envName = record.environment?.name ?? 'this environment'
      const target = record.component?.hostname ?? 'the target'
      const confirmed = await confirm({
        title: 'Correct configuration drift',
        message: `Re-deploy the approved configuration to ${envName}? This overwrites the manual change detected on ${target}.`,
        confirmText: 'Re-deploy',
        cancelText: 'Cancel',
        variant: 'danger',
      })
      if (!confirmed || request.current !== token) return

      const operation = Symbol()
      action.current = operation
      setBusy({ id: record.id, action: 'correct' })
      try {
        const { deploymentId } = await deployCanvas(canvasId, record.environmentId)
        toast.info('Re-deploying approved configuration…')
        const status = await pollDeployment(deploymentId)
        if (status?.status === 'SUCCEEDED') {
          await pipelineApi.resolveDrift(record.id, 'redeployed')
          toast.success('Drift corrected — re-deployed approved configuration.')
          if (request.current === token) await refresh()
          await refreshDriftCounts()
        } else if (!isDeploymentSettled(status)) {
          toast.info('The re-deployment is still running. The drift stays open until it finishes; refresh to check.')
        } else {
          toast.error(
            status.error ||
              'Re-deployment did not complete successfully; drift was not marked resolved.',
          )
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to correct drift')
      } finally {
        if (action.current === operation) setBusy(null)
      }
    },
    [canvasId, confirm, toast, refresh, refreshDriftCounts],
  )

  const unresolved = useMemo(() => records.filter((r) => !r.isResolved), [records])

  return { records, lastDriftCheckAt, unresolved, loading, error, checking, busy, refresh, checkNow, correct, acknowledge }
}
