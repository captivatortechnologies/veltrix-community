import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { getUser } from '@/services/authService'
import { useDriftActions } from './useDriftActions'
import { DRIFT_QUERY_KEY } from '../../components/shared/Pipeline/api/pipelineApi'
import React, { useState, useEffect, useCallback } from 'react'
import {
  AlertTriangle,
  RefreshCw,
  Filter,
  Shield,
  ChevronLeft,
  ChevronRight,
  SearchCheck,
} from 'lucide-react'
import PipelineNav from './PipelineNav'
import { DRIFT_SEVERITY_CONFIG, DriftAlert, pipelineApi } from '../../components/shared/Pipeline'
import type {
  DriftSeverity,
} from '../../components/shared/Pipeline'
import { useToast } from '../../components/shared/Toast'
import { Spinner } from '../../components/shared/Spinner'
import { DataState, PageHeader, type DataStatus } from './PipelineLayout'
import { usePermissions } from '../../hooks/usePermissions'



type ResolvedFilter = 'unresolved' | 'resolved' | 'all'

const DriftOverview: React.FC = () => {
  const toast = useToast()
  const actions = useDriftActions()
  const [params, setParams] = useSearchParams()
  const { hasPermission } = usePermissions()
  const canWrite = hasPermission('configuration-canvas', 'write')
  const [checking, setChecking] = useState(false)
  const status = params.get('status')
  const resolvedFilter: ResolvedFilter = status === 'all' || status === 'resolved' ? status : 'unresolved'
  const level = params.get('severity')
  const severity = level === 'critical' || level === 'warning' || level === 'info' ? level : undefined
  const page = Math.max(1, Math.min(1000000, Math.trunc(Number(params.get('page'))) || 1))
  const { data: driftData, error, isFetching: loading, refetch } = useQuery({
    queryKey: [...DRIFT_QUERY_KEY, getUser()?.customerId, 'list', resolvedFilter, severity, page],
    staleTime: 0,
    queryFn: () => pipelineApi.getDriftRecords({
      isResolved: resolvedFilter === 'all' ? undefined : resolvedFilter === 'resolved',
      severity, page, limit: 15,
    }),
    retry: false,
  })

  const setPage = useCallback((next: number, replace = false) => {
    const updated = new URLSearchParams(params)
    if (next <= 1) updated.delete('page')
    else updated.set('page', String(next))
    setParams(updated, { replace })
  }, [params, setParams])

  const lastPage = driftData && Math.max(1, driftData.pagination.totalPages)
  useEffect(() => {
    if (lastPage && page > lastPage) setPage(lastPage, true)
  }, [lastPage, page, setPage])

  const filterBy = (key: 'status' | 'severity', value?: string) => {
    const updated = new URLSearchParams(params)
    updated.delete('page')
    if (value) updated.set(key, value)
    else updated.delete(key)
    setParams(updated)
  }

  const handleCheckNow = async () => {
    setChecking(true)
    try {
      const result = await pipelineApi.detectDrift()
      await actions.refresh()
      toast.success(
        `Checked — ${result.unresolved} unresolved drift record${result.unresolved !== 1 ? 's' : ''}.`,
      )
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to check for drift')
    } finally {
      setChecking(false)
    }
  }

  const recordsStatus: DataStatus = error
    ? 'error'
    : loading && !driftData
      ? 'loading'
      : driftData && driftData.data.length > 0
        ? 'ready'
        : 'empty'

  return (
    <div className="space-y-6">
      <PipelineNav />
      <PageHeader
        icon={<AlertTriangle className="w-7 h-7 text-warning" />}
        title="Configuration Drift"
        description="Monitor and resolve configuration drift across environments"
        actions={
          <>
            {canWrite && (
              <button
                onClick={() => void handleCheckNow()}
                disabled={checking || actions.busy}
                className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-primary-foreground bg-primary hover:bg-primary-hover disabled:opacity-60 rounded-lg transition-colors"
              >
                {checking ? (
                  <Spinner size="sm" />
                ) : (
                  <SearchCheck className="w-4 h-4" aria-hidden="true" />
                )}
                Check drift now
              </button>
            )}
            <button
              onClick={() => void refetch()}
              disabled={loading}
              className="flex items-center gap-2 px-3 py-2 text-sm text-content-secondary hover:bg-surface-hover rounded-lg transition-colors"
            >
              {loading ? (
                <Spinner size="sm" />
              ) : (
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
              )}
              Refresh
            </button>
          </>
        }
      />

      {/* Severity Summary */}
      {driftData && (
        <div className="space-y-2">
          <p className="text-xs text-content-secondary">
            {driftData.severityCounts ? 'Filter by severity across all pages' : 'Severity on this page'}
          </p>
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            {(['critical', 'warning', 'info'] as const).map(level => (
              <SeverityCard
                key={level}
                severity={level}
                count={driftData.severityCounts?.[level] ?? driftData.data.filter(d => d.severity === level).length}
                active={severity === level}
                onSelect={driftData.severityCounts ? () => filterBy('severity', severity === level ? undefined : level) : undefined}
              />
            ))}
          </div>
          {severity && <button className="text-sm text-amber-800 dark:text-amber-400" onClick={() => filterBy('severity')}>Clear severity filter</button>}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <Filter className="w-4 h-4 text-content-secondary" />
        <div className="flex rounded-lg border border-border overflow-hidden">
          {(['unresolved', 'resolved', 'all'] as ResolvedFilter[]).map((f) => (
            <button
              key={f}
              aria-pressed={resolvedFilter === f}
              onClick={() => filterBy('status', f)}
              className={`px-2 sm:px-4 py-2 text-sm font-medium capitalize transition-colors ${
                resolvedFilter === f
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-surface-raised text-content-secondary hover:bg-surface-hover'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        {driftData && (
          <span className="text-sm text-content-secondary">
            {driftData.pagination.total} record{driftData.pagination.total !== 1 ? 's' : ''}
          </span>
        )}
      </div>

      {/* Drift Records */}
      <DataState
        status={recordsStatus}
        error={error}
        errorTitle="Drift records unavailable"
        onRetry={() => void refetch()}
        loadingLabel="Loading drift records"
        empty={{
          icon: <Shield size={40} aria-hidden="true" />,
          title: severity ? 'No matching incidents' :
            resolvedFilter === 'unresolved'
              ? 'No unresolved drift detected'
              : resolvedFilter === 'resolved'
                ? 'No resolved drift records'
                : 'No drift records found',
          description:
            'This list shows recorded incidents. Use a configuration’s Drift tab to view its latest verification status.',
        }}
      >
        <div className="space-y-3">
          {driftData?.data.map((drift) => (
            <DriftAlert
              key={drift.id}
              drift={drift}
              busy={actions.busy || checking}
              onResolve={canWrite ? actions.resolve : undefined}
            />
          ))}
        </div>
      </DataState>

      {/* Pagination */}
      {driftData && driftData.pagination.totalPages > 1 && (
        <div className="flex flex-wrap gap-2 items-center justify-between">
          <p className="text-sm text-content-secondary">
            Page {driftData.pagination.page} of {driftData.pagination.totalPages}
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage(page - 1)}
              disabled={page <= 1}
              className="flex items-center gap-1 px-3 py-1.5 text-sm border border-border rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-surface-hover text-content-secondary"
            >
              <ChevronLeft className="w-4 h-4" /> Previous
            </button>
            <button
              onClick={() => setPage(page + 1)}
              disabled={page >= driftData.pagination.totalPages}
              className="flex items-center gap-1 px-3 py-1.5 text-sm border border-border rounded-lg disabled:opacity-50 disabled:cursor-not-allowed hover:bg-surface-hover text-content-secondary"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

interface SeverityCardProps {
  severity: DriftSeverity
  count: number
  active: boolean
  onSelect?: () => void
}

const SeverityCard: React.FC<SeverityCardProps> = ({ severity, count, active, onSelect }) => {
  const style = DRIFT_SEVERITY_CONFIG[severity]
  const Icon = style.icon
  return (
    <button type="button" disabled={!onSelect} aria-pressed={active} onClick={onSelect}
      className={`${style.bgColor} border ${style.borderColor} rounded-xl p-2 sm:p-4 flex items-center gap-2 text-left ${active ? 'ring-2 ring-primary' : ''}`}
    >
      <Icon className={`hidden sm:block w-5 h-5 ${style.textColor}`} aria-hidden="true" />
      <div>
        <p className={`text-2xl font-bold ${style.textColor}`}>{count}</p>
        <p className={`text-xs ${style.textColor}`}>{style.label}</p>
      </div>
    </button>
  )
}

export default DriftOverview
