import { Copilot } from '@/features/copilot/Copilot'
// ========================================================================
// ReviewsDrawer — a GitHub-PR-style review surface for a single configuration
// canvas, shown as a right-hand slide-over from the generic AppConfigTypePage.
//
// It composes four reused pieces plus the new threaded comments:
//   1. <VersionControlPanel> (commit timeline + diff + restore) — driven by the
//      central /api/configuration-history feed. showApprovals is FALSE because
//      its built-in approve/reject hit the WRONG (central-log) system; real
//      approvals are driven here via configurationCanvasApi.
//   2. Reviewers panel from getApprovals() — per-reviewer rows + "Approved N/M"
//      + the submission comment as the PR description.
//   3. Reviewer controls — Approve / Request changes for a PENDING assignee, and
//      Re-request review (ApprovalSubmissionDialog) once changes were requested.
//   4. <CommentThread> — threaded comments, optionally anchored to a version.
// ========================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { X, GitPullRequest, CheckCircle2, MessageSquareWarning, Loader2, RefreshCw } from 'lucide-react'
import {
  configurationCanvasApi,
  ApprovalSubmissionDialog,
} from '@/components/shared/ConfigurationCanvas'
import type {
  ConfigurationCanvasListItem,
  ApprovalStatus,
  ApprovalEntry,
  ConfigurationCanvasHistoryEntry,
  ApprovalSubmissionData,
} from '@/components/shared/ConfigurationCanvas'
import { FieldComparison, ProposedFields } from '../ReleasePreview'
import { VersionControlPanel } from '@/components/shared/VersionControl'
import type { VersionEntry } from '@/components/shared/VersionControl'
import { Button } from '@/components/shared/Button'
import { Badge, type BadgeVariant } from '@/components/shared/Badge'
import { Textarea } from '@/components/shared/Textarea'
import { FormDialog } from '@/components/shared/FormDialog'
import { useToast } from '@/components/shared/Toast'
import { OverlayPortal } from '@/components/shared/OverlayPortal'
import { useDialogShell } from '@/components/shared/Overlay/useDialogShell'
import { CommentThread } from './CommentThread'

export interface ReviewsDrawerProps {
  config: ConfigurationCanvasListItem
  /** Signed-in user id (from getUser()) — decides which reviewer controls show. */
  currentUserId?: string
  /** Reused by ApprovalSubmissionDialog to re-request review. */
  fetchUsers: () => Promise<Array<{ id: string; name: string; email: string; role?: string }>>
  fetchTags: () => Promise<Array<{ id: string; name: string; color?: string }>>
  onClose: () => void
  /** Called after any state change (approve/reject/re-request/restore) so the list refreshes. */
  onChanged: () => void
}

const REVIEWER_STATUS_VARIANT: Record<ApprovalEntry['status'], BadgeVariant> = {
  APPROVED: 'success',
  REJECTED: 'danger',
  PENDING: 'warning',
}

const Section: React.FC<{ title: string; children: React.ReactNode; right?: React.ReactNode }> = ({
  title,
  children,
  right,
}) => (
  <section className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
        {title}
      </h3>
      {right}
    </div>
    {children}
  </section>
)

