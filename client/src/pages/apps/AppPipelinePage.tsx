import { canValidate } from './validationStatus'
import { RotateCcw } from 'lucide-react'
import { useReviewLink } from './reviews/useReviewLink'
import './pipelineList.css'
// ========================================================================
// AppPipelinePage — a single, app-scoped surface showing the CI/CD pipeline
// for EVERY configuration across ALL of an app's configuration types.
// Routed at /apps/:appId/pipeline, it complements the per-type authoring
// page (AppConfigTypePage, at /apps/:appId/config/:configTypeId) by giving a
// cross-type view: one list, one set of filters, one place to validate,
// review, approve, and deploy — regardless of which configuration type a row
// belongs to.
//
// ZERO app-specific code: every literal is derived from the route param
// (appId) and the manifest (app.configurationTypes). It reuses the shared
// configurationCanvasApi, ApprovalSubmissionDialog, ReviewsDrawer, and the
// pipeline action helpers verbatim from AppConfigTypePage — this page is a
// cross-type lens over the exact same data and actions, not a new pipeline.
// ========================================================================

import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from '@/components/shared/DropdownMenu'
import { DeployConfirmDialog } from './DeployConfirmDialog'
import { useRollbackReview } from './useRollbackReview'
import { useRunActivity } from './useRunActivity'
import { RunActivity } from './RunActivity'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { matchesStatus, pipelineOptions } from './pipelineStatus'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  MoreHorizontal,
  RefreshCw,
  AlertCircle,
  Loader2,
  FileText,
  Edit2,
  Copy,
  Trash2,
  Send,
  CheckCircle2,
  Rocket,
  Layers,
  ShieldCheck,
  GitPullRequest,
  ChevronRight,
  ChevronDown,
  Ticket,
} from 'lucide-react'
import {
  configurationCanvasApi,
  ApprovalSubmissionDialog,
} from '@/components/shared/ConfigurationCanvas'
import type {
  ConfigurationCanvasListItem,
  ApprovalSubmissionData,
} from '@/components/shared/ConfigurationCanvas'
import { PipelineStatusBadge, PipelineTimeline } from '@/components/shared/Pipeline'
import { Badge } from '@/components/shared/Badge'
import { useApps } from '../../contexts/AppContext'
import { useDeploymentTargets } from './useDeploymentTargets'
import { getUser } from '../../services/authService'
import { useToast } from '../../components/shared/Toast'
import { useConfirmDialog } from '../../components/shared/ConfirmationDialog'
import { AppShell, buildAppNavItems } from './AppShell'
import { FilterBar, SortSelect, Pagination } from '@/components/shared'
import { ReviewsDrawer } from './reviews/ReviewsDrawer'
import { ConfigDetailsModal } from './ConfigDetailsModal'
import { Modal } from '@/components/shared/Modal/Modal'
import {
  validateCanvas,
  deployCanvas,
  rollbackDeployment,
  fetchTags,
  fetchUsers,
  type CanvasValidationResult,
  type PlatformComponent,
  type PlatformTag,
} from './appConfigResources'

// ---------------------------------------------------------------------------
// Status presentation (human labels for filters/toasts — the badge itself is
// the shared PipelineStatusBadge, which has its own internal presentation).
// ---------------------------------------------------------------------------

const primaryActionClass =
  'order-first inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50'

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  VALIDATION_PENDING: 'Validating',
  VALIDATION_FAILED: 'Validation failed',
  PENDING_APPROVAL: 'Pending approval',
  APPROVED: 'Approved',
  DEPLOYMENT_QUEUED: 'Queued',
  DEPLOYING: 'Deploying',
  DEPLOYMENT_PAUSED: 'Paused',
  DEPLOYED: 'Deployed',
  DEPLOYMENT_FAILED: 'Deploy failed',
  ROLLED_BACK: 'Rolled back',
  ARCHIVED: 'Archived',
  CHANGES_REQUESTED: 'Changes requested',
}

// ---------------------------------------------------------------------------
// Small presentational helpers (local copies of AppConfigTypePage's, kept
// page-local since neither is exported elsewhere)
// ---------------------------------------------------------------------------

const CenteredSpinner: React.FC<{ label: string }> = ({ label }) => (
  <div className="flex flex-col items-center justify-center py-24" role="status" aria-label={label}>
    <Loader2 className="h-8 w-8 animate-spin text-indigo-600" />
    <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">{label}</p>
  </div>
)

