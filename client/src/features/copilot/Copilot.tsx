import './copilot.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowUp, LockKeyhole, Sparkles, X, Loader2, Layers, GitBranch } from 'lucide-react'
import { useDialogShell } from '@/components/shared/Overlay/useDialogShell'
import api from '@/lib/apiClient'

interface Props {
  id: string
  title: string
  entryId?: string
}
interface Review {
  vendor?: string
  model?: string
  info: {
    app: string
    type: string
    purpose?: string
    selected: {
      action?: string
      count: number
      comparedWith?: number
      version?: number
      fields: { field: string; change: string; from?: unknown; to?: unknown }[]
    }
    current: {
      status: string
      version: number
      approvals: string[]
      openDrift: number
      comments: number
      ticketLinks: number
      environments: { blocked: boolean; linked: { direction: string; type: string }[] }[]
      deployments: { status: string; healthScore: number | null }[]
    }
  }
}
const prompts = ['Summarize this change', 'What could break?', 'How can I verify or roll back?']
const label = (s: string) => s.replace(/_/g, ' ').toLowerCase()
const message = (err: unknown) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
  'Unable to reach Copilot. Try again.'

export function Copilot(props: Props) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  return (
    <>
      <button
        type="button"
        title="Ask Copilot"
        aria-label="Ask Copilot"
        aria-haspopup="dialog"
        data-copilot-open={open}
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className="ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-surface px-3 py-2 text-sm font-semibold text-content-primary shadow-sm hover:bg-surface-hover"
      >
        <Sparkles size={16} className="text-content-primary" />
        <span className="hidden sm:inline">Copilot</span>
      </button>
      {open &&
        createPortal(<Panel key={props.id + props.entryId} {...props} onClose={close} />, document.body)}
    </>
  )
}

