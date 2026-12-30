import { ConfigActionsMenu } from './configList/ConfigActionsMenu'
import { actionHandlers, buildRowActions, type RowActionId } from './configList/rowActions'
import type { BusyState } from './configList/types'
import PipelineStatusBadge from '@/components/shared/Pipeline/components/PipelineStatusBadge'
import { Copilot } from '@/features/copilot/Copilot'
import { RemovedGroupDrift } from './RemovedGroupDrift'
import { usePermissions } from '@/hooks/usePermissions'
import React, { useEffect, useState } from 'react'
import { Copy, Loader2, Check, Eye, EyeOff } from 'lucide-react'
import { Modal } from '@/components/shared/Modal/Modal'
import { ApprovalOverview } from './ApprovalOverview'
import { ConfigurationActivity } from './ConfigurationActivity'
import { ConfigurationPanels } from './ConfigurationPanels'
import { DeploymentHistory } from './DeploymentHistory'
import { Tabs, type TabItem } from '@/components/shared/Tabs'
import {
  configurationCanvasApi,
  type ConfigurationCanvas,
  type ConfigurationCanvasListItem,
} from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'
import {
  getLatestDeployedResources,
  type DeployedResource,
  type DeployedResourceField,
} from './appConfigResources'
import { TicketLinkPanel } from '@/components/apps/TicketLinkPanel'
import { ConfigDriftPanel } from '@/components/apps/ConfigDriftPanel'
import { useConfigDrift } from './useConfigDrift'

import { ConfigurationFields } from './ConfigurationFields'

/** Copy-to-clipboard button with transient "copied" feedback. */
const CopyButton: React.FC<{ value: string; label?: string }> = ({ value, label }) => {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          setFailed(false)
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          setFailed(true)
        }
      }}
      title={copied ? 'Copied' : `Copy ${label ?? 'value'}`}
      aria-label={copied ? 'Copied' : `Copy ${label ?? 'value'}`}
      className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
    >
      {failed && <span role="alert" className="text-xs text-danger">Could not copy</span>}
      {copied ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  )
}

/** One deployed-resource field: value (masked for secrets) + reveal + copy. */
const ResourceFieldRow: React.FC<{ field: DeployedResourceField }> = ({ field }) => {
  const [revealed, setRevealed] = useState(false)
  const isSecret = Boolean(field.secret)
  const shown = isSecret && !revealed ? '•'.repeat(Math.min(field.value.length || 12, 24)) : field.value
  return (
    <div className="grid gap-1 px-4 py-2 sm:grid-cols-3 sm:gap-3">
      <dt className="text-sm text-gray-500 dark:text-gray-400">{field.label}</dt>
      <dd className="flex min-w-0 flex-wrap items-center gap-2 sm:col-span-2">
        <span
          className={`break-all text-sm ${isSecret ? 'font-mono' : ''} text-gray-900 dark:text-white`}
        >
          {shown}
        </span>
        {isSecret && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            title={revealed ? 'Hide' : 'Reveal'}
            aria-label={revealed ? 'Hide value' : 'Reveal value'}
            className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-700 dark:hover:text-gray-200"
          >
            {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        )}
        {field.copyable && <CopyButton value={field.value} label={field.label} />}
      </dd>
    </div>
  )
}

/** "Deployed resources" section — the deploy output (e.g. created HEC tokens). */
const DeployedResourcesSection: React.FC<{ canvasId: string }> = ({ canvasId }) => {
  const [resources, setResources] = useState<DeployedResource[]>([])
  useEffect(() => {
    let cancelled = false
    getLatestDeployedResources(canvasId)
      .then((r) => {
        if (!cancelled) setResources(r)
      })
      .catch(() => {
        /* no deployment / no resources — section stays hidden */
      })
    return () => {
      cancelled = true
    }
  }, [canvasId])

  if (resources.length === 0) return null
  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700">
      <div className="border-b border-gray-200 bg-gray-50 px-4 py-2 text-sm font-semibold text-gray-800 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100">
        Deployed resources
      </div>
      <div className="divide-y divide-gray-100 dark:divide-gray-800">
        {resources.map((r, i) => (
          <div key={`${r.name}-${i}`}>
            <div className="px-4 pt-3 pb-1 text-sm font-medium text-gray-700 dark:text-gray-200">
              {r.name}
            </div>
            <dl className="divide-y divide-gray-100 dark:divide-gray-800">
              {r.fields.map((f, j) => (
                <ResourceFieldRow key={`${f.label}-${j}`} field={f} />
              ))}
            </dl>
          </div>
        ))}
      </div>
    </div>
  )
}

