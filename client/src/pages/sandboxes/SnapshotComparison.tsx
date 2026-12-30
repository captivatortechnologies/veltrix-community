import { useState } from 'react'
import { compareSnapshots, comparisons } from './compareSnapshots'

export function SnapshotComparison({ configKey }: { configKey: string }) {
  const [expected, setExpected] = useState('')
  const [observed, setObserved] = useState('')
  const [error, setError] = useState('')
  const [report, setReport] = useState<ReturnType<typeof compareSnapshots>>()
  const rule = comparisons[configKey]
  if (!rule) return null
  function reset() {
    setError('')
    setReport(undefined)
  }
  const example = JSON.stringify([rule.example], null, 2)
  return (
    <section className="space-y-3 border-t border-border pt-4">
      <h3 className="font-semibold">Compare snapshots</h3>
      <p className="text-xs leading-5 text-content-secondary">
        Paste matching JSON lists from your configuration and a separate vendor export. Only{' '}
        {rule.fields.join(' and ')} {rule.fields.length > 1 ? 'are' : 'is'} compared.
        {rule.choices ? ' Allowed values are ' + rule.choices.join(' and ') + '.' : ''} Leave out secrets and
        files. Inputs stay in this tab and never clear live drift alerts.
      </p>
      <details>
        <summary className="cursor-pointer text-xs font-medium underline">View sample format</summary>
        <pre className="mt-2 whitespace-pre-wrap break-all rounded-lg bg-surface p-3 text-xs">{example}</pre>
      </details>
      {(['Expected state', 'Observed state'] as const).map((label, i) => (
        <label className="block text-xs font-medium" key={label}>
          {label}
          <textarea
            aria-label={label}
            spellCheck={false}
            autoComplete="off"
            maxLength={200000}
            rows={3}
            placeholder={i ? 'Paste vendor values' : 'Paste configuration values'}
            className="mt-1 block w-full rounded-lg border border-border bg-surface-raised p-2 font-mono text-xs text-content-primary"
            value={i ? observed : expected}
            onChange={(e) => {
              reset()
              ;(i ? setObserved : setExpected)(e.target.value)
            }}
          />
        </label>
      ))}
      <div className="flex flex-wrap items-center gap-4">
        <button
          type="button"
          className="rounded-lg border border-border-strong bg-surface px-3 py-2 text-xs font-semibold hover:bg-surface-hover"
          onClick={() => {
            reset()
            try {
              setReport(compareSnapshots(configKey, expected, observed))
            } catch (e) {
              setError(e instanceof Error ? e.message : 'Cannot compare these entries.')
            }
          }}
        >
          Compare values
        </button>
        <button
          type="button"
          className="text-xs underline"
          onClick={() => {
            reset()
            setExpected('')
            setObserved('')
          }}
        >
          Clear inputs
        </button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
      {report && (
        <div className="rounded-lg bg-surface p-3 text-xs leading-5">
          <p className="font-semibold" role="status">
            {report.matched} matched · {report.changed} changed · {report.missing} missing · {report.extra}{' '}
            extra
          </p>
          <ul className="max-h-48 overflow-auto">
            {report.changes.map((text, i) => (
              <li className="mt-1 border-t border-border pt-1" key={i}>
                {text}
              </li>
            ))}
          </ul>
          <p className="mt-1 text-content-secondary">
            Snapshot comparison only. Confirm differences on the target before taking action.
          </p>
        </div>
      )}
    </section>
  )
}
