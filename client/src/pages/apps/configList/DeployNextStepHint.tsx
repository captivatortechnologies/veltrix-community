import React from 'react'
import { Link } from 'react-router-dom'
import { deployNextStep, type DeployNextStep } from './deployNextStep'
import { isPrimaryStepAction } from './rowActions'
import type { ConfigAction, ConfigItem } from './types'

const TONE_CLASS: Record<DeployNextStep['tone'], string> = {
  ready: 'text-success',
  blocked: 'text-warning',
  waiting: 'text-content-tertiary',
}

const ACTION_CLASS =
  'font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary rounded-sm disabled:opacity-50 disabled:no-underline'

export interface NextStepHandlers {
  onEdit: ConfigAction
  /** The app's Connections page, when it declares one. */
  connectionsHref?: string
}

interface DeployNextStepHintProps extends NextStepHandlers {
  config: ConfigItem
  blockedReason: string | null
  disabled?: boolean
}

/**
 * One line under a row's status: what blocks deployment and, when the fix is not
 * the row's own primary button, a link to it.
 */
export const DeployNextStepHint: React.FC<DeployNextStepHintProps> = ({
  config,
  blockedReason,
  disabled = false,
  onEdit,
  connectionsHref,
}) => {
  const step = deployNextStep(config, blockedReason)
  if (!step) return null

  const action = step.action && !isPrimaryStepAction(step.action.kind) ? step.action : undefined
  const accessibleLabel = action ? `${action.label}: ${config.name}` : undefined

  return (
    <div className="mt-1 max-w-xs text-xs">
      <span className={TONE_CLASS[step.tone]}>{step.text}</span>
      {action && action.kind === 'connections' && connectionsHref && (
        <>
          {' · '}
          <Link to={connectionsHref} className={ACTION_CLASS} aria-label={accessibleLabel}>
            {action.label}
          </Link>
        </>
      )}
      {action && action.kind === 'edit' && (
        <>
          {' · '}
          <button
            type="button"
            className={ACTION_CLASS}
            aria-label={accessibleLabel}
            disabled={disabled}
            onClick={() => void onEdit(config)}
          >
            {action.label}
          </button>
        </>
      )}
    </div>
  )
}
