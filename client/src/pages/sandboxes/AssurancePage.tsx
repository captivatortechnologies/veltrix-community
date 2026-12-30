import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useFeatureFlags } from '../../contexts/FeatureFlagContext'
import { sandboxApi, type Sandbox, type CollectorCheck, type CollectorRuntime } from '../../services/sandboxApi'
import { AssuranceCenter } from './AssuranceCenter'

export default function AssurancePage() {
  const { loading, isEnabled } = useFeatureFlags()
  const enabled = !loading && isEnabled('platform.sandbox')
  const [sandboxes, setSandboxes] = useState<Sandbox[] | null>()
  const [runtime, setRuntime] = useState<CollectorRuntime | null>()
  const [checks, setChecks] = useState<CollectorCheck[] | null>(null)
  useEffect(() => {
    if (!enabled) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const [data, status] = await Promise.all([
          sandboxApi.collectorChecks().catch(() => null),
          sandboxApi.collectorRuntime().catch(() => null),
        ])
        if (active) {
          setChecks(data)
          setRuntime(status)
        }
      } catch {
        if (active) setChecks(null)
      } finally {
        if (active) timer = setTimeout(refresh, 60000)
      }
    }
    void refresh()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    sandboxApi
      .list()
      .then((data) => {
        if (!cancelled) setSandboxes(data)
      })
      .catch(() => {
        if (!cancelled) setSandboxes(null)
      })
    return () => {
      cancelled = true
    }
  }, [enabled])
  if (!loading && !enabled) return <Navigate to="/sandboxes" replace />
  if (loading || sandboxes === undefined) return <p role="status">Loading assurance results…</p>
  return <AssuranceCenter edition="Community" sandboxes={sandboxes} checks={checks} runtime={runtime} />
}
