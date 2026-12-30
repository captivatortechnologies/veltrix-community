import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { ConfigurationCanvasListItem } from '@/components/shared/ConfigurationCanvas'
import { reviewMentions } from '@/components/shared/ConfigurationCanvas/api/configurationCanvasApi'

// Wait for the linked comment, including nested replies, before marking it read.
export function useReviewLink(rows: ConfigurationCanvasListItem[], open: (row: ConfigurationCanvasListItem) => void, refresh: () => Promise<void>) {
  const [params, setParams] = useSearchParams()
  const target = params.get('review')
  const comment = params.get('comment')
  // A link clicked on an already mounted pipeline can point to a new row or
  // a newer approval version. A newly mounted pipeline loads its own list.
  const [loadedComment, setLoadedComment] = useState(comment)
  useEffect(() => {
    if (!target || !comment) { setLoadedComment(null); return }
    if (loadedComment === comment) return
    let cancelled = false
    void refresh().then(() => { if (!cancelled) setLoadedComment(comment) })
    return () => { cancelled = true }
  }, [target, comment, loadedComment, refresh])

  useEffect(() => {
    if (!target || !comment || loadedComment !== comment) return
    const row = rows.find(item => item.id === target)
    if (!row) return
    open(row)
    const observer = new MutationObserver(focusComment)
    const timeout = window.setTimeout(() => observer.disconnect(), 15000)
    function focusComment() {
      const element = document.getElementById('review-comment-' + comment)
      if (!element || element.dataset.canvas !== target || !comment) return
      observer.disconnect()
      element.focus({ preventScroll: true })
      element.scrollIntoView?.({ block: 'center' })
      const next = new URLSearchParams(params)
      next.delete('review')
      next.delete('comment')
      setParams(next, { replace: true })
      void reviewMentions.read(comment).then(() => window.dispatchEvent(new Event('veltrix:mentions'))).catch(() => {})
    }
    observer.observe(document.body, { childList: true, subtree: true })
    focusComment()
    return () => { observer.disconnect(); window.clearTimeout(timeout) }
  }, [rows, target, comment, loadedComment, open, params, setParams])
}
