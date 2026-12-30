import { useEffect, useMemo, useState } from 'react'
import { configurationCanvasApi } from '@/components/shared/ConfigurationCanvas'
import { appService, type EnabledApp } from '../../../services/appService'
import { fetchComponents, fetchTags, type PlatformComponent } from '../appConfigResources'
import type { ConfigurationCanvasListItem as ConfigItem } from '@/components/shared/ConfigurationCanvas'
import { buildReadiness, pipelineCounts, type ConfigTypeEntry } from './readiness'

interface DetailConfigType {
  id: string
  name: string
  description?: string
  componentTypes?: string[]
}

interface Loaded {
  appId: string
  unavailable: string[]

  environmentCount: number
  components: PlatformComponent[]
  configurations: ConfigItem[]
  detailTypes: DetailConfigType[]
}

/**
 * Everything the shared Overview and Setup Guide show about THIS tenant's use
 * of an app: readiness steps, pipeline counts and its configuration types with
 * how many configurations each holds. Each source fails soft — a missing one
 * degrades its own section instead of blanking the page.
 */
export function useAppOverviewData(app: EnabledApp | undefined) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const appId = app?.appId
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!appId) return
    let active = true
    setLoaded(null)
    void Promise.allSettled([
      fetchTags(true),
      fetchComponents(),
      configurationCanvasApi.getAll({ toolType: appId }),
      appService.getAppDetail(appId),
    ]).then(([tags, components, configurations, detail]) => {
      if (!active) return
      const results = [tags, components, configurations, detail]
      const unavailable = ['environments', 'connections', 'configurations', 'app details']
        .filter((_, index) => results[index].status === 'rejected')
      setLoaded({
        appId, unavailable,
        environmentCount: tags.status === 'fulfilled' ? tags.value.length : 0,
        components: components.status === 'fulfilled' ? components.value : [],
        configurations: configurations.status === 'fulfilled' ? configurations.value : [],
        detailTypes: detail.status === 'fulfilled' ? detail.value.configurationTypes : [],
      })
    })
    return () => {
      active = false
    }
  }, [appId, attempt])

  return useMemo(() => {
    if (!app || !loaded || loaded.appId !== app.appId) return { isLoading: true as const }
    const detailById = new Map(loaded.detailTypes.map((t) => [t.id, t]))
    const configTypes: ConfigTypeEntry[] = app.configurationTypes.map((ct) => ({
      id: ct.id,
      name: ct.name,
      group: ct.group,
      description: detailById.get(ct.id)?.description,
      count: loaded.configurations.filter((c) => c.entityType === ct.id).length,
    }))
    return {
      isLoading: false as const,
      unavailable: loaded.unavailable,
      retry: () => setAttempt(value => value + 1),
      configTypes,
      counts: pipelineCounts(loaded.configurations),
      steps: buildReadiness({
        appId: app.appId,
        pages: app.pages ?? [],
        configTypes: app.configurationTypes.map((ct) => ({
          id: ct.id,
          componentTypes: detailById.get(ct.id)?.componentTypes,
        })),
        environmentCount: loaded.environmentCount,
        components: loaded.components,
        configurations: loaded.configurations,
      }),
    }
  }, [app, loaded])
}
