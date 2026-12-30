import { attentionStatuses } from '../pipelineStatus'
import type { AppPageDeclaration } from '../../../../../shared/types/app'
import type { PlatformComponent } from '../appConfigResources'
import type { ConfigurationCanvasListItem as ConfigItem } from '@/components/shared/ConfigurationCanvas'

export type ReadinessStepId = 'environment' | 'connection' | 'configuration' | 'deployment'

export interface ReadinessStep {
  id: ReadinessStepId
  title: string
  description: string
  done: boolean
  /** Where the step is completed; absent when the app offers no page for it. */
  href?: string
  actionLabel: string
}

export interface ConfigTypeTargets {
  id: string
  componentTypes?: string[]
}

export interface ReadinessInput {
  appId: string
  pages: AppPageDeclaration[]
  configTypes: ConfigTypeTargets[]
  environmentCount: number
  components: PlatformComponent[]
  configurations: ConfigItem[]
}

const DEPLOYED_STATUSES = new Set(['DEPLOYED'])

/** The app page where its deploy targets are registered, if it declares one. */
export function targetsPage(pages: AppPageDeclaration[]): { path: string; noun: string } | null {
  if (pages.some((p) => p.path === '/access-servers')) return { path: '/access-servers', noun: 'access server' }
  if (pages.some((p) => p.path === '/connections')) return { path: '/connections', noun: 'connection' }
  return null
}

/** Registered components whose type matches any target type the app's configuration types declare. */
export function appTargets(components: PlatformComponent[], configTypes: ConfigTypeTargets[]): PlatformComponent[] {
  const wanted = new Set(configTypes.flatMap((ct) => ct.componentTypes ?? []))
  if (wanted.size === 0) return []
  return components.filter((c) => (Array.isArray(c.type) ? c.type : [c.type]).some((t: string | undefined) =>
    t && [...wanted].some((w) => t.includes(w))))
}

/**
 * The path from a freshly enabled app to its first deployment, in order. The
 * connection step is omitted for an app whose configuration types declare no
 * target type, since nothing can be checked for it.
 */
export function buildReadiness(input: ReadinessInput): ReadinessStep[] {
  const { appId, pages, configTypes, environmentCount, components, configurations } = input
  const base = `/apps/${appId}`
  const targets = targetsPage(pages)
  const needsTarget = configTypes.some((ct) => (ct.componentTypes ?? []).length > 0)
  const noun = targets?.noun ?? 'connection'

  const steps: ReadinessStep[] = [
    {
      id: 'environment',
      title: 'Create an environment',
      description: 'Environments (for example Production or Staging) are where configurations are deployed.',
      done: environmentCount > 0,
      href: '/environments',
      actionLabel: 'Open Environments',
    },
  ]

  if (needsTarget) {
    steps.push({
      id: 'connection',
      title: `Add ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`,
      description: `Register the system this app deploys to, and the credentials it uses.`,
      done: appTargets(components, configTypes).length > 0,
      href: targets ? `${base}${targets.path}` : undefined,
      actionLabel: `Add ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}`,
    })
  }

  steps.push(
    {
      id: 'configuration',
      title: 'Create a configuration',
      description: 'Author your first configuration in the canvas, then validate it.',
      done: configurations.length > 0,
      href: configTypes[0] ? `${base}/config/${configTypes[0].id}?new=1` : undefined,
      actionLabel: 'New configuration',
    },
    {
      id: 'deployment',
      title: 'Deploy it',
      description: 'Get it approved and deploy it to an environment from the pipeline.',
      done: configurations.some((c) => DEPLOYED_STATUSES.has(c.status)),
      href: `${base}/pipeline`,
      actionLabel: 'Open Pipeline',
    },
  )
  return steps
}

export interface PipelineCounts {
  total: number
  awaitingApproval: number
  readyToDeploy: number
  deployed: number
  failed: number
}

export function pipelineCounts(configurations: ConfigItem[]): PipelineCounts {
  const count = (...statuses: string[]) => configurations.filter((c) => statuses.includes(c.status)).length
  return {
    total: configurations.length,
    awaitingApproval: count('PENDING_APPROVAL'),
    readyToDeploy: count('APPROVED'),
    deployed: count('DEPLOYED'),
    failed: count(...attentionStatuses),
  }
}

export interface ConfigTypeEntry {
  id: string
  name: string
  description?: string
  group?: string
  count: number
}

/** Configuration types matching `query`, clustered by their manifest group in first-seen order. */
export function groupConfigTypes(
  types: ConfigTypeEntry[],
  query: string,
): Array<{ group: string | null; types: ConfigTypeEntry[] }> {
  const q = query.trim().toLowerCase()
  const matching = q
    ? types.filter((t) => `${t.name} ${t.description ?? ''} ${t.group ?? ''}`.toLowerCase().includes(q))
    : types
  const groups = new Map<string | null, ConfigTypeEntry[]>()
  for (const type of matching) {
    const key = type.group ?? null
    groups.set(key, [...(groups.get(key) ?? []), type])
  }
  return [...groups.entries()].map(([group, grouped]) => ({ group, types: grouped }))
}
