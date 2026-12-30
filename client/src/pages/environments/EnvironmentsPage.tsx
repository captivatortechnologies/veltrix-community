import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Layers, Plus, Pencil, SlidersHorizontal, Trash2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/shared/Button'
import { Input } from '@/components/shared/Input'
import { Select } from '@/components/shared/Select'
import { Checkbox } from '@/components/shared/Checkbox'
import { Badge } from '@/components/shared/Badge'
import { FormDialog } from '@/components/shared/FormDialog'
import { DirectorySearch } from '@/components/ui/DirectorySearch'
import { usePermissions } from '@/hooks/usePermissions'
import { useToast } from '@/components/shared/Toast'
import { useConfirmDialog } from '@/components/shared/ConfirmationDialog'
import {
  environmentsApi,
  type EnvironmentRecord,
  type EnvironmentPolicy,
  type OwnerOption,
  type DeploymentStrategy,
} from './environmentsApi'
import { getRoles, type Role } from '@/services/roleService'

const STRATEGY_OPTIONS: { value: DeploymentStrategy; label: string }[] = [
  { value: 'DIRECT', label: 'Direct (dev/test only)' },
  { value: 'CANARY', label: 'Canary (progressive %)' },
  { value: 'BLUE_GREEN', label: 'Blue / Green' },
  { value: 'ROLLING', label: 'Rolling' },
]

function ownerLabel(owner: OwnerOption | EnvironmentRecord['owner']): string {
  if (!owner) return 'Unassigned'
  return owner.name || owner.email
}

const PolicySummary: React.FC<{ policy: EnvironmentPolicy | null }> = ({ policy }) => {
  if (!policy) return <span className="text-sm text-content-secondary">No custom policy</span>
  if (!policy.requireApproval) {
    return <Badge variant="success">Auto-deploy</Badge>
  }
  return (
    <Badge variant="warning">
      Approval required · {policy.minApprovers} approver{policy.minApprovers === 1 ? '' : 's'}
    </Badge>
  )
}

// ---------------------------------------------------------------------------
// Create / Edit dialog (name + owner)
// ---------------------------------------------------------------------------

interface EnvironmentFormDialogProps {
  isOpen: boolean
  mode: 'create' | 'edit'
  initial?: EnvironmentRecord | null
  owners: OwnerOption[]
  onClose: () => void
  onSaved: () => void
}

const EnvironmentFormDialog: React.FC<EnvironmentFormDialogProps> = ({
  isOpen,
  mode,
  initial,
  owners,
  onClose,
  onSaved,
}) => {
  const toast = useToast()
  const [name, setName] = useState('')
  const [ownerId, setOwnerId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen) {
      setName(initial?.name ?? '')
      setOwnerId(initial?.ownerId ?? '')
      setError(null)
    }
  }, [isOpen, initial])

  const ownerOptions = useMemo(
    () => [
      { value: '', label: 'No owner' },
      ...owners.map((u) => ({ value: u.id, label: ownerLabel(u) })),
    ],
    [owners],
  )

  const handleSubmit = async () => {
    if (!name.trim()) {
      setError('Environment name is required')
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      if (mode === 'create') {
        await environmentsApi.create({ name: name.trim(), ownerId: ownerId || null })
        toast.success(`Environment "${name.trim()}" created`)
      } else if (initial) {
        await environmentsApi.update(initial.id, { name: name.trim(), ownerId: ownerId || null })
        toast.success('Environment updated')
      }
      onSaved()
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong'
      setError(message)
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'create' ? 'New environment' : 'Edit environment'}
      description={
        mode === 'create'
          ? 'Environments group deployments across your pipeline (e.g. dev, staging, prod).'
          : undefined
      }
      submitText={mode === 'create' ? 'Create' : 'Save'}
      onSubmit={handleSubmit}
      isSubmitting={submitting}
      error={error}
    >
      <Input
        label="Name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        placeholder="e.g. production"
        autoFocus
      />
      <Select
        label="Owner"
        value={ownerId}
        onChange={setOwnerId}
        options={ownerOptions}
        placeholder="No owner"
      />
    </FormDialog>
  )
}

// ---------------------------------------------------------------------------
// Controls editor (EnvironmentPolicy)
// ---------------------------------------------------------------------------

