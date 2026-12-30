import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { GitBranch, RefreshCw } from 'lucide-react'
import { PipelineSummaryCards, DriftAlert, pipelineApi, PIPELINE_SUMMARY_QUERY_KEY } from '@/components/shared/Pipeline'
import { DRIFT_QUERY_KEY } from '@/components/shared/Pipeline/api/pipelineApi'
import { DataState, PageHeader } from './PipelineLayout'
import { RunDetails } from './RunDetails'
import { usePermissions } from '@/hooks/usePermissions'
import PipelineNav from './PipelineNav'
import { PipelineQueue } from './PipelineQueue'
import { getUser } from '@/services/authService'
import { Spinner } from '@/components/shared/Spinner'
import { dashboardLinks, QUEUE_KEY } from './queueLinks'
import { useDriftActions } from './useDriftActions'

const activeCards = { approvals: 'pendingApprovals', active: 'activeDeployments', failed: 'failedDeployments', paused: undefined } as const

export default function PipelineDashboard() {
  const [params] = useSearchParams()
  const client = useQueryClient()
  const { hasPermission } = usePermissions()
  const canWrite = hasPermission('configuration-canvas', 'write')
  const actions = useDriftActions()
  const summary = useQuery({
    queryKey: [...PIPELINE_SUMMARY_QUERY_KEY, getUser()?.customerId],
    queryFn: () => pipelineApi.getSummary(),
    staleTime: 0,
    refetchInterval: 30000,
    retry: false,
  })
  const drift = useQuery({
    queryKey: [...DRIFT_QUERY_KEY, getUser()?.customerId, 'preview'],
    staleTime: 0,
    queryFn: () => pipelineApi.getDriftRecords({ isResolved: false, limit: 5 }),
    retry: false,
    refetchInterval: 60000,
  })
  const selected = params.get('view')
  const view = selected === 'active' || selected === 'failed' || selected === 'paused' || selected === 'approvals'
    ? selected
    : params.get('mine') !== '1' && summary.data?.pendingApprovals === 0 && summary.data.activeDeployments > 0 ? 'active' : 'approvals'
  const deploymentId = params.get('deploymentId')
  const total = drift.data?.pagination.total ?? 0
  const records = drift.data?.data ?? []
  const refresh = () => {
    void actions.refresh()
    void client.invalidateQueries({ queryKey: QUEUE_KEY })
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <PipelineNav />
      <PageHeader inlineAction icon={<GitBranch className="h-6 w-6" />} title="Pipeline"
        description="Review changes and track deployments across apps."
        actions={
          <button onClick={refresh} disabled={summary.isFetching || drift.isFetching}
            className="flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-content-secondary hover:bg-surface-hover">
            {summary.isFetching || drift.isFetching ? <Spinner size="sm" /> : <RefreshCw size={16} aria-hidden="true" />} Refresh
          </button>
        }
      />
      <DataState status={summary.isError ? 'error' : summary.data ? 'ready' : 'loading'} error={summary.error}
        errorTitle="Pipeline unavailable" onRetry={() => void summary.refetch()} skeletonRows={1}>
        {summary.data && <PipelineSummaryCards summary={summary.data} links={dashboardLinks(params, view)} active={activeCards[view]} />}
      </DataState>
      {(!summary.isPending || selected) && <PipelineQueue view={view} />}
      <section aria-labelledby="open-drift-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="open-drift-title" className="text-lg font-semibold">Open drift incidents</h2>
          <Link className="text-sm font-medium text-amber-800 dark:text-amber-400" to="/pipeline/drift">
            {total > records.length ? `Latest ${records.length} of ${total} · View all` : 'View all drift'}
          </Link>
        </div>
        <DataState status={drift.isError ? 'error' : !drift.data ? 'loading' : records.length ? 'ready' : 'empty'}
          error={drift.error} errorTitle="Drift records unavailable" onRetry={() => void drift.refetch()}
          empty={{ title: 'No open drift incidents', description: 'Check individual configurations for their latest verification status.' }}>
          {records.map(record => <DriftAlert key={record.id} drift={record} busy={actions.busy} onResolve={canWrite ? actions.resolve : undefined} />)}
        </DataState>
      </section>
      {deploymentId && <RunDetails key={deploymentId} id={deploymentId} canWrite={canWrite} />}
    </div>
  )
}
