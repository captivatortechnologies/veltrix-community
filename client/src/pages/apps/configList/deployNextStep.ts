import { BLOCK_REASON } from './deployPrerequisites'
import type { ConfigItem } from './types'

export type NextStepActionKind = 'submit' | 'reviews' | 'edit' | 'connections' | 'deploy'

export interface DeployNextStep {
  tone: 'ready' | 'blocked' | 'waiting'
  text: string
  action?: { kind: NextStepActionKind; label: string }
}

const SETTLED_STATUSES = new Set(['DEPLOYED', 'DEPLOYING', 'DEPLOYMENT_QUEUED', 'DEPLOYMENT_PAUSED', 'ARCHIVED'])

/**
 * What stands between a configuration and its deployment, and the one action
 * that moves it forward — the visible counterpart of the reason that used to
 * exist only as a tooltip on the disabled Deploy button. Null when the row has
 * nothing to do (already deployed, deploying, archived).
 */
export function deployNextStep(config: ConfigItem, blockedReason: string | null): DeployNextStep | null {
  if (SETTLED_STATUSES.has(config.status)) return null
  if (!blockedReason && (config.status === 'ROLLED_BACK' || config.status === 'DEPLOYMENT_FAILED')) {
    return { tone: 'waiting', text: config.status === 'ROLLED_BACK' ? 'Review before redeploying' : 'Check the error before retrying',
      action: { kind: 'deploy', label: 'Deploy' } }
  }
  if (!blockedReason) {
    return { tone: 'ready', text: 'Ready to deploy', action: { kind: 'deploy', label: 'Deploy' } }
  }
  if (blockedReason === BLOCK_REASON.approval) {
    if (config.status === 'PENDING_APPROVAL') {
      return { tone: 'waiting', text: 'Waiting for approval', action: { kind: 'reviews', label: 'View reviews' } }
    }
    if (config.status === 'DRAFT') {
      return {
        tone: 'waiting',
        text: 'Needs approval before it can deploy',
        action: { kind: 'submit', label: 'Submit for approval' },
      }
    }
    return { tone: 'waiting', text: 'Needs approval before it can deploy', action: { kind: 'reviews', label: 'View reviews' } }
  }
  if (blockedReason === BLOCK_REASON.environment) {
    return { tone: 'blocked', text: 'Blocked: no environment assigned', action: { kind: 'edit', label: 'Assign one' } }
  }
  if (blockedReason === BLOCK_REASON.domain) {
    return { tone: 'blocked', text: 'Blocked: no domain selected', action: { kind: 'edit', label: 'Select one' } }
  }
  if (blockedReason.startsWith(BLOCK_REASON.connectionPrefix)) {
    return {
      tone: 'blocked',
      text: `Blocked: ${blockedReason.charAt(0).toLowerCase()}${blockedReason.slice(1).replace(/ to deploy$/, '')}`,
      action: { kind: 'connections', label: 'Add a connection' },
    }
  }
  return { tone: 'blocked', text: `Blocked: ${blockedReason}` }
}
