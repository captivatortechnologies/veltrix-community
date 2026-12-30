import { useEffect, useState } from 'react'
import { getCanvasDeployments, type CanvasDeployment } from './appConfigResources'

export function useDeploymentHistory(canvasId: string, follow = false) {
  const [rows, setRows] = useState<CanvasDeployment[]>([])
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [stale, setStale] = useState(false)
  const [live, setLive] = useState(false)
  useEffect(() => {
    setState('loading')
    setLive(false)
    setStale(false)
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    async function refresh(background: boolean) {
      try {
        const data = await getCanvasDeployments(canvasId, 100)
        if (!current) return
        setRows(data)
        setState('ready')
        setStale(false)
        const active = follow && data.some(run =>
          ['QUEUED', 'IN_PROGRESS', 'HEALTH_CHECKING', 'ROLLING_BACK', 'PAUSED'].includes(run.status))
        setLive(active)
        if (active) timer = setTimeout(() => void refresh(true), 10000)
      } catch {
        if (!current) return
        setLive(false)
        if (background) setStale(true)
        else setState('failed')
      }
    }
    void refresh(false)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [canvasId, attempt, follow])
  const reload = () => { setState('loading'); setAttempt(value => value + 1) }
  return { rows, reload, state, live, stale }
}

export const control = 'min-h-10 max-w-full rounded-lg border border-border bg-surface-raised px-3 text-sm font-medium text-content-primary hover:bg-surface-hover disabled:opacity-50'
