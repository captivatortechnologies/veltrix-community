import { ReleasePreview } from './ReleasePreview'
import React from 'react'
import { Rocket } from 'lucide-react'
import { Modal } from '@/components/shared/Modal/Modal'
import { Button } from '@/components/shared/Button'
import type { ConfigurationCanvasListItem as ConfigItem } from '@/components/shared/ConfigurationCanvas'

interface DeployConfirmDialogProps {
  /** The configuration awaiting confirmation; null keeps the dialog closed. */
  config: ConfigItem | null
  blockedReason: (config: ConfigItem) => string | null
  onCancel: () => void
  onConfirm: (environmentId: string) => void
}

/** Show saved destinations up front. Every release still targets exactly one environment. */
export const DeployConfirmDialog: React.FC<DeployConfirmDialogProps> = ({ config, onCancel, onConfirm, blockedReason }) => {
  const environments = config?.tags ?? []
  const selected = environments.length === 1 ? environments[0] : undefined
  function reasonFor(tag: typeof environments[number]) {
    if (!config) return 'No configuration selected.'
    if (config.reviewEnvironmentIds?.length && !config.reviewEnvironmentIds.includes(tag.tagId)) {
      return 'Outside this review. Request approval for this environment first.'
    }
    return blockedReason({ ...config, tags: [tag] })
  }
  const blocked = selected && reasonFor(selected)
  const multiple = environments.length > 1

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
          {!multiple && <Button
            variant="primary"
            leftIcon={<Rocket className="h-4 w-4" aria-hidden="true" />}
            disabled={!selected || !!blocked}
            onClick={() => selected && !blocked && onConfirm(selected.tagId)}
          >
            {selected ? `Deploy to ${selected.tag.name}` : 'Deploy'}
          </Button>}
        </div>
      }
    >
      {config && (
        <div className="space-y-4 text-sm text-content-secondary">
          {multiple && (
            <section aria-label="Saved environments" className="space-y-3">
              <div>
                <h3 className="font-semibold text-content-primary">Saved environments</h3>
                <p className="mt-1">Deploy to one environment at a time. The other environments stay unchanged.</p>
              </div>
              <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
                {environments.map(tag => {
                  const reason = reasonFor(tag)
                  return <li key={tag.tagId} className="flex flex-wrap items-center justify-between gap-3 p-3">
                    <div className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
                      <p className="font-semibold text-content-primary">{tag.tag.name}</p>
                      <p className="mt-1 text-xs">{reason || 'Assigned to this configuration'}</p>
                    </div>
                    <Button variant="primary" disabled={!!reason} leftIcon={<Rocket size={16} aria-hidden />}
                      aria-label={'Deploy to ' + tag.tag.name} onClick={() => !reason && onConfirm(tag.tagId)}>Deploy</Button>
                  </li>
                })}
              </ul>
            </section>
          )}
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
          {(selected || multiple) && !blocked && <ReleasePreview config={config} />}
        </div>
      )}
    </Modal>
  )
}
