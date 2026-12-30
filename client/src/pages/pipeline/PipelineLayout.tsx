import type { ReactNode } from 'react'
import { AlertCircle } from 'lucide-react'

export function PageHeader({ icon, title, description, actions, inlineAction }: {
  inlineAction?: boolean
  icon: ReactNode
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <header className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1">
      <div className="contents">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-content-primary">
          <span aria-hidden="true" className="text-amber-700 dark:text-amber-400">{icon}</span>{title}
        </h1>
        <p className="col-span-2 row-start-2 text-sm text-content-secondary">{description}</p>
      </div>
      <div className={inlineAction ? 'col-start-2 row-start-1' : 'col-span-2 flex flex-wrap items-center gap-2 lg:col-span-1 lg:col-start-2 lg:row-start-1'}>{actions}</div>
    </header>
  )
}

export type DataStatus = 'ready' | 'loading' | 'empty' | 'error'

export function DataState({ status, children, loadingLabel, skeletonRows = 2, error, errorTitle, onRetry, empty }: {
  status: DataStatus
  children?: ReactNode
  loadingLabel?: string
  skeletonRows?: number
  error?: unknown
  errorTitle?: string
  onRetry?: () => void
  empty?: { title: string; description?: string; icon?: ReactNode }
}) {
  if (status === 'ready') return children
  if (status === 'loading') return (
    <div role="status" className="space-y-2 p-4">
      <span className="sr-only">{loadingLabel ?? 'Loading'}</span>
      {Array.from({ length: skeletonRows }, (_, i) => (
        <div key={i} className="h-14 rounded-lg bg-surface-sunken motion-safe:animate-pulse" />
      ))}
    </div>
  )
  const failed = status === 'error'
  const detail = failed ? (error instanceof Error ? error.message : typeof error === 'string' && error) : empty?.description
  return (
    <div role={failed ? 'alert' : 'status'} className="flex flex-col items-center gap-2 p-6 text-center text-sm text-content-secondary">
      {failed ? <AlertCircle aria-hidden="true" className="text-danger" /> : empty?.icon}
      <p className="font-semibold text-content-primary">{failed ? errorTitle : empty?.title}</p>
      {detail && <p className="max-w-full break-words">{detail}</p>}
      {failed && onRetry && <button className="rounded-lg border border-border px-4 py-2 hover:bg-surface-hover" onClick={onRetry}>Retry</button>}
    </div>
  )
}
