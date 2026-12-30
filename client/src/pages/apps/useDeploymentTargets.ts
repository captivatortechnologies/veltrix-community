import { useEffect, useState } from 'react'
import { appService } from '../../services/appService'
import { fetchComponents, type PlatformComponent } from './appConfigResources'

interface Targets {
  appId: string
  components: PlatformComponent[]
  descriptions: Record<string, string | undefined>
  componentTypesByEntity: Record<string, string[]>
}

export function useDeploymentTargets(appId: string, ready: boolean) {
  const [targets, setTargets] = useState<Targets>()
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!ready) return
    let active = true
    setFailed(false)
    setTargets(undefined)
    void Promise.all([fetchComponents(), appService.getAppDetail(appId)])
      .then(([components, detail]) => {
        if (!active) return
        const componentTypesByEntity: Record<string, string[]> = {}
        for (const ct of detail.configurationTypes) componentTypesByEntity[ct.id] = ct.componentTypes ?? []
        const descriptions = Object.fromEntries(detail.configurationTypes.map(ct => [ct.id, ct.description]))
        setTargets({ appId, components, componentTypesByEntity, descriptions })
      })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [appId, ready, attempt])

  const current = targets?.appId === appId ? targets : undefined
  return {
    components: current?.components ?? [],
    descriptions: current?.descriptions ?? {},
    componentTypesByEntity: current?.componentTypesByEntity ?? {},
    targetBlock: failed ? 'Could not verify deployment connections' : current ? null : 'Checking deployment connections',
    failed,
    retry: () => setAttempt(n => n + 1),
  }
}
