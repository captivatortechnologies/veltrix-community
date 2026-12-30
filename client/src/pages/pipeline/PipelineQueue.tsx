import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { DataState } from './PipelineLayout'
import { DeploymentStatusBadge, pipelineApi, PIPELINE_SUMMARY_QUERY_KEY } from '@/components/shared/Pipeline'
import { configurationCanvasApi, type ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import { ReviewsDrawer } from '../apps/reviews/ReviewsDrawer'
import { fetchTags, fetchUsers } from '../apps/appConfigResources'
import { QueueFilters } from './QueueFilters'
import { QUEUE_KEY, queueFilters, queueUrl, type QueueView } from './queueLinks'
import { getUser } from '@/services/authService'

const titles = {
  approvals: 'Pending approvals',
  failed: 'Failed deployments',
  active: 'Active deployments',
  paused: 'Paused deployments',
}
const actionClass = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium text-amber-800 dark:text-amber-400 hover:bg-surface-hover'
const rowClass = 'grid grid-cols-[minmax(0,1fr)_auto] gap-2 px-4 py-3 text-sm items-center sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] [overflow-wrap:anywhere]'

export function PipelineQueue({ view }: { view: QueueView }) {
  const client = useQueryClient()
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Math.min(1000000, Math.trunc(Number(params.get('page'))) || 1))
  const week = view === 'failed' && params.get('days') === '7'
  const filters = queueFilters(params, view)
  const { search, environmentId, mine } = filters
  const filtered = Boolean(search || environmentId || mine)
  const criteria = {
    ...(search && { search }),
    ...(environmentId && { environmentId }),
  }
  const [review, setReview] = useState<ConfigurationCanvasListItem | null>(null)
  const currentUserId = getUser()?.id?.toString()
  const query = useQuery({
    queryKey: [...QUEUE_KEY, getUser()?.customerId, currentUserId, view, page, week, filters],
    staleTime: 0,
    queryFn: async () => view === 'approvals'
      ? { kind: 'approvals' as const, ...await configurationCanvasApi.getPage({
          status: 'PENDING_APPROVAL', page, limit: 10, ...criteria, ...(mine && { mine }),
        }) }
      : { kind: 'runs' as const, ...await pipelineApi.listDeployments(view, page, week, criteria) },
    retry: false,
    refetchInterval: view === 'active' ? 15000 : 60000,
  })
  const result = query.data
  const pagination = query.isError ? undefined : result?.pagination
  const scopeLabel = {
    approvals: mine ? 'My reviews' : 'Team reviews',
    failed: week ? 'Last 7 days' : 'All time',
    paused: 'Paused runs',
    active: 'Active runs',
  }[view]
  const countLabel = filtered
    ? (pagination?.total === 1 ? 'match' : 'matches')
    : (pagination?.total === 1 ? 'item' : 'items')
  const pageUrl = (next: number) => {
    const p = new URLSearchParams(params)
    p.set('view', view)
    if (next === 1) p.delete('page')
    else p.set('page', String(next))
    p.delete('deploymentId')
    return p
  }

  const lastPage = pagination && Math.max(1, pagination.totalPages)
  useEffect(() => {
    if (lastPage && page > lastPage) {
      const p = new URLSearchParams(params)
      p.set('page', String(lastPage))
      setParams(p, { replace: true })
    }
  }, [lastPage, page, params, setParams])

  return (
    <section aria-labelledby="queue-title" className="rounded-2xl bg-surface-raised border border-border shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-4 pb-3">
        <div>
          <h2 id="queue-title" className="text-lg font-semibold">{titles[view]}</h2>
          <p className="text-xs text-content-secondary" aria-live="polite">
            {scopeLabel}{pagination && ` · ${pagination.total} ${countLabel}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm font-medium text-amber-800 dark:text-amber-400">
          {view === 'failed' && (
            <Link to={'?' + queueUrl('failed', filters, !week)}>{week ? 'Show all time' : 'Last 7 days'}</Link>
          )}
          <Link to={'?' + queueUrl(view === 'paused' ? 'active' : 'paused', filters)}>{view === 'paused' ? 'View active' : 'View paused'}</Link>
        </div>
      </div>
      <QueueFilters key={view} approvals={view === 'approvals'} filters={filters}
        onChange={(values, replace) => setParams(queueUrl(view, values, week), { replace })} />
      <DataState
        status={query.isError ? 'error' : !result ? 'loading' : result.data.length ? 'ready' : 'empty'}
        errorTitle="Queue unavailable" error={query.error} onRetry={() => void query.refetch()}
        empty={filtered ? {
          title: 'No matches in this queue',
          description: 'Try another search or clear the filters to see all items in this queue.',
        } : { title: `No ${titles[view].toLowerCase()}${week ? ' in the last 7 days' : ''}` }}
        skeletonRows={2}
      >
        <ul className="divide-y divide-border">
          {result?.kind === 'approvals' ? result.data.map(config => (
            <li key={config.id} className={rowClass}>
              <div>
                <p className="font-semibold">{config.name}</p>
                <p className="text-xs text-content-secondary">{config.toolType} · {config.tags?.map(t => t.tag?.name).filter(Boolean).join(', ') || 'No environment assigned'}</p>
              </div>
              <div className="text-xs text-content-secondary">
                {config.approvalSummary && config.approvalSummary.total > 0 && <p>Approved {config.approvalSummary.approved}/{config.approvalSummary.total}</p>}
                <p>Updated {new Date(config.updatedAt).toLocaleDateString()}</p>
              </div>
              <button className={actionClass + ' col-span-2 sm:col-span-1'} onClick={() => setReview(config)} aria-label={`Review ${config.name}`}>
                Review <ArrowRight size={15} aria-hidden="true" />
              </button>
            </li>
          )) : result?.data.map(run => {
            const link = pageUrl(page)
            link.set('deploymentId', run.id)
            return (
              <li key={run.id} className={rowClass}>
                <div>
                  <p className="font-semibold">{run.canvas.name}</p>
                  <p className="text-xs text-content-secondary">{run.canvas.toolType} · {run.environment.name} · {run.id.slice(0, 8)}</p>
                </div>
                <div>
                  <DeploymentStatusBadge status={run.status} />
                  <p className="mt-1 text-xs text-content-secondary">{new Date(run.startedAt).toLocaleString()}</p>
                </div>
                <Link to={`?${link}`} className={actionClass + ' col-span-2 sm:col-span-1'} aria-label={`View run for ${run.canvas.name} in ${run.environment.name}, ${run.id}`}>
                  {view === 'failed' ? 'Review failure' : view === 'paused' ? 'Review pause' : 'View run'} <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </li>
            )
          })}
        </ul>
      </DataState>
      {pagination && pagination.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
          <button className={actionClass} disabled={page === 1} onClick={() => setParams(pageUrl(page - 1))}>Previous</button>
          Page {page} of {pagination.totalPages}
          <button className={actionClass} disabled={page >= pagination.totalPages} onClick={() => setParams(pageUrl(page + 1))}>Next</button>
        </div>
      )}
      {review && <ReviewsDrawer
        config={review} currentUserId={currentUserId} fetchTags={fetchTags} fetchUsers={fetchUsers}
        onClose={() => setReview(null)}
        onChanged={() => {
          void client.invalidateQueries({ queryKey: QUEUE_KEY })
          void client.invalidateQueries({ queryKey: PIPELINE_SUMMARY_QUERY_KEY })
        }}
      />}
    </section>
  )
}
