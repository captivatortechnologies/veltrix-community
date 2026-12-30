import type { RunScope } from '@/components/shared/Pipeline/api/pipelineApi'

export type QueueView = 'approvals' | RunScope

export interface QueueFilterValues {
  search: string
  environmentId: string
  mine: boolean
}

export const QUEUE_KEY = ['pipeline-queue'] as const

export const SUMMARY_LINKS = {
  pendingApprovals: '/pipeline?view=approvals',
  activeDeployments: '/pipeline?view=active',
  failedDeployments: '/pipeline?view=failed',
  unresolvedDrifts: '/pipeline/drift',
} as const

export function queueFilters(params: URLSearchParams, view: QueueView): QueueFilterValues {
  return {
    search: params.get('q')?.trim() ?? '',
    environmentId: params.get('environmentId') ?? '',
    mine: view === 'approvals' && params.get('mine') === '1',
  }
}

export function queueUrl(target: QueueView, values: QueueFilterValues, lastWeek = false) {
  const p = new URLSearchParams({ view: target })
  if (target === 'failed' && lastWeek) p.set('days', '7')
  if (values.search) p.set('q', values.search)
  if (values.environmentId) p.set('environmentId', values.environmentId)
  if (target === 'approvals' && values.mine) p.set('mine', '1')
  return p
}

// Counts on the cards are global. Keep the operator's search when switching queues.
export function dashboardLinks(params: URLSearchParams, view: QueueView) {
  const filters = queueFilters(params, view)
  if (!filters.search && !filters.environmentId && !filters.mine) return SUMMARY_LINKS
  return {
    pendingApprovals: '/pipeline?' + queueUrl('approvals', filters),
    activeDeployments: '/pipeline?' + queueUrl('active', filters),
    failedDeployments: '/pipeline?' + queueUrl('failed', filters),
    unresolvedDrifts: SUMMARY_LINKS.unresolvedDrifts,
  }
}