interface ControlsEditorDialogProps {
  isOpen: boolean
  environment: EnvironmentRecord | null
  environments: EnvironmentRecord[]
  onClose: () => void
  onSaved: () => void
}

const ControlsEditorDialog: React.FC<ControlsEditorDialogProps> = ({
  isOpen,
  environment,
  environments,
  onClose,
  onSaved,
}) => {
  const toast = useToast()
  const [requireApproval, setRequireApproval] = useState(true)
  const [minApprovers, setMinApprovers] = useState('1')
  // Required approver roles are chosen from the tenant's RBAC roles (by name).
  const [roles, setRoles] = useState<Role[]>([])
  const [rolesLoading, setRolesLoading] = useState(false)
  const [rolesError, setRolesError] = useState<string | null>(null)
  const [selectedRoles, setSelectedRoles] = useState<string[]>([])
  const [strategy, setStrategy] = useState<DeploymentStrategy>('ROLLING')
  const [canaryText, setCanaryText] = useState('10, 25, 50, 100')
  const [autoRollback, setAutoRollback] = useState(true)
  const [errorRate, setErrorRate] = useState('5')
  const [healthTimeout, setHealthTimeout] = useState('300')
  const [requirePrev, setRequirePrev] = useState(false)
  const [prevEnvId, setPrevEnvId] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen && environment?.policy) {
      const p = environment.policy
      setRequireApproval(p.requireApproval)
      setMinApprovers(String(p.minApprovers))
      setSelectedRoles(p.requiredApproverRoles)
      setStrategy(p.deploymentStrategy)
      setCanaryText(p.canarySteps.join(', '))
      setAutoRollback(p.autoRollbackOnError)
      setErrorRate(String(p.errorRateThreshold))
      setHealthTimeout(String(p.healthCheckTimeout))
      setRequirePrev(p.requirePreviousEnv)
      setPrevEnvId(p.previousEnvTagId ?? '')
      setError(null)
    } else if (isOpen) {
      setSelectedRoles([])
    }
  }, [isOpen, environment])

  // Load the tenant's RBAC roles for the approver-roles picker when opened.
  useEffect(() => {
    if (!isOpen) return
    setRolesLoading(true)
    setRolesError(null)
    getRoles()
      .then((r) => setRoles(r))
      .catch((e) => setRolesError(e instanceof Error ? e.message : 'Failed to load roles'))
      .finally(() => setRolesLoading(false))
  }, [isOpen])

  const prevEnvOptions = useMemo(
    () => [
      { value: '', label: 'Select an environment…' },
      ...environments
        .filter((e) => e.id !== environment?.id)
        .map((e) => ({ value: e.id, label: e.name })),
    ],
    [environments, environment],
  )

  const parseList = (text: string): number[] =>
    text
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map(Number)
      .filter((n) => !Number.isNaN(n))

  // Show a checkbox per RBAC role, plus any already-saved role name that no
  // longer matches a current role (so stale selections stay visible/removable).
  const roleOptions = useMemo(() => {
    const names = new Set<string>(roles.map((r) => r.name))
    selectedRoles.forEach((n) => names.add(n))
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [roles, selectedRoles])

  const toggleRole = (name: string, checked: boolean) =>
    setSelectedRoles((prev) => (checked ? [...new Set([...prev, name])] : prev.filter((r) => r !== name)))

  const handleSubmit = async () => {
    if (!environment) return
    setSubmitting(true)
    setError(null)
    try {
      const saved = await environmentsApi.savePolicy(environment.id, {
        requireApproval,
        minApprovers: Number(minApprovers) || 0,
        requiredApproverRoles: selectedRoles,
        deploymentStrategy: strategy,
        canarySteps: parseList(canaryText),
        autoRollbackOnError: autoRollback,
        errorRateThreshold: Number(errorRate) || 0,
        healthCheckTimeout: Number(healthTimeout) || 0,
        requirePreviousEnv: requirePrev,
        previousEnvTagId: requirePrev ? prevEnvId || null : null,
      })
      void saved
      toast.success('Controls saved')
      onSaved()
      onClose()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save controls'
      setError(message)
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <FormDialog
      isOpen={isOpen}
      onClose={onClose}
      title={`Controls · ${environment?.name ?? ''}`}
      description="Deployment approval and rollout policy for this environment."
      submitText="Save controls"
      size="lg"
      onSubmit={handleSubmit}
      isSubmitting={submitting}
      error={error}
    >
      <Checkbox
        label="Require approval before deploying"
        checked={requireApproval}
        onChange={(e) => setRequireApproval(e.target.checked)}
      />
      {requireApproval && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Minimum approvers"
            type="number"
            min={0}
            value={minApprovers}
            onChange={(e) => setMinApprovers(e.target.value)}
          />
          <div>
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Required approver roles
            </span>
            {rolesLoading ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">Loading roles…</p>
            ) : rolesError ? (
              <p className="text-sm text-red-600 dark:text-red-400" role="alert">
                {rolesError}
              </p>
            ) : roleOptions.length === 0 ? (
              <p className="text-sm text-gray-500 dark:text-gray-400">
                No roles defined. Create roles under Access Control.
              </p>
            ) : (
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-gray-200 p-2 dark:border-gray-700">
                {roleOptions.map((name) => (
                  <Checkbox
                    key={name}
                    label={roles.some((r) => r.name === name) ? name : `${name} (removed)`}
                    checked={selectedRoles.includes(name)}
                    onChange={(e) => toggleRole(name, e.target.checked)}
                  />
                ))}
              </div>
            )}
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Approvers must hold at least one selected role. Leave all unchecked for any role.
            </p>
          </div>
        </div>
      )}

      <Select
        label="Deployment strategy"
        value={strategy}
        onChange={(v) => setStrategy(v as DeploymentStrategy)}
        options={STRATEGY_OPTIONS}
      />

      {strategy === 'CANARY' && (
        <Input
          label="Canary steps"
          value={canaryText}
          onChange={(e) => setCanaryText(e.target.value)}
          placeholder="10, 25, 50, 100"
          helperText="Ascending traffic percentages (1–100)"
        />
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Input
          label="Health check timeout (s)"
          type="number"
          min={0}
          value={healthTimeout}
          onChange={(e) => setHealthTimeout(e.target.value)}
        />
        <Input
          label="Error rate threshold (%)"
          type="number"
          min={0}
          value={errorRate}
          onChange={(e) => setErrorRate(e.target.value)}
        />
      </div>

      <Checkbox
        label="Auto-rollback on error"
        checked={autoRollback}
        onChange={(e) => setAutoRollback(e.target.checked)}
      />

      <Checkbox
        label="Require a previous environment to pass first"
        checked={requirePrev}
        onChange={(e) => setRequirePrev(e.target.checked)}
      />
      {requirePrev && (
        <Select
          label="Previous environment"
          value={prevEnvId}
          onChange={setPrevEnvId}
          options={prevEnvOptions}
          placeholder="Select an environment…"
        />
      )}
    </FormDialog>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const EnvironmentsPage: React.FC = () => {
  const toast = useToast()
  const { confirm } = useConfirmDialog()

  const { hasPermission } = usePermissions()
  const canWrite = hasPermission('configuration-canvas', 'write')
  const [search, setSearch] = useState('')
  const [environments, setEnvironments] = useState<EnvironmentRecord[]>([])
  const [owners, setOwners] = useState<OwnerOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [createOpen, setCreateOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<EnvironmentRecord | null>(null)
  const [controlsTarget, setControlsTarget] = useState<EnvironmentRecord | null>(null)

  const loadEnvironments = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await environmentsApi.list()
      setEnvironments(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load environments')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadOwners = useCallback(async () => {
    try {
      const users = await environmentsApi.listUsers()
      setOwners(users)
    } catch {
      // Owner list is optional; the picker just falls back to "No owner".
      setOwners([])
    }
  }, [])

  useEffect(() => {
    loadEnvironments()
    if (canWrite) loadOwners()
  }, [loadEnvironments, loadOwners, canWrite])

  const handleDelete = useCallback(
    async (env: EnvironmentRecord) => {
      const ok = await confirm({
        title: `Delete "${env.name}"?`,
        message: 'This removes the environment and its tag associations. Deployments block deletion.',
        confirmText: 'Delete',
        variant: 'danger',
      })
      if (!ok) return
      try {
        await environmentsApi.remove(env.id)
        toast.success(`Environment "${env.name}" deleted`)
        loadEnvironments()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to delete environment')
      }
    },
    [confirm, toast, loadEnvironments],
  )

  const query = search.trim().toLowerCase()
  const filtered = environments.filter(env =>
    [env.name, ownerLabel(env.owner), env.owner?.email, env.policy?.deploymentStrategy?.replace(/_/g, ' '),
      env.policy?.requireApproval ? 'approval required' : env.policy ? 'auto-deploy' : 'no custom policy']
      .join(' ').toLowerCase().includes(query),
  )

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Layers className="h-7 w-7 text-primary" aria-hidden="true" />
          <div>
            <h1 className="text-2xl font-bold text-content-primary">Environments</h1>
            <p className="text-sm text-content-secondary">
              Manage environments, ownership, and deployment controls
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={loadEnvironments} disabled={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
          {canWrite && (<Button variant="primary" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-4 w-4" />}>
            New environment
          </Button>)}
        </div>
      </div>

      {loading ? (
        <p role="status" className="py-8 text-center text-content-secondary">Loading environments…</p>
      ) : error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-danger/30 bg-danger-subtle p-4 text-sm text-danger-subtle-foreground">
          <span className="[overflow-wrap:anywhere]">{error}</span>
          <Button size="sm" variant="secondary" onClick={loadEnvironments}>Retry</Button>
        </div>
      ) : environments.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface-raised p-8 text-center">
          <h2 className="font-semibold">No environments yet</h2>
          <p className="mt-1 text-sm text-content-secondary">{canWrite ? 'Create your first environment to start deploying.' : 'Environments will appear here when they are created.'}</p>
        </div>
      ) : (
        <>
          <DirectorySearch label="Search environments" placeholder="Search by name, owner or strategy"
            value={search} onChange={setSearch} result={`${filtered.length} of ${environments.length} environment${environments.length === 1 ? '' : 's'}`} />
          {filtered.length === 0 ? (
            <p className="rounded-xl border border-border bg-surface-raised p-6 text-center text-sm text-content-secondary">No matching environments. Try another name, owner or strategy.</p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-surface-raised shadow-sm">
              {filtered.map(env => (
                <li key={env.id} className="grid min-w-0 items-center gap-4 p-4 text-sm sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto] xl:gap-6 xl:p-5">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <h2 className="text-base font-semibold text-content-primary">{env.name}</h2>
                    <p className="mt-1 text-content-secondary"><span className="sr-only">Owner </span>{ownerLabel(env.owner)}</p>
                  </div>
                  <div className="space-y-1">
                    <PolicySummary policy={env.policy} />
                    {env.policy && <p className="text-xs text-content-secondary">{STRATEGY_OPTIONS.find(option => option.value === env.policy?.deploymentStrategy)?.label}</p>}
                  </div>
                  <dl className="flex flex-wrap gap-6">
                    <div><dt className="text-xs text-content-secondary">Configurations</dt><dd className="mt-1 font-semibold tabular-nums">{env.canvasCount}</dd></div>
                    <div><dt className="text-xs text-content-secondary">Deployments</dt><dd className="mt-1 font-semibold tabular-nums">{env.deploymentCount}</dd></div>
                  </dl>
                  {canWrite && (
                    <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                      <Button variant="secondary" size="sm" className="min-h-10" onClick={() => setControlsTarget(env)}
                        leftIcon={<SlidersHorizontal size={15} />} aria-label={`Controls for ${env.name}`}>Controls</Button>
                      <Button variant="ghost" size="sm" className="min-h-10" onClick={() => setEditTarget(env)}
                        leftIcon={<Pencil size={15} />} aria-label={`Edit ${env.name}`}>Edit</Button>
                      <Button variant="ghost" size="sm" className="min-h-10 min-w-10" onClick={() => handleDelete(env)}
                        title="Delete environment" aria-label={`Delete ${env.name}`}><Trash2 size={16} className="text-danger" /></Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <EnvironmentFormDialog
        isOpen={createOpen}
        mode="create"
        owners={owners}
        onClose={() => setCreateOpen(false)}
        onSaved={loadEnvironments}
      />

      <EnvironmentFormDialog
        isOpen={editTarget !== null}
        mode="edit"
        initial={editTarget}
        owners={owners}
        onClose={() => setEditTarget(null)}
        onSaved={loadEnvironments}
      />

      <ControlsEditorDialog
        isOpen={controlsTarget !== null}
        environment={controlsTarget}
        environments={environments}
        onClose={() => setControlsTarget(null)}
        onSaved={loadEnvironments}
      />
    </div>
  )
}

export default EnvironmentsPage
