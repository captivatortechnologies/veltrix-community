import { useEffect, useRef, useState } from 'react'
import { AtSign } from 'lucide-react'
import { Link } from 'react-router-dom'
import { reviewMentions, type MentionNotice } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'

export function ReviewInbox() {
  const [rows, setRows] = useState<MentionNotice[]>([])
  const [open, setOpen] = useState(false)
  const [failed, setFailed] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let current = 0
    async function refresh() {
      const request = ++current
      try {
        const data = await reviewMentions.unread()
        if (request === current) { setRows(data); setFailed(false) }
      } catch { if (request === current) setFailed(true) }
    }
    void refresh()
    const refreshVisible = () => { if (!document.hidden) void refresh() }
    const interval = window.setInterval(refreshVisible, 30000)
    document.addEventListener('visibilitychange', refreshVisible)
    window.addEventListener('focus', refreshVisible)
    window.addEventListener('veltrix:mentions', refresh)
    return () => {
      current++
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshVisible)
      window.removeEventListener('focus', refreshVisible)
      window.removeEventListener('veltrix:mentions', refresh)
    }
  }, [])
  useEffect(() => {
    if (!open) return
    function outside(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  if (!rows.length && !open) return null
  return <div className="relative" ref={container} onKeyDown={event => {
    if (event.key === 'Escape') { setOpen(false); trigger.current?.focus() }
  }}>
    <button type="button" ref={trigger} aria-expanded={open} onClick={() => setOpen(!open)}
      aria-label={'Review mentions, ' + rows.length + ' unread'} className="relative rounded-lg p-2 text-content-primary hover:bg-surface-hover">
      <AtSign size={18} />
      <span className="absolute -right-1 -top-1 rounded-full bg-primary px-1 text-xs font-bold text-primary-foreground">{rows.length}</span>
    </button>
    {open && <section aria-label="Review mentions" className="fixed right-3 top-16 z-50 max-h-[65dvh] w-[min(22rem,92vw)] overflow-auto rounded-xl border border-border bg-surface-overlay p-3 text-sm text-content-primary shadow-xl sm:absolute sm:right-0 sm:top-full">
      <h2 className="p-2 font-semibold">Review mentions</h2>
      {failed && <p role="alert">Could not refresh mentions.</p>}
      {!rows.length && <p className="p-2 text-content-secondary">No unread mentions.</p>}
      {rows.map(row => <Link key={row.commentId} className="block break-words rounded-lg p-3 hover:bg-surface-hover"
        onClick={() => setOpen(false)}
        to={'/apps/' + encodeURIComponent(row.appId) + '/pipeline?' + new URLSearchParams({ review: row.canvasId, comment: row.commentId })}>
        <span className="block font-medium">{row.configName}</span>
        <span className="text-xs text-content-secondary">{row.author} mentioned you · {new Date(row.createdAt).toLocaleString()}</span>
      </Link>)}
    </section>}
  </div>
}
