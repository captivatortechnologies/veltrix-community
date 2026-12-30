import { LoaderCircle, RefreshCw } from 'lucide-react'

interface Props {
  title: string
  error: string | null
  onRetry: () => void
}

export function RecordLoadState({ title, error, onRetry }: Props) {
  return (
    <section className="mx-auto max-w-4xl rounded-xl border border-border bg-surface-raised p-5 text-content-primary shadow-sm sm:p-6">
      <h1 className="mb-5 text-2xl font-bold">{title}</h1>
      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-surface p-4">
          <p role="alert" className="text-sm">{error}</p>
          <button type="button" onClick={onRetry}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover">
            <RefreshCw size={16} aria-hidden /> Retry
          </button>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm text-content-secondary">
          <LoaderCircle size={18} className="motion-safe:animate-spin" aria-hidden /> Loading…
        </p>
      )}
    </section>
  )
}
