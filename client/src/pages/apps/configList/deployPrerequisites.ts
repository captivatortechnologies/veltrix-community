import type { ApprovalSummary, ConfigItem } from './types'

/** The reasons a deploy can be blocked. One source for the tooltip, the row hint and its tests. */
export const BLOCK_REASON = {
  approval: 'Approve this configuration to deploy',
  environment: 'Assign an environment to deploy',
  domain: 'Select a domain for this configuration to deploy',
  connectionPrefix: 'Register a ',
} as const

export const missingConnectionReason = (componentTypes: string[], scope = ''): string =>
  `${BLOCK_REASON.connectionPrefix}${connectionTargetLabel(componentTypes)} connection${scope} to deploy`

/**
 * The prerequisites every deployable configuration shares: an approval (or a
 * retryable failed/rolled-back state) and an assigned environment. Editing a
 * config resets it to DRAFT and forces re-approval. On plans without approval
 * workflows a DRAFT or pending config deploys without approval.
 */
export function approvalAndEnvironmentBlock(config: ConfigItem, approvalWorkflowEnabled = true): string | null {
  const retryable = config.status === 'DEPLOYMENT_FAILED' || config.status === 'ROLLED_BACK'
  const unlockedByPlan =
    !approvalWorkflowEnabled && (config.status === 'DRAFT' || config.status === 'PENDING_APPROVAL')
  if (config.status !== 'APPROVED' && !retryable && !unlockedByPlan) return BLOCK_REASON.approval
  if (!config.tags?.[0]?.tagId) return BLOCK_REASON.environment
  return null
}

export function deployButtonTitle(
  blockedReason: string | null,
  summary: ApprovalSummary | undefined,
): string {
  return summary
    ? `${blockedReason ?? 'Deploy'} · Approved ${summary.approved}/${summary.total}`
    : blockedReason ?? 'Deploy'
}

export function connectionTargetLabel(componentTypes: string[]): string {
  return componentTypes.length > 0 ? componentTypes.join('/') : 'target'
}
