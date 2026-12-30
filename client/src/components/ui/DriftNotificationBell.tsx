import { useEffect, useId, useRef, useState } from 'react'
import { Bell, RefreshCw, X } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { usePermissions } from '../../hooks/usePermissions'
import { pipelineApi } from '../shared/Pipeline'
import { DRIFT_QUERY_KEY } from '../shared/Pipeline/api/pipelineApi'
import { getUser } from '../../services/authService'

export function DriftNotificationBell() {
  const navigate = useNavigate()
  const { hasPermission } = usePermissions()
  const customerId = getUser()?.customerId
  const canRead = hasPermission('configuration-canvas', 'read')
  const enabled = canRead
  const { data, isError, isFetching, refetch } = useQuery({
    queryKey: [...DRIFT_QUERY_KEY, customerId, 'bell'],
    queryFn: () => pipelineApi.getDriftRecords({ isResolved: false, page: 1, limit: 3 }),
    enabled, refetchInterval: 30_000, retry: false,
  })
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()

  const dismiss = () => {
    setOpen(false)
    trigger.current?.focus()
  }
  useEffect(() => {
    if (!open || !enabled) return
    panel.current?.focus()
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open, enabled])

  if (!enabled) return null
  const count = isError ? undefined : data?.pagination.total
  const review = (severity?: string) => {
    setOpen(false)
    navigate('/pipeline/drift' + (severity ? '?severity=' + encodeURIComponent(severity) : ''))
  }
  return (
    <div ref={root} className="relative inline-flex">
      <button ref={trigger} type="button" aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={isError ? 'Drift alerts unavailable' : count === undefined ? 'Loading drift alerts' : `${count} open drift ${count === 1 ? 'alert' : 'alerts'}`}
        title="Notifications" onClick={() => setOpen(value => !value)}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-gray-200 hover:bg-slate-700">
        <Bell size={19} aria-hidden />
        {count !== undefined && count > 0 && (
          <span aria-hidden className="absolute right-0 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-danger-foreground">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>
      {open && (
        <div role="dialog" aria-label="Notifications" ref={panel} tabIndex={-1} id={panelId}
          className="fixed inset-x-3 top-[4.5rem] z-50 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-xl border border-border bg-surface-raised text-left text-content-primary shadow-xl outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-96">
          <div className="flex items-center gap-1 border-b border-border py-2 pl-4 pr-2">
            <h2 className="mr-auto font-semibold">Notifications</h2>
            <button type="button" aria-label="Refresh notifications" className="rounded-lg p-3 hover:bg-surface-hover" disabled={isFetching} onClick={() => void refetch()}><RefreshCw size={16} aria-hidden /></button>
            <button type="button" aria-label="Close notifications" className="rounded-lg p-3 hover:bg-surface-hover" onClick={dismiss}><X size={16} aria-hidden /></button>
          </div>
          {isError ? (
            <div role="alert" className="p-4 text-sm">Could not load drift alerts. <button type="button" className="underline" onClick={() => void refetch()}>Retry</button></div>
          ) : count === undefined ? <p role="status" className="p-4 text-sm">Loading alerts…</p> : (
            <>
              <p role="status" className="bg-surface px-4 py-3 text-sm text-content-secondary">
                {count ? `${count} open drift ${count === 1 ? 'alert' : 'alerts'}` : 'No open drift alerts'}
              </p>
              <ul className="divide-y divide-border">
                {data?.data?.map(record => (
                  <li key={record.id} className="space-y-2 px-4 py-3 text-sm [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${record.severity === 'critical'
                        ? 'bg-danger-subtle text-danger-subtle-foreground' : record.severity === 'warning'
                        ? 'bg-warning-subtle text-warning-subtle-foreground' : 'bg-surface text-content-secondary'}`}>{record.severity}</span>
                      <span className="font-semibold">{record.environment?.name || record.environmentId}</span>
                    </div>
                    <p>{record.appId} · {record.configTypeId}</p>
                    <time dateTime={record.detectedAt} className="block text-xs text-content-secondary">{new Date(record.detectedAt).toLocaleString()}</time>
                  </li>
                ))}
              </ul>
              {data?.severityCounts && count > 0 && (
                <div className="flex flex-wrap gap-2 border-t border-border px-4 py-3">
                  {(['critical', 'warning', 'info'] as const).map(level => {
                    const total = data.severityCounts?.[level]
                    return total ? <button type="button" key={level} onClick={() => review(level)}
                      className="min-h-10 rounded-lg border border-border px-2 text-sm hover:bg-surface-hover">{total} {level}</button> : null
                  })}
                </div>
              )}
            </>
          )}
          <button type="button" onClick={() => review()} className="min-h-12 w-full border-t border-border px-4 text-sm font-semibold hover:bg-surface-hover">Review drift alerts</button>
        </div>
      )}
    </div>
  )
}
