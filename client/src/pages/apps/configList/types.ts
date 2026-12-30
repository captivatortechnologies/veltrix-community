import type { ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas'

export type ConfigItem = ConfigurationCanvasListItem

export interface ApprovalSummary {
  approved: number
  total: number
}

export type ApprovalSummaries = Record<string, ApprovalSummary>

export type BusyAction = 'validate' | 'deploy' | 'duplicate' | 'rollback'

export interface BusyState {
  id: string
  action: BusyAction
}
export type ConfigAction = (config: ConfigItem) => unknown
