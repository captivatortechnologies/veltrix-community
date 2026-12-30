// Keep the app dashboard, overview totals and pipeline links in agreement.
export const attentionStatuses = new Set([
  'CHANGES_REQUESTED', 'VALIDATION_FAILED', 'DEPLOYMENT_FAILED', 'DEPLOYMENT_PAUSED', 'ROLLED_BACK',
])
export const attentionOption = { value: 'attention', label: 'Needs attention' }

export function matchesStatus(status: string, filter: string | null) {
  if (!filter) return true
  return filter === attentionOption.value ? attentionStatuses.has(status) : filter === status
}

export function pipelinePath(appId: string, status?: string) {
  return '/apps/' + encodeURIComponent(appId) + '/pipeline' + (status ? '?status=' + encodeURIComponent(status) : '')
}

export function pipelineOptions(options: Array<{ value: string; label: string }>, current: string | null) {
  const result = [attentionOption, ...options]
  if (current && !result.some(option => option.value === current)) {
    result.push({ value: current, label: current.replace(/_/g, ' ').toLowerCase() })
  }
  return result
}
