import React, { useCallback, useEffect, useState } from 'react'
import { DirectorySearch } from '@/components/ui/DirectorySearch'
import { Link } from 'react-router-dom'
import { FlaskConical, RefreshCw, ShieldCheck, Terminal, Trash2 } from 'lucide-react'
import { Badge } from '../../components/shared/Badge'
import { Button } from '../../components/shared/Button'
import { Card, CardBody } from '../../components/shared/Card'
import { EmptyState } from '../../components/shared/EmptyState'
import { Skeleton } from '../../components/shared/Skeleton'
import { useConfirmDialog } from '../../components/shared/ConfirmationDialog'
import { useToast } from '../../components/shared/Toast'
import { formatRelativeTime, formatTimestamp } from '../../components/shared/VersionControl'
import { useFeatureFlags } from '../../contexts/FeatureFlagContext'
import { sandboxApi, type Sandbox } from '../../services/sandboxApi'
import { CopyDevCommand } from './components/CopyDevCommand'
import {
  STATUS_BADGES,
  STATUS_LABELS,
  STATUS_DESCRIPTIONS,
  formatFilesSummary,
  formatRelativeExpiry,
  CLI_SNIPPET,
} from './sandbox.format'

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const SandboxesPage: React.FC = () => {
  const [sandboxes, setSandboxes] = useState<Sandbox[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [filter, setFilter] = React.useState('')
  const { confirm } = useConfirmDialog()
  const toast = useToast()
  const { isEnabled, loading: flagsLoading } = useFeatureFlags()

  const sandboxFeatureEnabled = isEnabled('platform.sandbox')

  const loadSandboxes = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await sandboxApi.list()
      setSandboxes(data)
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Failed to load sandboxes')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (flagsLoading || !sandboxFeatureEnabled) {
      setLoading(false)
      return
    }
    loadSandboxes()
  }, [flagsLoading, sandboxFeatureEnabled, loadSandboxes])

  const handleDelete = async (sandbox: Sandbox) => {
    const confirmed = await confirm({
      title: 'Delete sandbox',
      message: `Delete the sandbox "${sandbox.name}" and all of its synced files? Your local files are not affected — you can recreate the sandbox with the Veltrix CLI at any time.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      variant: 'danger',
    })
    if (!confirmed) return

    setDeletingId(sandbox.id)
    try {
      await sandboxApi.delete(sandbox.id)
      setSandboxes((prev) => prev.filter((s) => s.id !== sandbox.id))
      toast.success(`Sandbox "${sandbox.name}" deleted`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete sandbox')
    } finally {
      setDeletingId(null)
    }
  }

  // Feature disabled for this deployment/tenant
  const term = search.trim().toLowerCase()
  const visible = sandboxes.filter(item =>
    (!filter || item.status === filter) && [item.name, item.appId].join(' ').toLowerCase().includes(term))

  if (!flagsLoading && !sandboxFeatureEnabled) {
    return (
      <div className="space-y-6">
        <PageHeader onRefresh={loadSandboxes} refreshDisabled />
        <Card>
          <CardBody>
            <EmptyState
              icon={<FlaskConical size={48} />}
              title="Sandboxes are not enabled"
              description="Developer sandboxes are not enabled for this workspace yet. Contact your Veltrix administrator to join the sandbox rollout."
            />
          </CardBody>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader showAssurance={sandboxFeatureEnabled} onRefresh={loadSandboxes} refreshDisabled={loading} />

      {loading ? (
        <Card>
          <CardBody>
            <div className="space-y-3">
              <Skeleton variant="rectangular" height={40} />
              <Skeleton variant="rectangular" height={40} />
              <Skeleton variant="rectangular" height={40} />
            </div>
          </CardBody>
        </Card>
      ) : loadError ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface-raised p-4">
          <p className="text-sm">{loadError}</p>
          <Button variant="secondary" onClick={loadSandboxes}>Retry</Button>
        </div>
      ) : sandboxes.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={<FlaskConical size={48} aria-hidden="true" />}
              title="No sandboxes yet"
              description="Sandboxes let you run a work-in-progress app inside your own tenant while you develop it locally. Create one from your terminal with the Veltrix CLI, then start the dev loop:"
              action={
                <div className="text-left inline-block max-w-full">
                  {/* Deliberately theme-stable (not bg-content-primary/text-content-inverse):
                      those tokens both resolve near-white in dark mode, which would make this
                      terminal-style block unreadable. A code/terminal panel is conventionally
                      dark regardless of the app's light/dark theme. */}
                  <pre className="bg-gray-900 text-gray-100 text-sm rounded-lg px-4 py-3 font-mono whitespace-pre overflow-x-auto">
                    {CLI_SNIPPET}
                  </pre>
                  <p className="mt-3 text-xs text-content-tertiary flex items-center gap-1.5">
                    <Terminal size={14} aria-hidden="true" />
                    Requires an API key with the sandbox:write scope (Settings → Keys &amp; Tokens)
                  </p>
                </div>
              }
            />
          </CardBody>
        </Card>
      ) : (
        <section aria-label="Sandbox directory" className="space-y-4">
          <div className="grid items-center gap-3 lg:grid-cols-[1fr_12rem]">
            <DirectorySearch label="Search sandboxes" placeholder="Search by sandbox or app"
              value={search} onChange={setSearch} result={`${visible.length} of ${sandboxes.length} ${sandboxes.length === 1 ? 'sandbox' : 'sandboxes'}`} />
            <select aria-label="Filter by sandbox status" value={filter} onChange={event => setFilter(event.target.value)}
              className="min-h-10 rounded-lg border border-border bg-surface-raised px-3 text-sm">
              <option value="">All statuses</option>
              {Object.keys(STATUS_DESCRIPTIONS).map(status => (
                <option key={status} value={status}>{status[0] + status.slice(1).toLowerCase()} ({sandboxes.filter(item => item.status === status).length})</option>
              ))}
            </select>
          </div>
          {visible.length === 0 ? (
            <div className="rounded-xl border border-border bg-surface-raised p-6 text-center text-sm">
              <p role="status">No matching sandboxes</p>
              <button type="button" className="mt-2 min-h-10 font-medium underline" onClick={() => { setFilter(''); setSearch('') }}>Clear filters</button>
            </div>
          ) : (
            <table aria-label="Sandboxes" className="block w-full rounded-xl border border-border bg-surface-raised text-left text-sm shadow-sm">
              <thead className="sr-only"><tr><th>Sandbox and app</th><th>Status</th><th>Synced files</th><th>Expiration</th><th>Actions</th></tr></thead>
              <tbody className="block divide-y divide-border">
                {visible.map(sandbox => {
                  const expiry = formatRelativeExpiry(sandbox.expiresAt)
                  return (
                    <tr key={sandbox.id} className="grid items-center gap-4 p-4 [overflow-wrap:anywhere] sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_0.7fr_1fr_1fr_auto]">
                      <td>
                        <div className="flex items-center gap-2">
                          <Link to={`/sandboxes/${sandbox.id}`} className="font-semibold underline-offset-4 hover:underline focus-visible:underline">{sandbox.name}</Link>
                          <CopyDevCommand sandboxName={sandbox.name} onCopied={() => toast.success('Dev command copied to clipboard')} />
                        </div>
                        <p className="mt-1 text-xs text-content-secondary">{sandbox.appId}</p>
                      </td>
                      <td>
                        <Badge variant={STATUS_BADGES[sandbox.status]} title={STATUS_DESCRIPTIONS[sandbox.status]}>{STATUS_LABELS[sandbox.status]}</Badge>
                      </td>
                      <td>
                        <p>{formatFilesSummary(sandbox.fileCount, sandbox.sizeBytes)}</p>
                        <p className="mt-1 text-xs text-content-secondary">
                          {sandbox.lastSyncAt ? <>Last sync <time dateTime={sandbox.lastSyncAt} title={formatTimestamp(sandbox.lastSyncAt)}>{formatRelativeTime(sandbox.lastSyncAt)}</time></> : 'Never synced'}
                        </p>
                      </td>
                      <td>
                        <time dateTime={sandbox.expiresAt} title={formatTimestamp(sandbox.expiresAt)}
                          className={expiry.isExpired ? 'font-medium text-danger' : 'text-content-secondary'}>{expiry.label}</time>
                      </td>
                      <td className="flex flex-wrap items-center gap-2">
                        <Link to={`/sandboxes/${sandbox.id}`} aria-label={`Open ${sandbox.name}`} className="inline-flex min-h-10 items-center rounded-lg border border-border px-3 font-medium hover:bg-surface-hover">Open</Link>
                        <Button variant="ghost" size="sm" onClick={() => handleDelete(sandbox)} isLoading={deletingId === sandbox.id}
                          aria-label={`Delete sandbox ${sandbox.name}`} leftIcon={<Trash2 size={16} className="text-danger" aria-hidden="true" />}>Delete</Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </section>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

interface PageHeaderProps {
  onRefresh: () => void
  showAssurance?: boolean
  refreshDisabled?: boolean
}

const PageHeader: React.FC<PageHeaderProps> = ({ onRefresh, showAssurance, refreshDisabled = false }) => (
  <div className="flex items-start justify-between gap-4 flex-wrap">
    <div>
      <h1 className="text-2xl font-bold text-content-primary flex items-center gap-2">
        <FlaskConical className="text-primary" size={24} aria-hidden="true" />
        Sandboxes
      </h1>
      <p className="mt-1 text-sm text-content-secondary max-w-2xl">
        Develop apps locally with the Veltrix CLI. Synced files stay private to your organization and expire after inactivity.
      </p>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      {showAssurance && <Link to="/sandboxes/assurance" className="inline-flex min-h-9 items-center gap-2 rounded-lg border border-border bg-surface-raised px-3 py-2 text-sm font-medium text-content-primary hover:bg-surface-hover">
        <ShieldCheck size={16} aria-hidden="true" /> Assurance Center
      </Link>}
      <Button
        variant="secondary"
        size="sm"
        onClick={onRefresh}
        disabled={refreshDisabled}
        leftIcon={<RefreshCw size={16} aria-hidden="true" />}
      >
        Refresh
      </Button>
    </div>
  </div>
)

export default SandboxesPage
