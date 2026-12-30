import { useEffect, useState } from 'react'
import { configurationCanvasApi, type ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas'

type Result = { appId: string; rows?: ConfigurationCanvasListItem[]; failed?: boolean }

/** Never display the previous app's rows while the selected app is loading. */
export function useAppConfigurations(appId?: string) {
  const [result, setResult] = useState<Result>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!appId) return
    let active = true
    setResult(undefined)
    configurationCanvasApi.getAll({ toolType: appId }).then(items => {
      if (active) setResult({ appId, rows: items.filter(item => item.toolType === appId)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) })
    }).catch(() => { if (active) setResult({ appId, failed: true }) })
    return () => { active = false }
  }, [appId, revision])

  const current = appId && result?.appId === appId ? result : undefined
  return {
    rows: current?.rows,
    failed: current?.failed ?? false,
    retry: () => setRevision(value => value + 1),
  }
}