export const ReviewsDrawer: React.FC<ReviewsDrawerProps> = ({
  config,
  currentUserId,
  fetchUsers,
  fetchTags,
  onClose,
  onChanged,
}) => {
  const toast = useToast()

  const [approvals, setApprovals] = useState<ApprovalStatus | null>(null)
  const [reviewerError, setReviewerError] = useState(false)
  const [historyError, setHistoryError] = useState(false)
  const [loadingApprovals, setLoadingApprovals] = useState(true)
  const [history, setHistory] = useState<ConfigurationCanvasHistoryEntry[]>([])
  const [selectedHistoryId, setSelectedHistoryId] = useState<string>('') // '' = all versions
  const [actionBusy, setActionBusy] = useState<'approve' | 'reject' | null>(null)
  const [noteOpen, setNoteOpen] = useState(false)
  const [note, setNote] = useState('')
  const [approvalError, setApprovalError] = useState('')
  const [changeError, setChangeError] = useState('')
  const [rejectOpen, setRejectOpen] = useState(false)
  const [rejectReason, setRejectReason] = useState('')
  const [reRequestOpen, setReRequestOpen] = useState(false)

  const loadApprovals = useCallback(async () => {
    setLoadingApprovals(true)
    setReviewerError(false)
    try {
      const data = await configurationCanvasApi.getApprovals(config.id)
      setApprovals(data)
    } catch {
      setApprovals(null)
      setReviewerError(true)
    } finally {
      setLoadingApprovals(false)
    }
  }, [config.id])

  const loadHistory = useCallback(async () => {
    try {
      const data = await configurationCanvasApi.getHistory(config.id)
      setHistory(data)
      setHistoryError(false)
    } catch {
      setHistoryError(true)
    }
  }, [config.id])

  useEffect(() => {
    void loadApprovals()
    void loadHistory()
  }, [loadApprovals, loadHistory])

  const canvasStatus = approvals?.canvasStatus ?? config.status
  const myApproval = useMemo(
    () => currentUserId ? approvals?.approvals.find(a => a.approver?.id === currentUserId) : undefined,
    [approvals, currentUserId],
  )
  const isAssignedReviewer = Boolean(myApproval)
  const canAct = canvasStatus === 'PENDING_APPROVAL' && myApproval?.status === 'PENDING'
  const approvedByMe = myApproval?.status === 'APPROVED' &&
    (canvasStatus === 'APPROVED' || canvasStatus === 'PENDING_APPROVAL')
  const submissionComment = approvals?.approvals.find((a) => a.submissionComment)?.submissionComment

  const handleApprove = useCallback(async () => {
    setApprovalError('')
    setActionBusy('approve')
    try {
      if (note.trim()) await configurationCanvasApi.approveCanvas(config.id, note.trim())
      else await configurationCanvasApi.approveCanvas(config.id)
      setNote('')
      setNoteOpen(false)
      toast.success('Approved.')
      await loadApprovals()
      onChanged()
    } catch (err) {
      setApprovalError(err instanceof Error ? err.message : 'Failed to approve. Please try again.')
    } finally {
      setActionBusy(null)
    }
  }, [config.id, note, toast, loadApprovals, onChanged])

  const handleReject = useCallback(async () => {
    if (!rejectReason.trim()) return
    setChangeError('')
    setActionBusy('reject')
    try {
      await configurationCanvasApi.rejectCanvas(config.id, rejectReason.trim())
      toast.success('Changes requested.')
      setRejectOpen(false)
      setRejectReason('')
      await loadApprovals()
      onChanged()
    } catch (err) {
      setChangeError(err instanceof Error ? err.message : 'Could not request changes. Please try again.')
    } finally {
      setActionBusy(null)
    }
  }, [config.id, rejectReason, toast, loadApprovals, onChanged])

  const handleReRequest = useCallback(
    async (data: ApprovalSubmissionData) => {
      await configurationCanvasApi.submitForApproval(
        config.id,
        data.approverIds,
        data.environmentIds || [],
        data.comment,
        ...(data.independentReview ? [true] as const : [] as const),
      )
      toast.success('Review re-requested.')
      setReRequestOpen(false)
      await loadApprovals()
      onChanged()
    },
    [config.id, toast, loadApprovals, onChanged],
  )

  const handleRevert = useCallback(
    async (entry: VersionEntry) => {
      const canvasHistoryId = (entry.details as { canvasHistoryId?: string }).canvasHistoryId
      if (!canvasHistoryId) {
        toast.error('This history entry has no restorable snapshot.')
        return
      }
      try {
        await configurationCanvasApi.restoreVersion(config.id, canvasHistoryId)
        toast.success('Restored to the selected version.')
        await Promise.all([loadHistory(), loadApprovals()])
        onChanged()
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Failed to restore version')
      }
    },
    [config.id, toast, loadHistory, loadApprovals, onChanged],
  )

  // Stable close handlers — passing an inline arrow to FormDialog/ApprovalSubmissionDialog
  // would re-run their focus-management effects on every keystroke and steal focus.
  const closeReject = useCallback(() => setRejectOpen(false), [])
  const closeReRequest = useCallback(() => setReRequestOpen(false), [])

  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const nestedDialog = useRef(false)
  nestedDialog.current = rejectOpen || reRequestOpen
  const stableClose = useCallback(() => {
    if (!nestedDialog.current) onCloseRef.current()
  }, [])
  const { containerRef: drawerRef } = useDialogShell({ isOpen: true, onClose: stableClose })

  const summary = approvals?.summary
  const reviewBody = useRef<HTMLDivElement>(null)
  function jumpTo(section: string) {
    const body = reviewBody.current
    const target = body?.querySelector<HTMLElement>('[data-review="' + section + '"]')
    if (!body || !target) return
    target.focus({ preventScroll: true })
    body.scrollTop += target.getBoundingClientRect().top - body.getBoundingClientRect().top - 12
  }

  return (
    <OverlayPortal>
    <div className="review-drawer-layout fixed inset-0 z-40 flex justify-end">
      <div className="absolute inset-0 bg-black/40" onClick={onClose} aria-hidden="true" />
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Reviews for ${config.name}`}
        tabIndex={-1}
        className="relative z-50 flex h-full w-full max-w-3xl flex-col bg-surface shadow-xl outline-none"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-surface-raised px-4 py-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-subtle sm:flex">
              <GitPullRequest aria-hidden="true" className="h-5 w-5 text-primary-subtle-foreground" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-content-primary [overflow-wrap:anywhere]">{config.name}</h2>
              <p className="text-sm text-content-secondary [overflow-wrap:anywhere]">
                {config.toolType} · v{Math.max(config.version, ...history.map(entry => entry.version))} · {canvasStatus.replace(/_/g, ' ').toLowerCase()}
              </p>
            </div>
          </div>
          <Copilot id={config.id} title={config.name} />
          <button type="button" onClick={onClose} aria-label="Close reviews"
            className="shrink-0 rounded-lg p-2.5 text-content-secondary hover:bg-surface-hover">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <nav aria-label="Jump to review section" className="flex shrink-0 flex-wrap gap-1 border-b border-border bg-surface-raised px-2 py-2 sm:px-5">
          {['Reviewers', 'Changes', 'Discussion'].map(label => (
            <button key={label} type="button" onClick={() => jumpTo(label)}
              className="min-h-10 rounded-lg border border-border bg-surface px-3 text-sm font-semibold text-content-primary transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
              {label}
            </button>
          ))}
        </nav>
        <div ref={reviewBody} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 pt-3 pb-14 sm:px-5 sm:pt-5 [overflow-wrap:anywhere]">
          <div tabIndex={-1} role="group" aria-label="Reviewers" data-review="Reviewers" className="rounded-xl outline-focus">
            {/* Reviewers */}
            <Section
              title="Reviewers"
              right={
                !loadingApprovals && summary ? (
                  <Badge variant={summary.approved >= summary.total && summary.total > 0 ? 'success' : 'secondary'}>
                    Approved {summary.approved}/{summary.total}
                  </Badge>
                ) : undefined
              }
            >
              {loadingApprovals ? (
                <div className="flex items-center justify-center py-6" role="status" aria-label="Loading reviewers">
                  <Loader2 className="h-5 w-5 animate-spin text-indigo-600" />
                </div>
              ) : reviewerError ? (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-content-secondary">
                  Reviewer details unavailable.
                  <Button size="sm" variant="secondary" onClick={() => void loadApprovals()}>Retry reviewers</Button>
                </div>
              ) : (
                <>
                  {submissionComment && (
                    <div className="mb-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700 dark:border-gray-700 dark:bg-gray-900/40 dark:text-gray-200">
                      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-400">
                        Description
                      </div>
                      <p className="whitespace-pre-wrap break-words">{submissionComment}</p>
                    </div>
                  )}

                  {!approvals || approvals.approvals.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-gray-400">
                      No reviewers assigned yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-gray-100 dark:divide-gray-700/60">
                      {approvals.approvals.map((a) => (
                        <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-medium text-gray-900 dark:text-white">
                                {a.approver.name || a.approver.email}
                              </span>
                              {myApproval?.id === a.id && <span className="text-xs text-content-secondary">(you)</span>}
                              <Badge variant={REVIEWER_STATUS_VARIANT[a.status]} size="sm">
                                {a.status.toLowerCase()}
                              </Badge>
                            </div>
                            {a.comment && (
                              <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-300">{a.comment}</p>
                            )}
                            {a.environments.length > 0 && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {a.environments.map((e) => (
                                  <span
                                    key={e.id}
                                    className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:bg-gray-700 dark:text-gray-300"
                                  >
                                    {e.name}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                          {a.respondedAt && (
                            <time className="text-xs text-content-secondary" dateTime={a.respondedAt}>
                              {new Date(a.respondedAt).toLocaleDateString()}
                            </time>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {canvasStatus === 'PENDING_APPROVAL' && !canAct && Boolean(summary?.total) && (
                    <p className="mt-2 text-sm text-content-secondary">
                      {isAssignedReviewer ? 'You have already responded to this review.' : 'Only assigned reviewers can approve or request changes.'}
                    </p>
                  )}
                </>
              )}
            </Section>
          </div>

          <div tabIndex={-1} role="group" aria-label="Changes" data-review="Changes" className="rounded-xl outline-focus">
            {/* Version control: timeline + diff + restore */}
            <div className="mb-4 space-y-3 rounded-xl border border-border p-4">
              <FieldComparison history={history} config={config} />
              <ProposedFields config={config} />
            </div>
            <VersionControlPanel
              title="Changes"
              compactFilters
              entityType="CONFIGURATION_CANVAS"
              entityId={config.id}
              showApprovals={false}
              showTimeline
              showCompare
              showExport
              onRevert={handleRevert}
            />
          </div>

          <div tabIndex={-1} role="group" aria-label="Discussion" data-review="Discussion" className="rounded-xl outline-focus">
            {/* Threaded comments (optionally anchored to a version) */}
            <Section
              title="Discussion"
              right={
                <select
                  value={selectedHistoryId}
                  onChange={(e) => setSelectedHistoryId(e.target.value)}
                  aria-label="Anchor comments to a version"
                  className="rounded-md border border-gray-300 bg-white px-2 py-1 text-xs text-gray-700 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-200"
                >
                  <option value="">All versions</option>
                  {history.map((h) => (
                    <option key={h.id} value={h.id}>
                      v{h.version} · {h.action.toLowerCase()}
                    </option>
                  ))}
                </select>
              }
            >
              {historyError && (
                <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 text-sm text-content-secondary">
                  Comment versions unavailable.
                  <Button variant="secondary" size="sm" onClick={() => void loadHistory()}>Retry versions</Button>
                </div>
              )}
              <CommentThread
                canvasId={config.id}
                historyId={selectedHistoryId || undefined}
                currentUserId={currentUserId}
                canModerate={isAssignedReviewer}
              />
            </Section>
          </div>
        </div>

        {!loadingApprovals && approvals && (canAct || approvedByMe || canvasStatus === 'CHANGES_REQUESTED') && (
          <footer className="flex max-h-[45dvh] shrink-0 overflow-y-auto flex-wrap items-center justify-between gap-2 border-t border-border bg-surface-raised p-3 sm:px-6 sm:py-4">
            {canAct ? (
              <>
                {approvalError && <p role="alert" className="w-full text-sm text-danger">{approvalError}</p>}
                {noteOpen && (
                  <label className="w-full text-sm font-medium text-content-primary">Approval note (optional)
                    <textarea rows={2} value={note} disabled={actionBusy !== null}
                      placeholder="What did you verify?"
                      onChange={event => setNote(event.target.value)}
                      className="mt-1 block w-full rounded-lg border border-border bg-surface p-2 font-normal" />
                  </label>
                )}
                <div className="min-w-0 text-sm">
                  <p className="font-medium text-content-primary">Your review is pending</p>
                  <button type="button" aria-expanded={noteOpen} className="min-h-8 text-primary-subtle-foreground underline"
                    onClick={() => setNoteOpen(value => !value)}>
                    {noteOpen ? 'Hide approval note' : note ? 'Edit approval note' : 'Add approval note'}
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" className="min-h-10" leftIcon={<MessageSquareWarning className="h-4 w-4" />}
                    disabled={actionBusy !== null} onClick={() => { setApprovalError(''); setChangeError(''); setRejectOpen(true) }}>
                    Request changes
                  </Button>
                  <Button variant="success" size="sm" className="min-h-10" leftIcon={<CheckCircle2 className="h-4 w-4" />}
                    isLoading={actionBusy === 'approve'} disabled={actionBusy !== null} onClick={() => void handleApprove()}>
                    Approve
                  </Button>
                </div>
              </>
            ) : approvedByMe ? (
              <>
                <p role="status" className="flex items-center gap-2 text-sm font-medium text-content-primary">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  You approved this change.
                </p>
                <Button variant="secondary" size="sm" onClick={onClose}>Done</Button>
              </>
            ) : (
              <Button variant="primary" size="sm" leftIcon={<RefreshCw className="h-4 w-4" />}
                onClick={() => setReRequestOpen(true)}>
                Re-request review
              </Button>
            )}
          </footer>
        )}
      </div>

      {/* Request-changes reason dialog */}
      <FormDialog
        isOpen={rejectOpen}
        onClose={closeReject}
        title="Request changes"
        description="Explain what needs to change. The configuration moves to “Changes requested”."
        onSubmit={handleReject}
        submitText="Request changes"
        isSubmitting={actionBusy === 'reject'}
        submitDisabled={!rejectReason.trim()}
      >
        {changeError && <p role="alert" className="mb-2 text-sm text-danger">{changeError}</p>}
        <Textarea
          label="Reason"
          value={rejectReason}
          onChange={(e) => setRejectReason(e.target.value)}
          placeholder="Describe the requested changes…"
          rows={4}
          aria-label="Rejection reason"
        />
      </FormDialog>

      {/* Re-request review dialog (reuses the shared approval submission dialog) */}
      <ApprovalSubmissionDialog
        isOpen={reRequestOpen}
        onClose={closeReRequest}
        onSubmit={handleReRequest}
        configName={config.name}
        submitterId={currentUserId}
        creatorId={config.createdBy?.id}
        fetchUsers={fetchUsers}
        fetchTags={fetchTags}
        key={config.id}
        initialSelectedEnvironments={config.reviewEnvironmentIds?.length ? config.reviewEnvironmentIds : config.tags?.map(t => t.tagId) ?? []}
      />
    </div>
    </OverlayPortal>
  )
}

export default ReviewsDrawer