export interface ConfigDetailsModalProps {
  config: ConfigurationCanvasListItem | null
  onClose: () => void
  onValidate?: (c: ConfigurationCanvasListItem) => void
  onEdit?: (c: ConfigurationCanvasListItem) => void
  onDuplicate?: (c: ConfigurationCanvasListItem) => void
  onDeploy?: (c: ConfigurationCanvasListItem) => void
  /** Roll a deployed configuration back to its previous state (shown for deployed configs). */
  onRollback?: (c: ConfigurationCanvasListItem, preferred?: string) => void
  onDelete?: (c: ConfigurationCanvasListItem) => void
  onReviews?: (c: ConfigurationCanvasListItem) => void
  onSubmitApproval?: (c: ConfigurationCanvasListItem) => void
  /** Renders a "Change / Issue tickets" section (TicketLinkPanel) and a footer button. */
  onLinkTicket?: (c: ConfigurationCanvasListItem) => void
  busy?: BusyState | null
  deployBlockedReason?: (c: ConfigurationCanvasListItem) => string | null
}

/**
 * Read-only details view for a configuration, opened from a config list row.
 * Shows the full section/field breakdown and mirrors the row's action buttons
 * in the footer (each closes the modal and delegates to the page's handler).
 * Generic — used by any app config list page.
 */
