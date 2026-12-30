import { CircleAlert, RefreshCw } from 'lucide-react'

export function OverviewWarning({ unavailable, retry }: { unavailable: string[]; retry: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-raised p-4 text-sm text-content-primary">
      <CircleAlert className="shrink-0 text-warning" size={20} aria-hidden />
      <div className="min-w-0 flex-1 basis-52">
        <p className="font-semibold">Setup progress unavailable</p>
        <p className="text-content-secondary">Could not load {unavailable.join(', ')}.</p>
      </div>
      <button type="button" onClick={retry} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 font-medium hover:bg-surface-hover">
        <RefreshCw size={15} aria-hidden />Retry
      </button>
    </div>
  )
}
