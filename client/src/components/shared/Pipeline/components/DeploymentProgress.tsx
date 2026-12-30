import React from 'react'
import { HeartPulse, AlertTriangle, Server, RotateCcw } from 'lucide-react'
import DeploymentStatusBadge from './DeploymentStatusBadge'
import type { Deployment } from '../api/pipelineApi'

interface DeploymentProgressProps {
  deployment: Deployment
  children?: React.ReactNode
  onPause?: () => void
  onResume?: () => void
  onRollback?: () => void
}

const DeploymentProgress: React.FC<DeploymentProgressProps> = ({
  deployment,
  children,
  onPause,
  onResume,
  onRollback,
}) => {
  const isActive = ['IN_PROGRESS', 'HEALTH_CHECKING'].includes(deployment.status)
  const isPaused = deployment.status === 'PAUSED'
  const isComplete = ['SUCCEEDED', 'FAILED', 'ROLLED_BACK'].includes(deployment.status)

  const strategyLabel = {
    DIRECT: 'Direct Deploy',
    CANARY: 'Canary',
    BLUE_GREEN: 'Blue/Green',
    ROLLING: 'Rolling',
  }[deployment.strategy]

  return (
    <div className="bg-surface-raised rounded-lg border border-border p-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-3">
          <DeploymentStatusBadge status={deployment.status} />
          <span className="text-sm text-content-secondary">
            {strategyLabel}
          </span>
          {deployment.environment && (
            <span className="text-xs px-2 py-0.5 rounded bg-surface-hover text-content-secondary">
              {deployment.environment.name}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {isActive && onPause && (
            <button
              onClick={onPause}
              className="text-xs px-2 py-1 rounded text-amber-700 dark:text-amber-400 hover:bg-warning-subtle"
            >
              Pause
            </button>
          )}
          {isPaused && onResume && (
            <button
              onClick={onResume}
              className="text-xs px-2 py-1 rounded text-primary hover:bg-primary-subtle"
            >
              Resume
            </button>
          )}
          {isComplete && deployment.status === 'SUCCEEDED' && onRollback && (
            <button
              onClick={onRollback}
              className="text-xs px-2 py-1 rounded text-amber-700 dark:text-amber-400 hover:bg-warning-subtle flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              Rollback
            </button>
          )}
        </div>
      </div>

      {children}

      {/* Metrics row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mt-3 empty:hidden">
        {deployment.canaryPercent !== null && deployment.canaryPercent !== undefined && (
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-content-secondary" />
            <div>
              <p className="text-xs text-content-secondary">Canary</p>
              <p className="text-sm font-medium text-content-primary">
                {deployment.canaryPercent}%
              </p>
            </div>
          </div>
        )}
        {deployment.healthScore !== null && deployment.healthScore !== undefined && (
          <div className="flex items-center gap-2">
            <HeartPulse className={`w-4 h-4 ${
              deployment.healthScore >= 80
                ? 'text-success'
                : deployment.healthScore >= 50
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-danger'
            }`} />
            <div>
              <p className="text-xs text-content-secondary">Health</p>
              <p className="text-sm font-medium text-content-primary">
                {deployment.healthScore}%
              </p>
            </div>
          </div>
        )}
        {deployment.errorRate !== null && deployment.errorRate !== undefined && (
          <div className="flex items-center gap-2">
            <AlertTriangle className={`w-4 h-4 ${
              deployment.errorRate > 5 ? 'text-danger' : 'text-content-secondary'
            }`} />
            <div>
              <p className="text-xs text-content-secondary">Error Rate</p>
              <p className="text-sm font-medium text-content-primary">
                {deployment.errorRate.toFixed(1)}%
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Progress bar for canary */}
      {deployment.strategy === 'CANARY' && deployment.canaryPercent !== null && deployment.canaryPercent !== undefined && (
        <div className="mb-3">
          <div className="w-full bg-surface-sunken rounded-full h-2">
            <div
              className={`h-2 rounded-full transition-all duration-500 ${
                deployment.status === 'FAILED' ? 'bg-danger' : 'bg-success'
              }`}
              style={{ width: `${deployment.canaryPercent}%` }}
            />
          </div>
        </div>
      )}

      {/* Deployment logs */}
      {deployment.logs && deployment.logs.length > 0 && (
        <div className="mt-3 pt-3 border-t border-border">
          <p className="text-xs font-medium text-content-secondary mb-2">
            Recent logs
          </p>
          <div role="region" aria-label="Recent logs" tabIndex={0} className="space-y-1.5 max-h-40 overflow-y-auto rounded-lg bg-surface-sunken p-3">
            {deployment.logs.map((log) => (
              <div
                key={log.id}
                className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-2 text-xs [overflow-wrap:anywhere]"
              >
                <span className="text-content-secondary shrink-0">
                  {new Date(log.timestamp).toLocaleTimeString()}
                </span>
                <span className={
                  log.level === 'error'
                    ? 'text-danger'
                    : log.level === 'warn'
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-content-secondary'
                }>
                  <span className="sr-only">{log.level} </span>{log.message}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Footer: triggered by + timing */}
      <div className="mt-3 pt-2 border-t border-border flex flex-wrap items-center justify-between gap-2 [overflow-wrap:anywhere] text-xs text-content-secondary">
        {deployment.triggeredBy && (
          <span>by {deployment.triggeredBy.name || deployment.triggeredBy.email}</span>
        )}
        <span>{new Date(deployment.startedAt ?? deployment.createdAt).toLocaleString()}</span>
      </div>
    </div>
  )
}

export default DeploymentProgress