export const ConfigDetailsModal: React.FC<ConfigDetailsModalProps> = ({
  config,
  onClose,
  onValidate,
  onEdit,
  onDuplicate,
  onDeploy,
  onRollback,
  onDelete,
  onReviews,
  onSubmitApproval,
  onLinkTicket,
  busy = null,
  deployBlockedReason,
}) => {
  const [attempt, setAttempt] = useState(0)
  const [detail, setDetail] = useState<ConfigurationCanvas | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Configuration Drift for this canvas — fetched independently of the section
  // detail above so the Drift tab has its own loading/error state.
  const { hasPermission } = usePermissions()
  const drift = useConfigDrift(config?.id)

  useEffect(() => {
    if (!config) {
      setDetail(null)
      return
    }
    let cancelled = false
    setDetail(null)
    setLoading(true)
    setError(null)
    configurationCanvasApi
      .getById(config.id)
      .then((d) => {
        if (!cancelled) setDetail(d)
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Failed to load configuration')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [config, attempt])

  if (!config) return null

  const byId = actionHandlers({ onValidate, onEdit, onSubmitApproval, onReviews, onLinkTicket,
    onDeploy, onRollback, onDuplicate, onDelete })
  const actions = buildRowActions({
    config, blockedReason: deployBlockedReason?.(config) ?? null,
    available: new Set(Object.keys(byId) as RowActionId[]),
    approvalSummary: config.approvalSummary, busy: busy?.id === config.id,
  })
  // Each action closes the modal, then runs the page's handler with the config.
  const act = (fn?: (c: ConfigurationCanvasListItem) => void) => () => {
    onClose()
    fn?.(config)
  }

  const driftTabLabel = drift.unresolved.length > 0 ? `Drift (${drift.unresolved.length})` : 'Drift'

  const driftPanel = (
    <ConfigDriftPanel
      records={drift.records}
      lastDriftCheckAt={drift.lastDriftCheckAt}
      canWrite={hasPermission('configuration-canvas', 'write')}
      unresolved={drift.unresolved}
      loading={drift.loading}
      error={drift.error}
      checking={drift.checking}
      busy={drift.busy}
      onCheckNow={drift.checkNow}
      onCorrect={drift.correct}
      onAcknowledge={drift.acknowledge}
    />
  )

  const tabs: TabItem[] = [
    {
      key: 'details',
      label: 'Details',
      content: loading ? (
        <div className="flex items-center justify-center py-10 text-gray-500 dark:text-gray-400">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span className="ml-2">Loading…</span>
        </div>
      ) : error ? (
        <div role="alert" className="py-6 text-sm text-danger">{error} <button type="button" className="min-h-10 underline" onClick={() => setAttempt(n => n + 1)}>Retry</button></div>
      ) : detail ? (
        <div className="space-y-5">
          {config.description && (
            <p className="text-sm text-gray-600 dark:text-gray-300">{config.description}</p>
          )}
          <ConfigurationFields config={config} detail={detail} />

          <DeployedResourcesSection canvasId={config.id} />

          {onLinkTicket && (
            <div className="rounded-lg border border-gray-200 dark:border-gray-700">
              <div className="border-b border-gray-200 bg-gray-50 px-4 py-2 text-sm font-semibold text-gray-800 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-100">
                Change / Issue tickets
              </div>
              <div className="p-4">
                <TicketLinkPanel
                  canvasId={config.id}
                  defaultSummary={`Change: ${config.name}`}
                  defaultDescription={
                    `Change request for Veltrix configuration "${config.name}".\n\n` +
                    `Status: ${config.status} (v${config.version})\n` +
                    (config.description ? `Description: ${config.description}\n` : '') +
                    `\nTracked in Veltrix for change & issue management.`
                  }
                />
              </div>
            </div>
          )}
        </div>
      ) : null,
    },
    {
      key: 'approvals',
      label: 'Approvals',
      content: <ApprovalOverview canvasId={config.id}
        onReview={onReviews ? act(onReviews) : undefined}
        onRequest={onSubmitApproval ? act(onSubmitApproval) : undefined} />,
    },
    {
      key: 'deployments',
      label: 'Deployments',
      content: <DeploymentHistory canvasId={config.id} promotionConfig={onDeploy ? config : undefined}
        onReview={onRollback && ['DEPLOYED', 'DEPLOYMENT_FAILED'].includes(config.status)
          ? id => { onClose(); onRollback?.(config, id) } : undefined} />,
    },
    {
      key: 'activity',
      label: 'Activity',
      content: <ConfigurationActivity key={config.id} id={config.id} drift={drift.records} driftError={!!drift.error} />,
    },
    {
      key: 'drift',
      label: driftTabLabel,
      content: (
        config.status === 'ROLLED_BACK' && (
          (config.toolType === 'okta-identity' && config.entityType === 'groups') ||
          (config.toolType === 'auth0' && ['roles', 'organizations', 'connections', 'clients', 'resource-servers',
            'actions', 'client-grants', 'custom-domains', 'branding', 'users', 'enterprise-groups', 'user-roles',
            'user-permissions', 'organization-members', 'organization-member-roles'].includes(config.entityType))
        ) ? (
          <RemovedGroupDrift id={config.id} records={drift.records} refresh={drift.refresh}
            canWrite={hasPermission('configuration-canvas', 'write')}>
            {driftPanel}
          </RemovedGroupDrift>
        ) : driftPanel
      ),
    },
  ]

  return (
    <Modal
      isOpen={config !== null}
      onClose={onClose}
      title={config.name}
      subtitle={
        <span className="text-xs text-gray-500 dark:text-gray-400">
          <Copilot id={config.id} title={config.name} />
          <PipelineStatusBadge status={config.status} size="sm" /> v{config.version} · Updated{' '}
          {new Date(config.updatedAt).toLocaleString()}
        </span>
      }
      size="xl"
      className="configuration-dialog flex flex-col [overflow-wrap:anywhere] max-sm:[&>div]:px-3"
      footer={actions.primary || actions.groups.length ? (
        <ConfigActionsMenu config={config} actions={actions} busy={busy} onAction={id => act(byId[id])()} />
      ) : undefined}
    >
      {config.status === 'DEPLOYMENT_FAILED' &&
        (detail?.lastDeployError ?? config.lastDeployError) && (
          <div className="mb-4 rounded-md border border-red-200 bg-red-50 p-3 dark:border-red-900/50 dark:bg-red-900/20">
            <p className="text-sm font-semibold text-red-700 dark:text-red-300">
              Last deployment failed
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-red-600 dark:text-red-400">
              {detail?.lastDeployError ?? config.lastDeployError}
            </p>
          </div>
        )}
      <ConfigurationPanels key={config.id}>
        <Tabs tabs={tabs} className="[&_[role=tablist]]:bg-surface-overlay [&_[role=tablist]]:flex-wrap max-sm:[&_[role=tab]]:px-2 max-sm:[&_[role=tabpanel]]:px-0" />
      </ConfigurationPanels>
    </Modal>
  )
}
