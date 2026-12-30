import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'

/**
 * Protects unsaved work while `isDirty` is true:
 *  - refresh / tab close / leaving the site triggers the browser's own prompt;
 *  - a click on an in-app link is held until `confirmDiscard` resolves true.
 *
 * The app renders under `<BrowserRouter>`, which has no navigation blocker, so
 * the browser Back/Forward buttons and programmatic `navigate()` calls made by
 * other components are NOT intercepted. Callers guard their own exits (e.g. a
 * Cancel button) with the same `confirmDiscard`.
 */
export function useUnsavedChangesGuard(isDirty: boolean, confirmDiscard: () => Promise<boolean>): void {
  const navigate = useNavigate()
  const confirmRef = useRef(confirmDiscard)
  useEffect(() => {
    confirmRef.current = confirmDiscard
  }, [confirmDiscard])

  useEffect(() => {
    if (!isDirty) return

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return

      const destination = new URL(anchor.href, window.location.href)
      if (destination.origin !== window.location.origin) return
      const samePage =
        destination.pathname === window.location.pathname && destination.search === window.location.search
      if (samePage) return

      event.preventDefault()
      event.stopPropagation()
      void confirmRef.current().then((discard) => {
        if (discard) navigate(`${destination.pathname}${destination.search}${destination.hash}`)
      })
    }

    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [isDirty, navigate])
}
