import { useLayoutEffect, useRef, type ReactNode } from 'react'
import './configurationPanels.css'

// Measure the natural content, never the animated frame. Async panels can
// finish loading after a tab switch and still settle into the same bounds.
export function ConfigurationPanels({ children }: { children: ReactNode }) {
  const content = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = content.current
    const frame = node?.parentElement
    if (!node || !frame || typeof ResizeObserver === 'undefined') return
    const measure = () => frame.style.setProperty('--panel-height', Math.ceil(node.getBoundingClientRect().height) + 'px')
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    const tabs = node.firstElementChild
    const change = new MutationObserver(() => { frame.scrollTop = 0 })
    if (tabs) change.observe(tabs, { childList: true })
    return () => { observer.disconnect(); change.disconnect() }
  }, [])
  return <div className="configuration-panels">
    <div ref={content}>{children}</div>
  </div>
}
