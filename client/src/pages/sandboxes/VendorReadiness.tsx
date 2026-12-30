import { Cable, CircleDashed, CircleAlert, FileCheck2 } from 'lucide-react'
import type { CollectorRuntime } from '../../services/sandboxApi'

const stateText = {
  undeployed: 'Awaiting deployment',
  unregistered: 'Install configuration',
  noTarget: 'Target unavailable',
  missing: 'Profile needed',
  invalid: 'Check profile or token',
  configured: 'Profile validated',
}

type Item = { key: string; vendor: string; title: string }

export function VendorReadiness({
  entries,
  runtime,
  selected,
  inspect,
}: {
  entries: Item[]
  runtime: CollectorRuntime
  selected?: string
  inspect: (key: string) => void
}) {
  const records = runtime.readiness
  if (!records)
    return (
      <p className="text-sm text-content-secondary">
        Workspace setup status unavailable. Retrying in one minute.
      </p>
    )
  const configured = records.filter((row) => row.state === 'configured').length
  const vendors = [...new Set(entries.map((item) => item.vendor))]
  return (
    <section aria-label="Vendor setup" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="inline-flex items-center gap-2 text-base font-semibold">
          <Cable size={18} /> Vendor connections
        </h2>
        <span className="text-xs font-semibold text-content-secondary">
          {configured} of {entries.length} collector types configured
        </span>
      </div>
      <p className="text-sm leading-5 text-content-secondary">
        {records.length && records.every((row) => row.state === 'undeployed')
          ? 'Deploy a configuration to a test target first. Select a collector below for its read-only profile.'
          : 'Profiles are checked against the latest successful deployment of each type. Confirm live access in the latest target check.'}
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        {vendors.map((vendor) => {
          const items = entries.filter((item) => item.vendor === vendor)
          return (
            <div
              key={vendor}
              className={
                'overflow-hidden rounded-xl border border-border bg-surface-raised' +
                (items.length > 1 ? ' lg:col-start-2 lg:row-start-1 lg:row-span-2' : '')
              }
            >
              <div className="border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold">{vendor}</h3>
                <p className="mt-1 text-xs text-content-secondary">
                  {items[0].key.startsWith('microsoft-entra-id/')
                    ? 'Microsoft Graph or HTTPS feed'
                    : 'Read-only HTTPS feed'}
                </p>
              </div>
              <div className="divide-y divide-border">
                {items.map(({ key, title }) => {
                  const record = records.find((row) => row.key === key)
                  const state = record?.state
                  const Icon =
                    state === 'configured' ? FileCheck2 : state === 'invalid' ? CircleAlert : CircleDashed
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={key === selected}
                      aria-label={'Inspect setup for ' + title}
                      onClick={() => inspect(key)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left text-[13px] hover:bg-surface-hover aria-pressed:bg-primary-subtle"
                    >
                      <span className="font-semibold">{title}</span>
                      <span className="inline-flex items-center gap-1.5 text-xs text-content-secondary">
                        <Icon
                          size={14}
                          className={
                            state === 'configured'
                              ? 'text-success'
                              : state === 'invalid'
                                ? 'text-warning'
                                : ''
                          }
                        />
                        {state ? stateText[state] : 'Unavailable'}
                        {!!record?.targets && ' · ' + record.profiles + '/' + record.targets}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}
