import { ReleasePreview } from './ReleasePreview'
import React, { useState } from 'react'
import { Rocket } from 'lucide-react'
import { Modal } from '@/components/shared/Modal/Modal'
import { Button } from '@/components/shared/Button'
import { Select } from '@/components/shared/Select'
import type { ConfigurationCanvasListItem as ConfigItem } from '@/components/shared/ConfigurationCanvas'

interface DeployConfirmDialogProps {
  /** The configuration awaiting confirmation; null keeps the dialog closed. */
  config: ConfigItem | null
  blockedReason: (config: ConfigItem) => string | null
  onCancel: () => void
  onConfirm: (environmentId: string) => void
}

/**
 * Names what is about to be deployed and where before anything is sent. A
 * configuration assigned to several environments must have one picked here —
 * a deployment targets exactly one.
 */
export const DeployConfirmDialog: React.FC<DeployConfirmDialogProps> = ({ config, onCancel, onConfirm, blockedReason }) => {
  const environments = config?.tags ?? []
  const [environmentId, setEnvironmentId] = useState(environments.length === 1 ? environments[0].tagId : '')
  const selected = environments.find((t) => t.tagId === environmentId)

  const blocked = config && selected ? blockedReason({ ...config, tags: [selected] }) : null

  return (
    <Modal
      isOpen={config !== null}
      onClose={onCancel}
      title="Deploy configuration"
      subtitle={config ? `${config.name} · v${config.version}` : undefined}
      size="lg"
      className="flex max-h-[94dvh] flex-col"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant="primary"
            leftIcon={<Rocket className="h-4 w-4" aria-hidden="true" />}
            disabled={!selected || !!blocked}
            onClick={() => selected && !blocked && onConfirm(selected.tagId)}
          >
            {selected ? `Deploy to ${selected.tag.name}` : 'Deploy'}
          </Button>
        </div>
      }
    >
      {config && (
        <div className="space-y-4 text-sm text-content-secondary">
          {environments.length > 1 ? (
            <Select
              label="Environment"
              placeholder="Choose an environment"
              helperText="This configuration is assigned to several environments. Each deployment targets one."
              options={environments.map((t) => ({ value: t.tagId, label: t.tag.name }))}
              value={environmentId}
              onChange={setEnvironmentId}
              fullWidth
            />
          ) : null}
          {blocked ? <p role="alert" className="rounded-lg bg-danger-subtle p-3 text-danger-subtle-foreground">{blocked}</p> : selected && (
            <div className="rounded-xl border border-border bg-surface p-4 [overflow-wrap:anywhere]">
              <p className="flex items-center gap-2 font-semibold text-content-primary"><Rocket size={16} aria-hidden /> Release summary</p>
              <dl className="my-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-2">
                <dt>Configuration</dt><dd className="font-medium text-content-primary">{config.name} · v{config.version}</dd>
                <dt>Environment</dt><dd className="font-medium text-content-primary">{selected.tag.name}</dd>
              </dl>
              <p>Targets in {selected.tag.name} will receive this version when the deployment runs.</p>
            </div>
          )}
          {selected && !blocked && <ReleasePreview config={config} />}
        </div>
      )}
    </Modal>
  )
}
