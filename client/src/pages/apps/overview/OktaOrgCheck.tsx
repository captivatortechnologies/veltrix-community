import { useState } from 'react'
import { ArrowRight, Building2, CircleCheck, TriangleAlert } from 'lucide-react'
import { checkOktaOrgs, type PlatformTag } from '../appConfigResources'

export function OktaOrgCheck({ env, tags }: { env: string; tags: PlatformTag[] }) {
  const [target, select] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ shared: boolean; verified: boolean }>()
  const [error, setError] = useState('')
  const shared = result?.shared
  async function verify() {
    if (!target || busy) return
    setBusy(true)
    setResult(undefined)
    setError('')
    try {
      setResult(await checkOktaOrgs(env, target))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const label = 'block text-xs font-medium text-content-secondary mb-1.5'
  return (
    <div className="rounded-xl border border-border p-4 space-y-4">
      <div>
        <h4 className="font-semibold flex items-center gap-2">
          <Building2 size={17} aria-hidden />
          Check Okta organizations
        </h4>
        <p className="mt-1 text-content-secondary">
          Compare the source and destination before promotion. This check reads connection details without
          deploying changes.
        </p>
      </div>
      <div className="flex gap-3 items-end flex-wrap">
        <div className="flex-1 min-w-44">
          <span className={label}>Source</span>
          <div className="rounded-lg border border-border bg-surface px-3 py-2 min-h-10 break-all">
            {tags.find((t) => t.id === env)?.name}
          </div>
        </div>
        <ArrowRight className="mb-3 hidden sm:block text-content-secondary" size={16} aria-hidden />
        <label className="flex-1 min-w-44">
          <span className={label}>Destination</span>
          <select
            aria-label="Compare Okta destination"
            value={target}
            disabled={busy}
            onChange={(e) => {
              select(e.target.value)
              setResult(undefined)
              setError('')
            }}
            className="rounded-lg border border-border bg-surface-raised w-full min-h-10 px-3 py-2"
          >
            <option value="">Choose environment</option>
            {tags
              .filter((t) => t.id !== env)
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        </label>
        <button
          type="button"
          disabled={!target || busy}
          onClick={verify}
          className="rounded-lg px-4 py-2 min-h-10 font-medium disabled:opacity-50 bg-primary text-primary-foreground"
        >
          {busy ? 'Checking…' : 'Check organizations'}
        </button>
      </div>
      {error && (
        <p role="alert" className="rounded-lg p-3 text-danger-subtle-foreground bg-danger-subtle">
          {error}
        </p>
      )}
      {result && (
        <div
          role="status"
          className={
            'rounded-lg p-3 flex gap-3 ' +
            (shared
              ? 'bg-warning-subtle text-warning-subtle-foreground'
              : 'bg-success-subtle text-success-subtle-foreground')
          }
        >
          {shared ? (
            <TriangleAlert className="shrink-0" size={18} aria-hidden />
          ) : (
            <CircleCheck className="shrink-0" size={18} aria-hidden />
          )}
          <div>
            <strong>
              {!result.verified
                ? 'Shared connection · Promotion blocked'
                : shared
                  ? 'Same Okta organization'
                  : 'Separate Okta organizations verified'}
            </strong>
            <p className="mt-1">
              {!result.verified
                ? 'Both environments point to one connection. Its credential does not match both environments. Connect the destination to a separate Okta org before testing organization-wide changes.'
                : shared
                  ? 'Both environments returned the same organization ID. Only supported, isolated objects can be promoted.'
                  : 'Okta returned different organization IDs. Check approvals, linked objects and destination permissions before promotion.'}
            </p>
            {shared && (
              <a href="/apps/okta-identity/connections" className="inline-block underline font-medium mt-2">
                Review connections
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
