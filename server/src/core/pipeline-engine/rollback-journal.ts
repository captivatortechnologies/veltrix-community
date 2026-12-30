import type { ComponentRef } from './types'

// Each step holds the handler's undo data for a single target. Canary stages
// may touch the same target more than once and must unwind in reverse order.
interface Step {
  componentId: string
  hostname?: string
  payload: unknown
}

interface Journal {
  veltrixUndoVersion: 1
  steps: Step[]
}

export function readJournal(value: unknown): Journal | null {
  if (!value || typeof value !== 'object' || !('veltrixUndoVersion' in value)) return null
  const data = value as Journal
  if (
    data.veltrixUndoVersion !== 1 ||
    !Array.isArray(data.steps) ||
    !data.steps.every(
      (step) =>
        typeof step?.componentId === 'string' &&
        step.componentId &&
        'payload' in step &&
        (step.hostname === undefined || typeof step.hostname === 'string'),
    )
  ) {
    throw new Error('Invalid rollback journal. Verify the deployment before recovery.')
  }
  return data
}

export function appendStep(
  prior: unknown,
  componentId: string,
  payload: unknown,
  hostname?: string,
): Journal {
  const journal = readJournal(prior)
  if (prior != null && !journal)
    throw new Error('A legacy deployment cannot be extended safely. Start a new run.')
  return {
    veltrixUndoVersion: 1,
    steps: [...(journal?.steps ?? []), { componentId, hostname, payload: payload ?? null }],
  }
}

// Keep the app-facing API compatible. Never give one target another target's IDs.
export function componentPayload(value: unknown, componentId?: string, hostname?: string): unknown {
  const journal = readJournal(value)
  if (!journal) return value ?? undefined
  if (!componentId) return undefined
  const matching = journal.steps.filter((step) => step.componentId === componentId)
  // A single account connection can serve several independently managed domains.
  if (!hostname && new Set(matching.map((step) => step.hostname)).size > 1) return undefined
  return (
    matching.reverse().find((step) => !hostname || step.hostname === undefined || step.hostname === hostname)
      ?.payload ?? undefined
  )
}

export function rollbackPlan(value: unknown, components: ComponentRef[], automatic: boolean) {
  const journal = readJournal(value)
  if (!journal) {
    if (automatic || components.length !== 1) {
      throw new Error('Cannot safely match legacy rollback data to the affected targets.')
    }
    return [{ component: components[0], payload: value }]
  }
  if (!journal.steps.length) throw new Error('No changes were recorded for this deployment.')
  return [...journal.steps].reverse().map(({ componentId, hostname, payload }) => {
    const matches = components.filter(
      (c) => c.id === componentId && (hostname === undefined || c.hostname === hostname),
    )
    if (matches.length > 1)
      throw new Error('Ambiguous rollback target. Verify the recorded domains before recovery.')
    const component = matches[0]
    if (!component) throw new Error('A recorded rollback target is no longer available in this environment.')
    return { component, payload }
  })
}
