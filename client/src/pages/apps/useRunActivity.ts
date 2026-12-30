import { useCallback, useEffect, useRef, useState } from 'react'
import { pollDeployment, type DeploymentStatus } from './appConfigResources'

type Run = {
  id: string
  canvasId: string
  name: string
  environment: string
  action: 'Deployment' | 'Rollback'
}

export type Activity = Run & {
  result?: DeploymentStatus
  stale: boolean
  watching: boolean
}

export function useRunActivity() {
  const [runs, setRuns] = useState<Activity[]>([])
  const controller = useRef(new AbortController())
  useEffect(() => {
    const active = new AbortController()
    controller.current = active
    return () => active.abort()
  }, [])

  const dismiss = useCallback((id: string) => setRuns(list => list.filter(run => run.id !== id)), [])
  const trackRun = useCallback(async (run: Run, background = false) => {
    const { signal } = controller.current
    if (signal.aborted) return null
    if (background) setRuns(list => list.map(item => item.id === run.id ? { ...item, watching: true } : item))
    else setRuns(list => [{ ...run, stale: false, watching: true }, ...list.filter(item => item.id !== run.id)])
    const update = (patch: Partial<Activity>) => {
      if (!signal.aborted) setRuns(list => list.map(item => item.id === run.id ? { ...item, ...patch } : item))
    }
    const result = await pollDeployment(run.id, {
      ...(background ? { intervalMs: 5000, maxAttempts: 180 } : {}),
      signal,
      onStatus: status => update(status ? { result: status, stale: false } : { stale: true }),
    })
    update({ watching: false, ...(result ? { result } : { stale: true }) })
    return result
  }, [])
  return { runs, dismiss, trackRun }
}
