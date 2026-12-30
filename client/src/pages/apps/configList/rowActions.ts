import { canValidate } from '../validationStatus'
import {
  CheckCircle2,
  Copy,
  Edit2,
  GitPullRequest,
  Rocket,
  RotateCcw,
  Send,
  Ticket,
  Trash2,
  type LucideIcon,
} from 'lucide-react'
import { deployNextStep, type NextStepActionKind } from './deployNextStep'
import { deployButtonTitle } from './deployPrerequisites'
import type { ApprovalSummary, ConfigAction, ConfigItem } from './types'

export type RowActionId =
  | 'validate'
  | 'edit'
  | 'submit'
  | 'reviews'
  | 'tickets'
  | 'deploy'
  | 'rollback'
  | 'duplicate'
  | 'delete'

export interface RowAction {
  id: RowActionId
  label: string
  icon: LucideIcon
  tone?: 'danger'
  disabled?: boolean
  /** Why the action is unavailable, shown under its label. */
  reason?: string
}

export interface RowActionSet {
  /** The one action that moves this configuration forward. */
  primary: RowAction | null
  /** Everything else, in groups separated in the menu; destructive actions come last. */
  groups: RowAction[][]
}

const ROLLBACK_STATUSES = new Set(['DEPLOYED', 'DEPLOYMENT_FAILED'])

const PRIMARY_FOR_STEP: Partial<Record<NextStepActionKind, RowActionId>> = {
  submit: 'submit',
  reviews: 'reviews',
  deploy: 'deploy',
}

/** True when the row's primary button already offers the next step's action. */
export function isPrimaryStepAction(kind: NextStepActionKind): boolean {
  return kind in PRIMARY_FOR_STEP
}

interface RowActionInput {
  config: ConfigItem
  blockedReason: string | null
  approvalSummary?: ApprovalSummary
  /** The actions the page can perform; anything else is left out. */
  available: ReadonlySet<RowActionId>
  busy?: boolean
}

/**
 * A configuration's actions, defined once for the tables and the details
 * dialog: which one is primary (the same step the row's hint names), which are
 * disabled and why, and how the rest are grouped.
 */
export function buildRowActions({
  config,
  blockedReason,
  approvalSummary,
  available,
  busy = false,
}: RowActionInput): RowActionSet {
  const isDraft = config.status === 'DRAFT'
  const all: Record<RowActionId, RowAction | null> = {
    validate: canValidate(config.status)
      ? { id: 'validate', label: 'Validate', icon: CheckCircle2, disabled: busy }
      : null,
    edit: { id: 'edit', label: 'Edit', icon: Edit2 },
    submit: isDraft ? { id: 'submit', label: 'Submit for approval', icon: Send } : null,
    reviews: { id: 'reviews', label: 'Reviews and comments', icon: GitPullRequest },
    tickets: { id: 'tickets', label: 'Change and issue tickets', icon: Ticket },
    deploy: {
      id: 'deploy',
      label: config.status === 'ROLLED_BACK' ? 'Redeploy' : config.status === 'DEPLOYMENT_FAILED' ? 'Retry deployment' : 'Deploy',
      icon: Rocket,
      disabled: !!blockedReason || busy,
      reason: blockedReason ? deployButtonTitle(blockedReason, approvalSummary) : undefined,
    },
    rollback: ROLLBACK_STATUSES.has(config.status)
      ? { id: 'rollback', label: 'Roll back', icon: RotateCcw, disabled: busy }
      : null,
    duplicate: { id: 'duplicate', label: 'Duplicate', icon: Copy, disabled: busy },
    delete: {
      id: 'delete',
      label: 'Delete',
      icon: Trash2,
      tone: 'danger',
      disabled: !isDraft,
      reason: isDraft ? undefined : 'Only drafts can be deleted',
    },
  }
  const pick = (id: RowActionId) => (available.has(id) ? all[id] : null)

  const step = deployNextStep(config, blockedReason)
  const preferred = step?.action ? PRIMARY_FOR_STEP[step.action.kind] : undefined
  const primary = (preferred && pick(preferred)) || pick('edit')

  const layout: RowActionId[][] = [
    ['validate', 'edit', 'submit', 'reviews', 'tickets'],
    ['deploy', 'rollback'],
    ['duplicate'],
    ['delete'],
  ]
  const groups = layout
    .map((ids) =>
      ids
        .filter((id) => id !== primary?.id)
        .map(pick)
        .filter((action): action is RowAction => action !== null),
    )
    .filter((group) => group.length > 0)

  return { primary, groups }
}

export interface ConfigRowActionHandlers {
  onValidate: ConfigAction
  onEdit: ConfigAction
  onLinkTicket: ConfigAction
  onSubmitApproval: ConfigAction
  onReviews: ConfigAction
  onDeploy: ConfigAction
  onDuplicate: ConfigAction
  onDelete: ConfigAction
  onRollback?: ConfigAction
}

/** Maps each action to the page's handler; an action without a handler is not offered. */
export function actionHandlers(handlers: Partial<ConfigRowActionHandlers>): Partial<Record<RowActionId, ConfigAction>> {
  const map: Partial<Record<RowActionId, ConfigAction | undefined>> = {
    validate: handlers.onValidate,
    edit: handlers.onEdit,
    tickets: handlers.onLinkTicket,
    submit: handlers.onSubmitApproval,
    reviews: handlers.onReviews,
    deploy: handlers.onDeploy,
    rollback: handlers.onRollback,
    duplicate: handlers.onDuplicate,
    delete: handlers.onDelete,
  }
  return Object.fromEntries(Object.entries(map).filter(([, handler]) => handler)) as Partial<
    Record<RowActionId, ConfigAction>
  >
}
