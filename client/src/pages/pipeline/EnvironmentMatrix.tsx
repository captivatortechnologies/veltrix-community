import React, { useState, useEffect } from 'react'
import {
  Grid3X3,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Clock,
  Pause,
  ArrowRightCircle,
  Minus,
  Loader2,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { DeploymentStatusBadge } from '../../components/shared/Pipeline'
import PipelineNav from './PipelineNav'
import {
  PipelineStatusBadge,
  pipelineApi,
} from '../../components/shared/Pipeline'
import type {
  EnvironmentMatrixResponse,
  DeploymentStatus,
} from '../../components/shared/Pipeline'
import { Spinner } from '../../components/shared/Spinner'
import { DataState, PageHeader } from './PipelineLayout'

const EnvironmentMatrix: React.FC = () => {
  const [data, setData] = useState<EnvironmentMatrixResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  const fetchData = async () => {
    setLoading(true)
    setError(null)
    try {
      const result = await pipelineApi.getEnvironmentMatrix()
      setData(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load environment matrix')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchData()
  }, [])

  const filteredMatrix = data?.matrix.filter((row) => {
    if (!filter) return true
    const q = filter.toLowerCase()
    return (
      row.canvas.name.toLowerCase().includes(q) ||
      row.canvas.toolType.toLowerCase().includes(q) ||
      row.canvas.entityType.toLowerCase().includes(q)
    )
  })

  return (
    <div className="space-y-6">
      <PipelineNav />
      <PageHeader
        icon={<Grid3X3 className="w-7 h-7" />}
        title="Deployment matrix"
        description="What's deployed where across all environments"
        actions={
          <>
            <input
              type="text"
              placeholder="Filter canvases..."
              aria-label="Filter canvases"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className="min-w-0 w-full sm:w-auto px-3 py-2 text-sm border border-border rounded-lg bg-surface-raised text-content-primary placeholder-content-tertiary focus:ring-2 focus:ring-focus focus:border-transparent"
            />
            <button
              onClick={fetchData}
              disabled={loading}
              className="flex items-center gap-2 px-3 py-2 text-sm text-content-secondary hover:bg-surface-hover rounded-lg transition-colors"
            >
              {loading ? <Spinner size="sm" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}
              Refresh
            </button>
          </>
        }
      />

      {/* Matrix Table */}
      {error ? (
        <DataState
          status="error"
          error={error}
          errorTitle="Environment matrix unavailable"
          onRetry={() => void fetchData()}
        />
      ) : loading && !data ? (
        <DataState status="loading" loadingLabel="Loading environment matrix" skeletonRows={5} />
      ) : data && data.environments.length > 0 && filteredMatrix ? (
        <div className="bg-surface-raised rounded-lg border border-border overflow-x-auto">
          <table className="block w-full text-sm sm:table">
            <thead className="max-sm:sr-only">
              <tr className="border-b border-border">
                <th className="text-left px-4 py-3 font-semibold text-content-primary sticky left-0 bg-surface-raised z-10 min-w-[240px]">
                  Configuration Canvas
                </th>
                {data.environments.map((env) => (
                  <th
                    key={env.id}
                    className="text-center px-4 py-3 font-semibold text-content-primary min-w-[150px]"
                  >
                    {env.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="block divide-y divide-border sm:table-row-group">
              {filteredMatrix.length === 0 ? (
                <tr>
                  <td
                    colSpan={data.environments.length + 1}
                    className="px-4 py-8 text-center text-content-secondary"
                  >
                    No canvases match your filter
                  </td>
                </tr>
              ) : (
                filteredMatrix.map((row) => (
                  <tr key={row.canvas.id} className="block hover:bg-surface-hover sm:table-row">
                    {/* Canvas info column */}
                    <td className="block px-4 py-3 bg-surface sm:table-cell sm:sticky left-0 sm:bg-surface-raised z-10 [overflow-wrap:anywhere]">
                      <div className="flex flex-col gap-1">
                        <span className="font-medium text-content-primary">{row.canvas.name}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-xs text-content-secondary">
                            {row.canvas.toolType} / {row.canvas.entityType}
                          </span>
                          <PipelineStatusBadge status={row.canvas.status} size="sm" />
                        </div>
                      </div>
                    </td>

                    {/* Environment cells */}
                    {row.environments.map((env) => (
                      <td key={env.environmentId} className="flex items-center justify-between gap-3 border-t border-border px-4 py-3 text-center sm:table-cell sm:border-0">
                        <span className="text-left font-medium sm:hidden [overflow-wrap:anywhere]">{env.environmentName}</span>
                        {env.deployment ? (
                          <Link
                            to={`/pipeline?deploymentId=${encodeURIComponent(env.deployment.id)}`}
                            aria-label={`View deployment of ${row.canvas.name} in ${env.environmentName}, ${env.deployment.status.replace(/_/g, ' ')}`}
                            className="block rounded-lg hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-primary"
                          >
                            <MatrixCell deployment={env.deployment} />
                          </Link>
                        ) : (
                          <div className="flex items-center justify-center">
                            <Minus className="w-4 h-4 text-content-disabled" /><span className="sr-only">Not deployed</span>
                          </div>
                        )}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-surface border border-border rounded-lg p-8 text-center">
          <Grid3X3 className="w-10 h-10 text-content-secondary mx-auto mb-3" />
          <p className="text-content-secondary font-medium">No deployment data yet</p>
          <p className="text-sm text-content-secondary mt-1">
            Deploy configuration canvases to see the environment matrix
          </p>
        </div>
      )}

      {/* Legend */}
      <div className="bg-surface-raised rounded-lg border border-border p-4">
        <h3 className="text-sm font-medium text-content-secondary mb-3">Legend</h3>
        <div className="flex flex-wrap gap-4 text-xs text-content-secondary">
          <span className="flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-success" /> Succeeded
          </span>
          <span className="flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 text-amber-800 dark:text-amber-400" /> In Progress
          </span>
          <span className="flex items-center gap-1.5">
            <Pause className="w-3.5 h-3.5 text-warning" /> Paused
          </span>
          <span className="flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-danger" /> Failed
          </span>
          <span className="flex items-center gap-1.5">
            <ArrowRightCircle className="w-3.5 h-3.5 text-warning" /> Rolling Back
          </span>
          <span className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-content-secondary" /> Queued
          </span>
          <span className="flex items-center gap-1.5">
            <Minus className="w-3.5 h-3.5 text-content-disabled" /> Not Deployed
          </span>
        </div>
      </div>
    </div>
  )
}

interface MatrixCellProps {
  deployment: {
    id: string
    status: DeploymentStatus
    strategy: DeploymentStrategy
    healthScore: number | null
    startedAt: string
    completedAt: string | null
  }
}
import type { DeploymentStrategy } from '../../components/shared/Pipeline'

const MatrixCell: React.FC<MatrixCellProps> = ({ deployment }) => {
  const timeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime()
    const mins = Math.floor(diff / 60000)
    if (mins < 60) return `${mins}m ago`
    const hours = Math.floor(mins / 60)
    if (hours < 24) return `${hours}h ago`
    const days = Math.floor(hours / 24)
    return `${days}d ago`
  }

  return (
    <div className="flex flex-col items-end sm:items-center gap-1">
      <DeploymentStatusBadge status={deployment.status} />
      <div className="flex items-center gap-2 text-[10px] text-content-secondary">
        <span>{deployment.strategy}</span>
        {deployment.healthScore !== null && (
          <span
            className={
              deployment.healthScore >= 90
                ? 'text-success'
                : deployment.healthScore >= 70
                  ? 'text-warning'
                  : 'text-danger'
            }
          >
            {deployment.healthScore}%
          </span>
        )}
      </div>
      <span className="text-[10px] text-content-secondary">
        {timeAgo(deployment.completedAt || deployment.startedAt)}
      </span>
    </div>
  )
}

export default EnvironmentMatrix
