import React from 'react'
import { MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/shared/Button'
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator } from '@/components/shared/DropdownMenu'
import type { RowAction, RowActionId, RowActionSet } from './rowActions'
import type { BusyState, ConfigItem } from './types'

const EMPHASISED = new Set<RowActionId>(['deploy', 'submit'])

const BUSY_ACTION: Partial<Record<RowActionId, BusyState['action']>> = {
  validate: 'validate',
  deploy: 'deploy',
  duplicate: 'duplicate',
  rollback: 'rollback',
}

const MENU_TRIGGER_CLASS =
  'rounded-md p-1.5 text-content-secondary hover:bg-surface-hover hover:text-content-primary'

interface ConfigActionsMenuProps {
  config: ConfigItem
  actions: RowActionSet
  busy: BusyState | null
  onAction: (id: RowActionId) => void
  /** Shows the primary action as an icon on phones, where a table row has no room for its label. */
  collapseLabel?: boolean
}

/**
 * A configuration's actions as one labelled primary button and a "More
 * actions" menu. Used by the configuration tables and the details dialog, so
 * the same action reads the same everywhere.
 */
export const ConfigActionsMenu: React.FC<ConfigActionsMenuProps> = ({
  config,
  actions,
  busy,
  onAction,
  collapseLabel = false,
}) => {
  const { primary, groups } = actions
  const isRunning = (action: RowAction) => busy?.id === config.id && busy.action === BUSY_ACTION[action.id]

  return (
    <div className="flex items-center justify-end gap-1.5">
      {primary && (
        <Button
          size="sm"
          variant={EMPHASISED.has(primary.id) ? 'primary' : 'secondary'}
          leftIcon={<primary.icon className="h-4 w-4" aria-hidden="true" />}
          disabled={primary.disabled}
          isLoading={isRunning(primary)}
          aria-label={`${primary.label}: ${config.name}`}
          onClick={() => onAction(primary.id)}
          className="whitespace-nowrap"
        >
          <span className={collapseLabel ? 'hidden sm:inline' : undefined}>{primary.label}</span>
        </Button>
      )}
      {groups.length > 0 && (
        <DropdownMenu
          label={`More actions for ${config.name}`}
          trigger={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
          showChevron={false}
          triggerClassName={MENU_TRIGGER_CLASS}
          widthClassName="w-64"
          floating
        >
          {groups.map((group, index) => (
            <React.Fragment key={group[0].id}>
              {index > 0 && <DropdownMenuSeparator />}
              {group.map((action) => (
                <DropdownMenuItem
                  key={action.id}
                  icon={<action.icon className="h-4 w-4" aria-hidden="true" />}
                  tone={action.tone}
                  disabled={action.disabled}
                  description={action.reason}
                  onSelect={() => onAction(action.id)}
                >
                  {action.label}
                </DropdownMenuItem>
              ))}
            </React.Fragment>
          ))}
        </DropdownMenu>
      )}
    </div>
  )
}
