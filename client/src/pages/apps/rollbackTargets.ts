import type { CanvasDeployment } from './appConfigResources'

export function environmentName(row: CanvasDeployment) {
  return row.environment?.name || row.environmentId || 'Unknown environment'
}

export function deploymentTime(row: CanvasDeployment) {
  const date = row.startedAt || row.completedAt
  return date ? new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Time unavailable'
}

/** The API returns newest first. Never reach past a rollback or active run to an older success. */
export function rollbackChoices(rows: CanvasDeployment[]) {
  const seen = new Set<string>()
  return rows.filter(row => {
    const environment = row.environmentId
    if (!environment || seen.has(environment) || row.status === 'FAILED') return false
    seen.add(environment)
    return row.status === 'SUCCEEDED' && (!!row.previousDeploymentId || row.canRemoveCreatedGroups === true || row.canRemoveCreatedLinks === true || !!row.creationRollback)
  })
}

export function sameTarget(rows: CanvasDeployment[], target: CanvasDeployment) {
  return rollbackChoices(rows).some(row =>
    row.id === target.id && row.environmentId === target.environmentId &&
    row.previousDeploymentId === target.previousDeploymentId &&
    row.canRemoveCreatedGroups === target.canRemoveCreatedGroups && row.creationRollback === target.creationRollback && row.canRemoveCreatedLinks === target.canRemoveCreatedLinks,
  )
}
