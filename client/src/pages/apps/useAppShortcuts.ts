import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { getCustomerId, getUser } from '../../services/authService'

// Store only manifest route identifiers. Labels and links are resolved from the
// current list of accessible apps, never from a previous session's permissions.
const changed = 'veltrix:app-shortcuts'
function subscribe(listener: () => void) {
  window.addEventListener(changed, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(changed, listener)
    window.removeEventListener('storage', listener)
  }
}

function scope() {
  try {
    const user = getUser()
    const tenant = user?.customerId || getCustomerId()
    return user?.id != null && tenant
      ? 'veltrix.shortcuts.v1.' + JSON.stringify([tenant, String(user.id)]) : ''
  } catch { return '' }
}

export function shortcutId(appId: string, path: string) {
  return JSON.stringify([appId, path])
}

function decode(value: string | null): string[] {
  try {
    const items: unknown = JSON.parse(value || '[]')
    return Array.isArray(items) ? [...new Set(items.filter(item => typeof item === 'string'))] : []
  } catch { return [] }
}

function useStoredList(prefix: string, kind: 'pins' | 'recent') {
  const key = prefix + '.' + kind
  const storage = kind === 'pins' ? 'localStorage' : 'sessionStorage'
  const read = useCallback(() => {
    try { return prefix ? window[storage].getItem(key) : null } catch { return null }
  }, [key, storage, prefix])
  const raw = useSyncExternalStore(subscribe, read, () => null)
  const items = useMemo(() => decode(raw), [raw])
  const update = useCallback((change: (values: string[]) => string[]) => {
    if (!prefix) return false
    try {
      const before = read()
      const next = change(decode(before))
      if (JSON.stringify(next) === before) return true
      if (next.length) window[storage].setItem(key, JSON.stringify(next))
      else window[storage].removeItem(key)
      window.dispatchEvent(new Event(changed))
      return true
    } catch { return false }
  }, [key, storage, prefix, read])
  return [items, update] as const
}

export function useAppShortcuts() {
  const prefix = scope()
  const [pins, updatePins] = useStoredList(prefix, 'pins')
  const [recent, updateRecent] = useStoredList(prefix, 'recent')
  const visit = useCallback((id: string) =>
    updateRecent(list => [id, ...list.filter(item => item !== id)].slice(0, 12)), [updateRecent])
  const toggle = (id: string, reportError?: (failed: boolean) => void) => {
    // Two tabs may pin different pages at once. Read the latest list inside
    // the lock, and apply the intent shown on the button that was clicked.
    const remove = pins.includes(id)
    const save = () => {
      const saved = updatePins(list => {
        const remaining = list.filter(item => item !== id)
        return remove ? remaining : [id, ...remaining]
      })
      reportError?.(!saved)
    }
    if (navigator.locks?.request) {
      void navigator.locks.request(prefix + '.pins', save).catch(() => reportError?.(true))
    } else save()
  }
  return { available: !!prefix, pins, recent, visit, toggle, clear: () => updateRecent(() => []) }
}
