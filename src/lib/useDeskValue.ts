import { useState, useSyncExternalStore, type SetStateAction } from 'react'
import { read, write } from './store.ts'
import { deviceStorage } from './deviceStorage.ts'

type Snapshot<T> = { value: T; failed: boolean }
type Channel = { current: Snapshot<unknown>; listeners: Set<() => void> }
const mounted = new Map<string, Channel>()

// One source of truth for a ledger shown in multiple React portals. The opener
// owns storage, including the connected desk's existing memory-only adapter.
// A second reader must never write its initial, possibly older snapshot.
function channel<T>(key: string, convert: (raw: unknown) => T, tab: boolean) {
  const id = (tab ? 'page.' : 'browser.') + key
  const initial = { value: read(key, convert, tab), failed: false }
  const snapshot = () => (mounted.get(id)?.current as Snapshot<T> | undefined) ?? initial
  function subscribe(listener: () => void) {
    const entry = mounted.get(id) ?? { current: initial, listeners: new Set<() => void>() }
    mounted.set(id, entry)
    entry.listeners.add(listener)
    return () => {
      entry.listeners.delete(listener)
      if (!entry.listeners.size) mounted.delete(id)
    }
  }
  function set(update: SetStateAction<T>) {
    const entry = mounted.get(id)
    if (!entry) return
    const value =
      typeof update === 'function' ? (update as (previous: T) => T)(snapshot().value) : update
    entry.current = { value, failed: !write(key, value, tab) }
    for (const refresh of entry.listeners) refresh()
  }
  // Session-only ledgers have one storage owner, even when rendered into
  // several windows. A reviewed transition must fail before publication if
  // the ledger changed, was repaired on read, or the browser denied storage.
  function commitReviewed(expected: T, value: T, resetDamaged = false) {
    const entry = mounted.get(id)
    if (!tab || !entry || entry.current.failed || entry.current.value !== expected) return false
    try {
      const raw = deviceStorage(true).getItem('current.v1.' + key)
      const before = JSON.stringify(expected)
      const initial = JSON.stringify(convert(null))
      // Allow the first reviewed fill when this tab has never had a ledger.
      // A removed or repaired nonempty record must never be silently overwritten.
      if (raw !== before && !(raw === null && before === initial)) {
        if (!resetDamaged || JSON.stringify(value) !== initial) return false
        let restored: unknown = null
        if (raw !== null) {
          try {
            restored = JSON.parse(raw)
          } catch {
            /* Only an explicit empty reset may replace invalid JSON. */
          }
        }
        if (JSON.stringify(convert(restored)) !== before) return false
      }
    } catch {
      return false
    }
    if (!write(key, value, true)) return false
    entry.current = { value, failed: false }
    for (const refresh of entry.listeners) refresh()
    return true
  }
  return { key, tab, snapshot, subscribe, set, commitReviewed }
}

export function useDeskValue<T>(key: string, convert: (raw: unknown) => T, tab = false) {
  const [handle, replace] = useState(() => channel(key, convert, tab))
  if (handle.key !== key || handle.tab !== tab) replace(channel(key, convert, tab))
  const current = useSyncExternalStore(handle.subscribe, handle.snapshot, handle.snapshot)
  return [current.value, handle.set, current.failed, handle.commitReviewed] as const
}
