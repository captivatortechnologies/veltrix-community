import React from 'react'
import { Rocket, SearchCheck, ShieldCheck } from 'lucide-react'
import { Spinner } from '@/components/shared/Spinner'
import { Button } from '@/components/shared/Button'
import { Badge, type BadgeVariant } from '@/components/shared/Badge'
import { Alert } from '@/components/shared/Alert'
import { EmptyState } from '@/components/shared/EmptyState'
import { DriftDiffTable, DRIFT_SEVERITY_CONFIG } from '@/components/shared/Pipeline'
import type { DriftRecord, DriftSeverity } from '@/components/shared/Pipeline'

export interface ConfigDriftPanelProps {
  /** All drift records for this canvas (resolved + unresolved). */
  records: DriftRecord[]
  /** The subset still needing attention — what gets listed as action items. */
  unresolved: DriftRecord[]
  loading: boolean
  error: string | null
  checking: boolean
  busy: { id: string; action: 'correct' | 'acknowledge' } | null
  lastDriftCheckAt?: string | null
  canWrite?: boolean
  onCheckNow: () => Promise<void>
  onCorrect: (record: DriftRecord) => Promise<void>
  onAcknowledge: (record: DriftRecord) => Promise<void>
}

const SEVERITY_BADGE: Record<DriftSeverity, BadgeVariant> = {
  critical: 'danger',
  warning: 'warning',
  info: 'info',
}

function countBySeverity(records: DriftRecord[], severity: DriftSeverity): number {
  return records.filter((r) => r.severity === severity).length
}

/**
 * Configuration Drift tab content for ConfigDetailsModal. Shows the overall
 * drift status for this ONE configuration, a "Check drift now" action, and
 * per-record diffs (with who/when attribution) plus Correct / Acknowledge.
 * Purely presentational — all fetching/state lives in `useConfigDrift`.
 */
export const ConfigDriftPanel: React.FC<ConfigDriftPanelProps> = ({
  unresolved,
  loading,
  error,
  checking,
  busy,
  onCheckNow,
  onCorrect,
  onAcknowledge,
  lastDriftCheckAt,
  canWrite = false,
}) => {
  const checkedTime = lastDriftCheckAt ? Date.parse(lastDriftCheckAt) : NaN
  const inSync = !loading && !checking && !error && Number.isFinite(checkedTime) && unresolved.length === 0

  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-4">
        <div>
          {loading ? null : checking ? <span role="status">Checking live targets…</span> : inSync ? (
            <span className="inline-flex items-center gap-2 text-sm font-medium text-success">
              <ShieldCheck className="h-5 w-5" /> In sync
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-content-secondary">
                {unresolved.length ? unresolved.length + ' unresolved' : 'Verification pending'}
              </span>
              {(['critical', 'warning', 'info'] as DriftSeverity[]).map((severity) => {
                const count = countBySeverity(unresolved, severity)
                if (count === 0) return null
                return (
                  <Badge key={severity} variant={SEVERITY_BADGE[severity]} size="sm">
                    {count} {DRIFT_SEVERITY_CONFIG[severity].label.toLowerCase()}
                  </Badge>
                )
              })}
            </div>
          )}
          {!loading && !checking && !error && Number.isFinite(checkedTime) &&
            <p className="mt-1 text-xs text-content-secondary">Checked {new Date(checkedTime).toLocaleString()}</p>}
        </div>
        {canWrite && <Button
          disabled={loading || !!busy}
          size="sm"
          variant="secondary"
          isLoading={checking}
          loadingText="Checking…"
          leftIcon={<SearchCheck className="h-4 w-4" />}
          onClick={() => void onCheckNow()}
        >
          Check drift now
        </Button>}
      </div>

      {error && <Alert variant="danger">{error}</Alert>}

      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Spinner size="sm" label="Loading configuration drift…" />
        </div>
      ) : checking && !unresolved.length ? null : inSync ? (
        <EmptyState
          icon={<ShieldCheck className="h-10 w-10 text-success" />}
          title="In sync — no drift detected"
          description="The deployed configuration matches the approved version."
        />
      ) : unresolved.length === 0 ? (
        <EmptyState title={error ? 'Drift status could not be verified' : 'Drift status has not been verified'} description="A successful check is required to confirm the live configuration matches the deployed version." />
      ) : (
        <ul className="space-y-3">
          {unresolved.map((record) => (
            <ConfigDriftRecordCard
              key={record.id}
              record={record}
              busyAction={busy?.id === record.id ? busy.action : null}
              canWrite={canWrite && !checking && (!busy || busy.id === record.id)}
              onCorrect={() => void onCorrect(record)}
              onAcknowledge={() => void onAcknowledge(record)}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

interface ConfigDriftRecordCardProps {
  record: DriftRecord
  busyAction: 'correct' | 'acknowledge' | null
  onCorrect: () => void
  onAcknowledge: () => void
  canWrite: boolean
}

const ConfigDriftRecordCard: React.FC<ConfigDriftRecordCardProps> = ({
  record,
  busyAction,
  onCorrect,
  onAcknowledge,
  canWrite,
}) => {
  const style = DRIFT_SEVERITY_CONFIG[record.severity]
  const Icon = style.icon
  const anyBusy = busyAction !== null
  const acknowledged = Boolean(record.acknowledgedAt || record.resolvedAction === 'acknowledged')

  return (
    <li className={`rounded-lg border ${style.borderColor} ${style.bgColor} p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Icon className={`mt-0.5 h-5 w-5 ${style.textColor}`} />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-sm font-medium ${style.textColor}`}>{style.label} drift</span>
              <Badge variant="secondary" size="sm">
                {record.environment?.name ?? 'Unknown environment'}
              </Badge>
              <Badge variant="secondary" size="sm">
                {record.component?.hostname ?? 'Unknown component'}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-content-tertiary">
              Detected {new Date(record.detectedAt).toLocaleString()}
              {acknowledged && ' · Acknowledged, awaiting correction'}
            </p>
          </div>
        </div>
        {canWrite && <div className="flex flex-wrap items-center gap-2">
          {!acknowledged && <Button
            size="sm"
            variant="secondary"
            disabled={anyBusy}
            isLoading={busyAction === 'acknowledge'}
            onClick={onAcknowledge}
          >
            Acknowledge
          </Button>}
          <Button
            size="sm"
            variant="danger"
            disabled={anyBusy}
            isLoading={busyAction === 'correct'}
            loadingText="Correcting…"
            leftIcon={<Rocket className="h-3.5 w-3.5" />}
            onClick={onCorrect}
          >
            Correct
          </Button>
        </div>}
      </div>

      <div className="mt-3 border-t border-border pt-3">
        <DriftDiffTable diffs={record.diffs} />
      </div>
    </li>
  )
}

export default ConfigDriftPanel