function Panel({ id, title, entryId, onClose }: Props & { onClose: () => void }) {
  const { containerRef } = useDialogShell({ isOpen: true, onClose })
  const endpoint = '/pipeline/copilot/' + id
  const [data, setData] = useState<Review>()
  const [error, setError] = useState('')
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [turns, setTurns] = useState<{ q: string; a: string }[]>([])
  const bottom = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    api
      .get<Review>(endpoint + '/context', { params: { entryId }, signal: controller.signal })
      .then((res) => setData(res.data))
      .catch((err) => {
        if (!controller.signal.aborted) setError(message(err))
      })
    return () => controller.abort()
  }, [endpoint, entryId])
  useEffect(() => {
    bottom.current?.scrollIntoView?.({ block: 'nearest' })
  }, [turns, busy, error])
  async function ask(q: string) {
    if (!q.trim() || busy || !data?.model) return
    setError('')
    setBusy(true)
    setQuestion('')
    try {
      const res = await api.post<{ text: string }>(
        endpoint + '/ask',
        {
          entryId,
          expectedModel: data.model,
          expectedVendor: data.vendor,
          question: q.trim(),
          previousQuestions: turns.slice(-3).map((t) => t.q),
        },
        { timeout: 32000 },
      )
      setTurns((prev) => [...prev, { q, a: res.data.text }])
    } catch (err) {
      setError(message(err))
      setQuestion(q)
    } finally {
      setBusy(false)
    }
  }
  const info = data?.info
  const current = info?.current
  const change = info?.selected
  const last = current?.deployments[0]
  const ready = !!data?.model && !busy
  const dependencies = [
    ...new Set(
      current?.environments.flatMap((e) =>
        e.linked.filter((l) => l.direction === 'requires').map((l) => l.type),
      ) ?? [],
    ),
  ]
  const short = change?.fields
    .slice(0, 5)
    .map((f) => f.field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase())
    .join(', ')
  return (
    <div
      className="fixed inset-0 z-[2147483000] flex justify-end bg-scrim/15"
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Change Copilot"
        ref={containerRef}
        tabIndex={-1}
        className="flex h-full w-full max-w-[460px] flex-col border-l border-border bg-surface text-sm text-content-primary shadow-2xl outline-none motion-safe:animate-in motion-safe:slide-in-from-right"
      >
        <header className="flex items-center gap-3 border-b border-border p-5">
          <span className="rounded-xl bg-primary p-2.5 text-primary-foreground">
            <Sparkles size={20} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">Copilot</h2>
            <p className="truncate text-xs text-content-secondary">
              {entryId ? 'History · ' + entryId.slice(0, 7) : 'Configuration review'} · Read only
            </p>
          </div>
          <button
            aria-label="Close Copilot"
            onClick={onClose}
            className="rounded-lg p-2 hover:bg-surface-hover"
          >
            <X size={18} />
          </button>
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 [overflow-wrap:anywhere]">
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-xs font-medium text-content-secondary">
              <GitBranch size={14} />
              {info?.app} {info && ' / ' + info.type}
            </div>
            <h3 className="text-lg font-semibold">{title}</h3>
          </div>
          {!error && !data && <p role="status">Reading the configuration…</p>}
          {info && current && change && (
            <>
              <section className="rounded-xl border border-border bg-surface-raised p-4">
                <h3 className="mb-2 flex items-center gap-2 font-semibold">
                  <Layers size={16} /> Change overview
                </h3>
                <p className="leading-6">
                  {change.action
                    ? 'Selected event · ' + label(change.action)
                    : change.version
                      ? 'Field snapshot v' +
                        change.version +
                        (change.comparedWith ? ' compared with v' + change.comparedWith : '')
                      : 'No field snapshot'}{' '}
                  · {change.count} field value{change.count === 1 ? '' : 's'} changed
                </p>
                {short && (
                  <p className="mt-2 text-xs leading-5 text-content-secondary">
                    {short}
                    {change.count > 5 ? ' …' : ''}
                  </p>
                )}
                {!!change.count && (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium">Inspect changes</summary>
                    {change.fields.map((f, i) => (
                      <div key={i} className="mt-2 flex justify-between gap-2 text-xs">
                        <code>{f.field}</code>
                        <span>
                          {f.change} ·{' '}
                          {[f.from, f.to]
                            .filter((v) => v !== undefined)
                            .map(String)
                            .join(' → ')}
                        </span>
                      </div>
                    ))}
                    {change.count > change.fields.length && (
                      <p>Showing the first {change.fields.length} fields.</p>
                    )}
                  </details>
                )}
                {info.purpose && (
                  <p className="mt-3 text-xs leading-5 text-content-secondary">{info.purpose}</p>
                )}
              </section>
              {dependencies.length > 0 && (
                <p className="leading-6">
                  <strong>Depends on </strong>
                  {dependencies.map((d) => d.replace(/-/g, ' ')).join(', ')}.
                </p>
              )}
              <section>
                <h3 className="mb-3 font-semibold">Current context · v{current.version}</h3>
                <dl className="divide-y divide-border text-[13px]">
                  {[
                    ['Pipeline', label(current.status)],
                    [
                      'Approved reviews',
                      current.approvals.filter((a) => a === 'APPROVED').length +
                        ' of ' +
                        current.approvals.length,
                    ],
                    [
                      'Environments',
                      current.environments.length +
                        ' linked · ' +
                        current.environments.filter((e) => e.blocked).length +
                        ' blocked',
                    ],
                    [
                      'Configuration links',
                      current.environments.reduce((n, e) => n + e.linked.length, 0),
                    ],
                    [
                      'Last deployment',
                      last
                        ? label(last.status) +
                          (last.healthScore != null ? ' · ' + last.healthScore + '% health' : '')
                        : 'None recorded',
                    ],
                    ['Open drift', current.openDrift],
                    ['Discussion', current.comments + ' comments · ' + current.ticketLinks + ' tickets'],
                  ].map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-2 py-2">
                      <dt className="text-content-secondary">{k}</dt>
                      <dd className="text-right font-medium first-letter:uppercase">{v}</dd>
                    </div>
                  ))}
                </dl>
              </section>
              {!data?.model && (
                <div className="rounded-xl border border-border bg-surface-raised p-4 leading-6">
                  <strong>Connect a model to ask questions</strong>
                  <p className="text-content-secondary">
                    An administrator can enable this app in{' '}
                    <a className="font-medium underline" href="/settings/ai">
                      Settings → AI
                    </a>
                    . This overview uses local records.
                  </p>
                </div>
              )}
            </>
          )}
          <div aria-live="polite" className="space-y-5">
            {turns.map((t, i) => (
              <div key={i} className="space-y-3">
                <p className="ml-auto w-fit max-w-[90%] rounded-xl bg-primary px-4 py-2.5 text-primary-foreground">
                  {t.q}
                </p>
                <p className="whitespace-pre-wrap leading-6">{t.a}</p>
              </div>
            ))}
            {busy && (
              <p role="status" className="flex items-center gap-2">
                <Loader2 size={16} className="animate-spin" /> Reviewing change…
              </p>
            )}
            {error && (
              <p role="alert" className="rounded-lg border border-border p-3">
                {error}
              </p>
            )}
          </div>
          <div ref={bottom} />
        </div>
        <form
          className="space-y-3 border-t border-border p-4"
          onSubmit={(e) => {
            e.preventDefault()
            void ask(question)
          }}
        >
          {data?.model && (
            <div className="flex flex-wrap gap-2">
              {prompts.map((q) => (
                <button
                  type="button"
                  key={q}
                  disabled={!ready}
                  onClick={() => void ask(q)}
                  className="rounded-full border border-border px-3 py-1.5 text-xs hover:bg-surface-hover"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
          <div className="flex items-end gap-2 rounded-xl border border-border bg-surface-raised p-2 focus-within:ring-2 focus-within:ring-focus">
            <textarea
              aria-label="Ask about this change"
              className="min-w-0 flex-1 resize-none bg-transparent p-1.5 outline-none"
              rows={2}
              maxLength={1200}
              disabled={!ready}
              placeholder="What will this change do?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void ask(question)
                }
              }}
            />
            <button
              type="submit"
              disabled={!ready || !question.trim()}
              aria-label="Send question"
              className="rounded-lg bg-primary p-2 text-primary-foreground disabled:opacity-40"
            >
              <ArrowUp size={17} />
            </button>
          </div>
          <p className="flex items-start gap-2 pr-9 text-xs text-content-secondary">
            <LockKeyhole size={14} className="shrink-0" />
            {data?.model
              ? data.vendor +
                ' · ' +
                data.model +
                ' receives your questions and filtered context. Omit secrets. Verify answers.'
              : 'No data sent to an AI provider.'}
          </p>
        </form>
      </div>
    </div>
  )
}