const Panel: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div className="mx-auto mt-16 max-w-xl rounded-lg border border-gray-200 bg-white p-8 text-center dark:border-gray-700 dark:bg-gray-800">
    <h2 className="text-lg font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
    <div className="mt-3 text-sm text-gray-600 dark:text-gray-300">{children}</div>
  </div>
)

const ValidationResultsPanel: React.FC<{
  configName: string
  environmentNames?: string[]
  result: CanvasValidationResult
  onDismiss: () => void
}> = ({ configName, environmentNames, result, onDismiss }) => {
  const tone = result.valid
    ? 'border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-900/20'
    : 'border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-900/20'
  return (
    <div className={`rounded-lg border p-4 ${tone}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {result.valid ? (
            <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400" />
          ) : (
            <AlertCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
          )}
          <h4 className="text-sm font-semibold text-gray-900 dark:text-white">
            {result.valid ? 'Validation passed' : 'Validation found issues'} — {configName}
          </h4>
        </div>
        <button
          onClick={onDismiss}
          className="text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          aria-label="Dismiss validation results"
        >
          &times;
        </button>
      </div>
      {!!environmentNames?.length && (
        <p className="mt-2 text-sm text-content-secondary">Saved environments &middot; {environmentNames.join(', ')}</p>
      )}
      {result.errors.length > 0 && (
        <ul className="mt-3 space-y-1">
          {result.errors.map((e, i) => (
            <li key={`err-${i}`} className="text-sm text-red-700 dark:text-red-300">
              {e.field ? <span className="font-medium">{e.field}: </span> : null}
              {e.message}
            </li>
          ))}
        </ul>
      )}
      {result.warnings.length > 0 && (
        <ul className="mt-2 space-y-1">
          {result.warnings.map((w, i) => (
            <li key={`warn-${i}`} className="text-sm text-yellow-700 dark:text-yellow-300">
              {w.field ? <span className="font-medium">{w.field}: </span> : null}
              {w.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// AppPipelinePage
// ---------------------------------------------------------------------------

const AppPipelinePage: React.FC = () => {
  const { appId = '' } = useParams<{ appId: string }>()
  const navigate = useNavigate()
  const { enabledApps, loading: appsLoading } = useApps()
  const app = enabledApps.find((candidate) => candidate.appId === appId)
  const ready = Boolean(app)

  const toast = useToast()
  const { confirm } = useConfirmDialog()

  // Signed-in user (from storage) — decides which reviewer controls appear in the drawer.
  const currentUserId = useMemo(() => {
    const u = getUser()
    return u ? String(u.id) : undefined
  }, [])

  const [configurations, setConfigurations] = useState<ConfigurationCanvasListItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  // Tags / environments (for the Environment filter + the approval dialog).
  const [availableTags, setAvailableTags] = useState<PlatformTag[]>([])

  // Connections + each configuration type's declared target componentTypes,
  // keyed by entityType so the deploy prerequisite check works per-row across
  // every configuration type on the app, not just one.
  const { components, componentTypesByEntity, targetBlock, failed: targetsFailed, retry: retryTargets } =
    useDeploymentTargets(appId, ready)

  // Per-config async actions
  const [busy, setBusy] = useState<{ id: string; action: 'validate' | 'deploy' | 'duplicate' | 'rollback' } | null>(
    null,
  )
  const [validation, setValidation] = useState<{
    configId: string
    configName: string
    environmentNames?: string[]
    result: CanvasValidationResult
  } | null>(null)

  // Approval dialog
  const [approvalConfig, setApprovalConfig] = useState<ConfigurationCanvasListItem | null>(null)
  const { trackRun, runs, dismiss } = useRunActivity()
  const [deployRequest, setDeployRequest] = useState<ConfigurationCanvasListItem | null>(null)
  const [deployError, setDeployError] = useState<{ title?: string; name: string; message: string } | null>(null)

  // Reviews drawer (GitHub-PR-style review surface) + per-config approval summaries.
  const [reviewsConfig, setReviewsConfig] = useState<ConfigurationCanvasListItem | null>(null)
  // Read-only details modal (opened by clicking a config's name).
  const [detailsConfig, setDetailsConfig] = useState<ConfigurationCanvasListItem | null>(null)
  const [approvalSummaries, setApprovalSummaries] = useState<
    Record<string, { approved: number; total: number }>
  >({})

  // Which rows have their pipeline stage timeline expanded.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set())
  const toggleExpand = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  // --- Data loading -------------------------------------------------------

  // Every configuration for this app, across ALL configuration types — the
  // whole reason this page exists. entityType is deliberately omitted.
  const fetchConfigurations = useCallback(async () => {
    if (!ready) return
    setIsLoading(true)
    setListError(null)
    try {
      const data = await configurationCanvasApi.getAll({ toolType: appId })
      setConfigurations(data)
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Failed to load configurations')
    } finally {
      setIsLoading(false)
    }
  }, [ready, appId])

  useEffect(() => {
    void fetchConfigurations()
  }, [fetchConfigurations])
  useReviewLink(configurations, setReviewsConfig, fetchConfigurations)

  // Support older servers that omit approval totals from the list response.
  useEffect(() => {
    const relevant = configurations.filter(
      (c) =>
        c.status === 'PENDING_APPROVAL' ||
        c.status === 'APPROVED' ||
        c.status === 'CHANGES_REQUESTED',
    )
    if (relevant.length === 0) {
      setApprovalSummaries({})
      return
    }
    let active = true
    void Promise.all(
      relevant.map((c) =>
        c.approvalSummary ? [c.id, c.approvalSummary] as const : configurationCanvasApi
          .getApprovals(c.id)
          .then(
            (a) => [c.id, { approved: a.summary.approved, total: a.summary.total }] as const,
          )
          .catch(() => null),
      ),
    ).then((entries) => {
      if (!active) return
      const map: Record<string, { approved: number; total: number }> = {}
      for (const entry of entries) {
        if (entry) map[entry[0]] = entry[1]
      }
      setApprovalSummaries(map)
    })
    return () => {
      active = false
    }
  }, [configurations])

  useEffect(() => {
    if (!ready) return
    let active = true
    void fetchTags().then((t) => {
      if (active) setAvailableTags(t)
    })
    return () => {
      active = false
    }
  }, [ready, appId])

  // Registered connections whose type matches a given configuration type's
  // declared target componentTypes — mirrors AppConfigTypePage's single-type
  // check, generalized per-row across every configuration type on the app.
  const matchingComponentsFor = useCallback(
    (entityType: string): PlatformComponent[] => {
      const types = componentTypesByEntity[entityType] ?? []
      if (types.length === 0) return []
      return components.filter((c) => types.some((ct) => String(c.type ?? '').includes(ct)))
    },
    [componentTypesByEntity, components],
  )

  // Human-readable configuration type name for an entityType, from the manifest.
  const configTypeName = useCallback(
    (entityType: string) => app?.configurationTypes.find((ct) => ct.id === entityType)?.name ?? entityType,
    [app],
  )

  // --- Search / filter / sort / pagination over the configuration list --------
  const [search, setSearch] = useState('')
  const [params, setParams] = useSearchParams()
  const statusFilter = params.get('status')
  const setStatusFilter = (value: string | null) => {
    const next = new URLSearchParams(params)
    if (value) next.set('status', value)
    else next.delete('status')
    setParams(next, { replace: true })
  }
  const [typeFilter, setTypeFilter] = useState<string | null>(null)
  const [envFilter, setEnvFilter] = useState<string | null>(null)
  const [sortField, setSortField] = useState<'name' | 'type' | 'status' | 'updatedAt'>('updatedAt')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(10)

  const statusFilterOptions = useMemo(
    () =>
      Array.from(new Set(configurations.map((c) => c.status))).map((s) => ({
        value: s,
        label: STATUS_LABEL[s] ?? s,
      })),
    [configurations],
  )
  const typeFilterOptions = useMemo(
    () =>
      Array.from(new Set(configurations.map((c) => c.entityType))).map((entityType) => ({
        value: entityType,
        label: configTypeName(entityType),
      })),
    [configurations, configTypeName],
  )
  const envFilterOptions = useMemo(
    () => availableTags.map((t) => ({ value: t.id, label: t.name })),
    [availableTags],
  )
  const sortOptions = useMemo(
    () => [
      { value: 'name', label: 'Name' },
      { value: 'type', label: 'Type' },
      { value: 'status', label: 'Status' },
      { value: 'updatedAt', label: 'Updated' },
    ],
    [],
  )

  const filteredConfigs = useMemo(() => {
    const q = search.trim().toLowerCase()
    let rows = configurations
    if (q) {
      rows = rows.filter(
        (c) =>
          c.name.toLowerCase().includes(q) || (c.description ?? '').toLowerCase().includes(q),
      )
    }
    if (statusFilter) rows = rows.filter((c) => matchesStatus(c.status, statusFilter))
    if (typeFilter) rows = rows.filter((c) => c.entityType === typeFilter)
    if (envFilter) rows = rows.filter((c) => (c.tags ?? []).some((t) => t.tagId === envFilter))
    const dir = sortDir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      let av: string | number
      let bv: string | number
      switch (sortField) {
        case 'name':
          av = a.name.toLowerCase(); bv = b.name.toLowerCase(); break
        case 'type':
          av = configTypeName(a.entityType).toLowerCase(); bv = configTypeName(b.entityType).toLowerCase(); break
        case 'status':
          av = a.status; bv = b.status; break
        default:
          av = new Date(a.updatedAt).getTime(); bv = new Date(b.updatedAt).getTime()
      }
      return av < bv ? -dir : av > bv ? dir : 0
    })
  }, [configurations, search, statusFilter, typeFilter, envFilter, sortField, sortDir, configTypeName])

  const pageConfigs = useMemo(
    () => filteredConfigs.slice((page - 1) * pageSize, page * pageSize),
    [filteredConfigs, page, pageSize],
  )

  // Snap back to page 1 whenever the result set changes shape.
  useEffect(() => {
    setPage(1)
  }, [search, statusFilter, typeFilter, envFilter, sortField, sortDir])

  // --- Per-config actions (reused verbatim from AppConfigTypePage's handlers) --

  const handleEdit = useCallback(
    (config: ConfigurationCanvasListItem) => {
      // The config type page owns the canvas editor — this page is a
      // cross-type lens, not a second editor.
      navigate(`/apps/${appId}/config/${config.entityType}?edit=${encodeURIComponent(config.id)}`)
    },
    [navigate, appId],
  )

  const handleDuplicate = useCallback(
    async (config: ConfigurationCanvasListItem) => {
      setBusy({ id: config.id, action: 'duplicate' })
      try {
        await configurationCanvasApi.duplicate(config.id, `${config.name} (Copy)`)
        toast.success(`"${config.name}" duplicated.`)
        await fetchConfigurations()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to duplicate configuration')
      } finally {
        setBusy(null)
      }
    },
    [toast, fetchConfigurations],
  )

  const handleDelete = useCallback(
    async (config: ConfigurationCanvasListItem) => {
      const confirmed = await confirm({
        title: 'Delete configuration',
        message: `Delete "${config.name}"? This cannot be undone.`,
        confirmText: 'Delete',
        cancelText: 'Cancel',
        variant: 'danger',
      })
      if (!confirmed) return
      try {
        await configurationCanvasApi.delete(config.id)
        setConfigurations((prev) => prev.filter((c) => c.id !== config.id))
        toast.success('Configuration deleted.')
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to delete configuration')
      }
    },
    [confirm, toast],
  )

  const handleValidate = useCallback(
    async (config: ConfigurationCanvasListItem) => {
      if (!canValidate(config.status)) return
      setBusy({ id: config.id, action: 'validate' })
      try {
        const result = await validateCanvas(config.id)
        setValidation({ configId: config.id, configName: config.name, environmentNames: config.tags?.map(t => t.tag.name), result })
        if (result.valid) toast.success('Validation passed.')
        else toast.error(`Validation found ${result.errors.length} issue(s).`)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Validation failed')
      } finally {
        setBusy(null)
        await fetchConfigurations()
      }
    },
    [toast, fetchConfigurations],
  )

  const handleDeploy = useCallback((config: ConfigurationCanvasListItem) => {
    if (!config.tags?.length) {
      toast.error('Assign an environment before deploying.')
      return
    }
    setDeployRequest(config)
  }, [toast])

  async function confirmDeploy(environmentId: string) {
    const config = deployRequest
    const selected = config?.tags?.find(tag => tag.tagId === environmentId)
    if (!config || !selected || deployBlockedReason({ ...config, tags: [selected] })) return
    setDeployRequest(null)
    setBusy({ id: config.id, action: 'deploy' })
    try {
      const { deploymentId } = await deployCanvas(config.id, environmentId)
      const environment = selected.tag.name
      toast.info('Deploying to ' + environment + '…')
      const status = await trackRun({ id: deploymentId, canvasId: config.id, name: config.name, environment, action: 'Deployment' })
      if (status?.status === 'SUCCEEDED') {
        toast.success('Deployment succeeded.')
      } else if (status?.status === 'FAILED' || status?.status === 'ROLLED_BACK') {
        const restored = status.status === 'ROLLED_BACK'
        setDeployError({
          name: config.name,
          title: restored ? 'Deployment rolled back' : 'Deployment failed',
          message: status.error || (restored ? 'The previous configuration was restored.' : 'The deployment failed without reporting a reason.'),
        })
      } else {
        toast.info('Deployment submitted. Check deployment history for updates.')
      }
      await fetchConfigurations()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Deployment failed')
    } finally {
      setBusy(null)
    }
  }

  const { reviewRollback, rollbackDialog } = useRollbackReview()
  const handleRollback = useCallback(
    async (config: ConfigurationCanvasListItem, preferred?: string) => {
      const target = await reviewRollback(config, preferred)
      if (!target) return
      setBusy({ id: config.id, action: 'rollback' })
      try {
        const { deploymentId } = await rollbackDeployment(target.id, target.reason)
        toast.info('Rollback started…')
        const status = await trackRun({ id: deploymentId, canvasId: config.id, name: config.name, environment: target.environment, action: 'Rollback' })
        if (status?.status === 'ROLLED_BACK' || status?.status === 'SUCCEEDED') {
          toast.success('Rollback complete.')
        } else if (status?.status === 'FAILED') {
          setDeployError({
            name: config.name,
            title: 'Rollback failed',
            message: status.error || `Rollback ${(STATUS_LABEL[status.status] ?? status.status).toLowerCase()}.`,
          })
        } else {
          toast.info('Rollback submitted. Check deployment history for the latest status.')
        }
        await fetchConfigurations()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Rollback failed')
      } finally {
        setBusy(null)
      }
    },
    [reviewRollback, toast, fetchConfigurations, trackRun],
  )

  const handleApprovalSubmit = useCallback(
    async (data: ApprovalSubmissionData) => {
      if (!approvalConfig) return
      await configurationCanvasApi.submitForApproval(
        approvalConfig.id,
        data.approverIds,
        data.environmentIds || [],
        data.comment,
        ...(data.independentReview ? [true] as const : [] as const),
      )
      toast.success(`"${approvalConfig.name}" submitted for approval.`)
      await fetchConfigurations()
      setApprovalConfig(null)
    },
    [approvalConfig, toast, fetchConfigurations],
  )

  // Opens the read-only details modal focused on its "Change / Issue tickets"
  // section — the ticket list/create/link UI lives inline there (TicketLinkPanel),
  // so there's no separate action to perform here (mirrors handleDeploy's shape).
  const handleLinkTicket = useCallback((config: ConfigurationCanvasListItem) => {
    setDetailsConfig(config)
  }, [])

  // Deploy prerequisites (generic — approval + environment + a matching connection),
  // evaluated per-row against THAT row's configuration type's target componentTypes.
  const deployBlockedReason = useCallback(
    (config: ConfigurationCanvasListItem): string | null => {
      // APPROVED deploys normally; DEPLOYMENT_FAILED / ROLLED_BACK can be retried
      // as-is. Editing the config resets it to DRAFT and forces re-approval.
      const retryable = config.status === 'DEPLOYMENT_FAILED' || config.status === 'ROLLED_BACK'
      if (config.status !== 'APPROVED' && !retryable) return 'Approve this configuration to deploy'
      if (!config.tags?.[0]?.tagId) return 'Assign an environment to deploy'
      if (targetBlock) return targetBlock
      const matching = matchingComponentsFor(config.entityType)
      if (!matching.some(component => !component.tags ||
        component.tags.some(tag => config.tags?.some(assigned => assigned.tagId === tag.id)))) {
        const types = componentTypesByEntity[config.entityType] ?? []
        const target = types.length > 0 ? types.join('/') : 'target'
        return `Register a ${target} connection to deploy`
      }
      return null
    },
    [targetBlock, matchingComponentsFor, componentTypesByEntity],
  )

  // --- Resolution states, cheapest first ----------------------------------

  if (appsLoading && !app) {
    return <CenteredSpinner label="Loading apps…" />
  }

  if (!app) {
    return (
      <Panel title="App not available">
        <p>{`"${appId}" is not enabled for your organization, or it does not exist.`}</p>
        <p className="mt-2">
          <Link to="/marketplace" className="text-indigo-600 hover:underline dark:text-indigo-400">
            Manage apps
          </Link>
        </p>
      </Panel>
    )
  }

  const navItems = buildAppNavItems(app)

  // --- List view ----------------------------------------------------------

  return (
    <AppShell app={app} navItems={navItems} activePath="/pipeline">
      <div className="space-y-5 py-4 sm:p-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Pipeline</h1>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Review and deploy {app.name} configurations.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void fetchConfigurations()}
              disabled={isLoading}
              title="Refresh"
              className="flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2 text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
        <RunActivity runs={runs} dismiss={dismiss} />

        {/* Validation results */}
        {validation && (
          <ValidationResultsPanel
            configName={validation.configName}
            environmentNames={validation.environmentNames}
            result={validation.result}
            onDismiss={() => setValidation(null)}
          />
        )}

        {targetsFailed && (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-4 text-sm">
            {targetBlock}
            <button className="font-semibold underline" onClick={retryTargets}>Retry connections</button>
          </div>
        )}

        {/* Search / filter / sort toolbar */}
        {!isLoading && !listError && configurations.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <FilterBar
              search={{
                value: search,
                onChange: setSearch,
                placeholder: 'Search configurations…',
              }}
              filters={[
                {
                  key: 'status',
                  label: 'Status',
                  options: pipelineOptions(statusFilterOptions, statusFilter),
                  value: statusFilter,
                  onChange: setStatusFilter,
                  alwaysVisible: true,
                },
                {
                  key: 'type',
                  label: 'Configuration type',
                  options: typeFilterOptions,
                  value: typeFilter,
                  onChange: setTypeFilter,
                  alwaysVisible: true,
                },
                {
                  key: 'environment',
                  label: 'Environment',
                  options: envFilterOptions,
                  value: envFilter,
                  onChange: setEnvFilter,
                },
              ]}
              onClearAll={() => {
                setSearch('')
                setStatusFilter(null)
                setTypeFilter(null)
                setEnvFilter(null)
              }}
            />
            <SortSelect
              options={sortOptions}
              value={sortField}
              direction={sortDir}
              onChange={(value, direction) => {
                setSortField(value as typeof sortField)
                setSortDir(direction)
              }}
            />
          </div>
        )}

        {/* Content */}
        <div className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-800">
          {isLoading ? (
            <CenteredSpinner label="Loading pipeline…" />
          ) : listError ? (
            <div role="alert" className="space-y-3 p-6 text-center">
              <p>{listError}</p>
              <button className="rounded-lg border border-border px-4 py-2" onClick={() => void fetchConfigurations()}>Retry</button>
            </div>
          ) : configurations.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100 dark:bg-gray-700">
                <Layers className="h-8 w-8 text-gray-400 dark:text-gray-500" />
              </div>
              <h3 className="mb-2 text-lg font-medium text-gray-900 dark:text-white">
                No configurations yet
              </h3>
              <p className="mb-6 max-w-md text-sm text-gray-500 dark:text-gray-400">
                {app.name} has no configurations yet. Create one from a configuration type to see its
                pipeline here.
              </p>
              {app.configurationTypes.length > 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {app.configurationTypes.map((ct) => (
                    <Link
                      key={ct.id}
                      to={`/apps/${app.appId}/config/${ct.id}`}
                      className="rounded-md px-4 py-2 text-sm font-medium text-white hover:opacity-90"
                      style={{ backgroundColor: 'var(--veltrix-app-primary)' }}
                    >
                      New {ct.name}
                    </Link>
                  ))}
                </div>
              )}
            </div>
          ) : filteredConfigs.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-gray-500 dark:text-gray-400">
              No configurations match your search or filters.
            </div>
          ) : (
            <div className="app-pipeline-list overflow-x-auto">
              <table className="w-full max-xl:block max-xl:[&_tbody]:block max-xl:[&_td]:block max-xl:[&_td]:min-w-0 max-xl:[&_td]:p-1 max-xl:[&_td]:[overflow-wrap:anywhere]">
                <thead className="max-xl:sr-only bg-gray-50 dark:bg-gray-700/50">
                  <tr>
                    <th scope="col" className="w-10 px-2 py-3" aria-hidden="true" />
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Name
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Type
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Status
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Version
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Environment
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Updated
                    </th>
                    <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-400">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
                  {pageConfigs.map((config) => {
                    const rowBusy = busy?.id === config.id
                    const blockedReason = deployBlockedReason(config)
                    const awaitingReview = config.status === 'PENDING_APPROVAL'
                    const retryable = config.status === 'DEPLOYMENT_FAILED' || config.status === 'ROLLED_BACK'
                    const showDeploy = config.status === 'APPROVED' || retryable
                    const expanded = expandedIds.has(config.id)
                    const envTags = config.tags ?? []
                    return (
                      <React.Fragment key={config.id}>
                        <tr className="pipeline-item max-xl:grid max-xl:grid-cols-2 max-xl:items-center max-xl:gap-1 max-xl:p-3 hover:bg-gray-50 dark:hover:bg-gray-700/50">
                          <td className="max-xl:col-start-2 max-xl:row-start-1 max-xl:z-10 max-xl:justify-self-end px-2 py-4">
                            <button
                              onClick={() => toggleExpand(config.id)}
                              aria-expanded={expanded}
                              aria-label={
                                expanded
                                  ? `Hide pipeline stages for ${config.name}`
                                  : `Show pipeline stages for ${config.name}`
                              }
                              className="rounded p-1 max-xl:p-3 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-300"
                            >
                              {expanded ? (
                                <ChevronDown className="h-4 w-4" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </button>
                          </td>
                          <td className="max-xl:col-start-1 max-xl:col-end-3 max-xl:row-start-1 max-xl:mr-10 px-4 py-4">
                            <div className="flex items-center gap-3">
                              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-100 dark:bg-indigo-900/30">
                                <FileText className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                              </div>
                              <div>
                                <button
                                  type="button"
                                  onClick={() => setDetailsConfig(config)}
                                  className="text-left font-medium text-gray-900 hover:text-indigo-600 hover:underline dark:text-white dark:hover:text-indigo-400"
                                >
                                  {config.name}
                                </button>
                                {config.description && (
                                  <div className="text-sm text-gray-500 dark:text-gray-400">
                                    {config.description}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            <Badge variant="secondary" size="sm">
                              {configTypeName(config.entityType)}
                            </Badge>
                          </td>
                          <td className="px-4 py-4">
                            <PipelineStatusBadge status={config.status} size="sm" />
                            {(showDeploy || config.status === 'DRAFT') && (
                              <p className="mt-1 text-xs text-content-secondary">{blockedReason ?? (retryable ? 'Ready to retry' : 'Ready to deploy')}</p>
                            )}
                            {approvalSummaries[config.id] && (
                              <div className="mt-1 text-xs font-medium text-gray-500 dark:text-gray-400">
                                Approved {approvalSummaries[config.id].approved}/
                                {approvalSummaries[config.id].total}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-4 text-sm text-gray-500 dark:text-gray-400">
                            v{config.version}
                          </td>
                          <td className="px-4 py-4">
                            {envTags.length === 0 ? (
                              <span className="text-sm text-gray-400 dark:text-gray-500">—</span>
                            ) : (
                              <div className="flex flex-wrap gap-1">
                                {envTags.map((t) => (
                                  <Badge key={t.id} size="sm">
                                    {t.tag?.name ?? t.tagId}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="max-xl:col-span-2 px-4 py-4 text-sm text-gray-500 dark:text-gray-400">
                            <span className="xl:hidden">Updated </span>{new Date(config.updatedAt).toLocaleDateString()}
                          </td>
                          <td className="max-xl:col-start-1 max-xl:col-end-3 px-4 py-4">
                            <div className="flex items-center justify-end gap-1.5">
                              {config.status === 'DRAFT' && (
                                <button onClick={() => setApprovalConfig(config)} title="Submit for approval" className={primaryActionClass} disabled={rowBusy}>
                                  <Send className="h-4 w-4" />
                                  <span>Submit for approval</span>
                                </button>
                              )}
                              {awaitingReview && (
                                <button onClick={() => setReviewsConfig(config)} title="Reviews & comments" className={primaryActionClass}>
                                  <GitPullRequest className="h-4 w-4" />
                                  <span>Review</span>
                                </button>
                              )}
                              {showDeploy && (
                                <button
                                  onClick={() => void handleDeploy(config)}
                                  disabled={!!blockedReason || rowBusy}
                                  title={blockedReason ?? (retryable ? 'Retry deployment' : 'Deploy')}
                                  className={primaryActionClass}
                                >
                                  {rowBusy && busy?.action === 'deploy' ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <Rocket className="h-4 w-4" />
                                  )}
                                  <span>{retryable ? 'Retry deployment' : 'Deploy'}</span>
                                </button>
                              )}
                              <DropdownMenu
                                label={`More actions for ${config.name}`}
                                trigger={rowBusy && busy?.action === 'validate'
                                  ? <Loader2 className="h-4 w-4 animate-spin" />
                                  : <MoreHorizontal className="h-4 w-4" />}
                                showChevron={false}
                                triggerClassName="rounded-md p-2 text-content-secondary hover:bg-surface-hover hover:text-content-primary"
                                widthClassName="w-64"
                                floating
                              >
                                {canValidate(config.status) && (
                                  <DropdownMenuItem icon={<CheckCircle2 size={16} />} disabled={rowBusy} onSelect={() => void handleValidate(config)}>
                                    Validate
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem icon={<Edit2 size={16} />} disabled={rowBusy} onSelect={() => handleEdit(config)}>
                                  Edit
                                </DropdownMenuItem>
                                {['DEPLOYED','DEPLOYMENT_FAILED'].includes(config.status) && (
                                  <DropdownMenuItem icon={<RotateCcw size={16} />} disabled={rowBusy} onSelect={() => void handleRollback(config)}>
                                    Roll back
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem icon={<Copy size={16} />} disabled={rowBusy} onSelect={() => void handleDuplicate(config)}>
                                  Duplicate
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem icon={<Ticket size={16} />} onSelect={() => handleLinkTicket(config)}>
                                  Change / issue tickets
                                </DropdownMenuItem>
                                {!awaitingReview && (
                                  <DropdownMenuItem icon={<GitPullRequest size={16} />} onSelect={() => setReviewsConfig(config)}>
                                    Reviews &amp; comments
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  icon={<Trash2 size={16} />}
                                  tone="danger"
                                  disabled={config.status !== 'DRAFT' || rowBusy}
                                  description={config.status !== 'DRAFT' ? 'Only drafts can be deleted' : undefined}
                                  onSelect={() => void handleDelete(config)}
                                >
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenu>
                            </div>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="max-xl:block bg-gray-50 dark:bg-gray-900/30">
                            <td colSpan={8} className="px-6 py-5 max-sm:px-2">
                              <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                                Pipeline stages
                              </p>
                              <PipelineTimeline currentStatus={config.status} />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pagination */}
        {!isLoading && !listError && filteredConfigs.length > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            totalItems={filteredConfigs.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        )}

        {/* Deploy prerequisites hint */}
        <div className="flex items-start gap-2 text-xs text-gray-500 dark:text-gray-400">
          <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0" />
          <span>
            Deployment requires an approved configuration, an assigned environment, and a registered
            connection. Validate early and submit for approval when ready.
          </span>
        </div>
      </div>

      {/* Approval submission dialog (shared platform component) */}
      {rollbackDialog}
      <DeployConfirmDialog
        config={deployRequest}
        key={deployRequest?.id ?? 'none'}
        blockedReason={deployBlockedReason}
        onCancel={() => setDeployRequest(null)}
        onConfirm={id => void confirmDeploy(id)}
      />
      <ApprovalSubmissionDialog
        isOpen={approvalConfig !== null}
        onClose={() => setApprovalConfig(null)}
        onSubmit={handleApprovalSubmit}
        configName={approvalConfig?.name ?? ''}
        submitterId={currentUserId}
        creatorId={approvalConfig?.createdBy?.id}
        fetchUsers={fetchUsers}
        fetchTags={fetchTags}
        key={approvalConfig?.id}
        initialSelectedEnvironments={approvalConfig?.reviewEnvironmentIds?.length ? approvalConfig.reviewEnvironmentIds : approvalConfig?.tags?.map(t => t.tagId) ?? []}
      />

      {/* Reviews drawer (GitHub-PR-style review pipeline) */}
      {reviewsConfig && (
        <ReviewsDrawer
          config={reviewsConfig}
          currentUserId={currentUserId}
          fetchUsers={fetchUsers}
          fetchTags={fetchTags}
          onClose={() => setReviewsConfig(null)}
          onChanged={() => void fetchConfigurations()}
        />
      )}

      {/* Read-only details modal with the same row actions in its footer. */}
      <ConfigDetailsModal
        config={detailsConfig}
        onClose={() => setDetailsConfig(null)}
        onValidate={handleValidate}
        onEdit={handleEdit}
        onDuplicate={handleDuplicate}
        onDeploy={handleDeploy}
        onRollback={handleRollback}
        onDelete={handleDelete}
        onReviews={setReviewsConfig}
        onSubmitApproval={setApprovalConfig}
        onLinkTicket={handleLinkTicket}
        deployBlockedReason={deployBlockedReason}
      />

      {/* Deploy-failure modal — dismissable; the reason is also on the config's
          badge and in Review History. */}
      <Modal
        isOpen={deployError !== null}
        onClose={() => setDeployError(null)}
        title={deployError?.title ?? 'Deployment failed'}
        subtitle={
          deployError ? (
            <span className="text-xs text-gray-500 dark:text-gray-400">{deployError.name}</span>
          ) : undefined
        }
        size="md"
      >
        {deployError && (
          <div className="space-y-3">
            <div className="rounded-md border border-red-200 bg-red-50 p-3 dark:border-red-900/50 dark:bg-red-900/20">
              <p className="whitespace-pre-wrap break-words text-sm text-red-700 dark:text-red-300">
                {deployError.message}
              </p>
            </div>
          </div>
        )}
      </Modal>
    </AppShell>
  )
}

export default AppPipelinePage
