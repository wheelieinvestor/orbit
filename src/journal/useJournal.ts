import { deviceStorage } from '../lib/deviceStorage.ts'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { Quote, Source } from '../../shared/model.ts'
import { now } from '../lib/format.ts'
import type { PaperFill } from './paperFill.ts'
import {
  alertValue,
  fields,
  type AlertField,
  type JournalEntry,
  blank,
  checkQuote,
  enable,
  getSymbols,
  markObserved,
  newAlert,
  noteUnchanged,
  type Note,
  observe,
  parseJournal,
  recordDrawing,
  removeAlert,
  removeEntry,
  removeNote,
  saveNote,
  type Direction,
  type JournalState,
} from './state.ts'

type Update = (state: JournalState) => { state: JournalState; error?: string }
const NOTE_CHANGED = 'This note changed in another window. Reopen the latest version and try again.'
const MAX_STORED = 2_000_000

function createStore(source: Source) {
  const key = 'current.v1.journal.' + source
  const listeners = new Set<() => void>()
  let current = { data: blank(), unsaved: false }
  let raw: string | null = null
  function readStorage() {
    if (current.unsaved) return false
    try {
      const next = deviceStorage().getItem(key)
      if (next === raw) return false
      raw = next
      if (next !== null && next.length > MAX_STORED) throw new Error('Oversized journal')
      const parsed = next === null ? null : JSON.parse(next)
      if (next !== null && (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)))
        throw new Error('Invalid journal')
      current = { data: parseJournal(parsed, source), unsaved: false }
    } catch {
      current = { data: current.data, unsaved: true }
    }
    return true
  }
  function refresh() {
    if (readStorage()) listeners.forEach((fn) => fn())
  }
  function sync(event: StorageEvent) {
    if (event.key === key || event.key === null) refresh()
  }
  function update(apply: Update) {
    const changed = readStorage()
    const result = apply(current.data)
    if (result.state === current.data) {
      if (changed) listeners.forEach((fn) => fn())
      return result.error ?? ''
    }
    const encoded = JSON.stringify(result.state)
    // If reading failed or a write was denied, this page now owns an
    // independent draft. A later alert or note must not replace the saved copy.
    let unsaved = current.unsaved || encoded.length > MAX_STORED
    if (!unsaved) {
      try {
        const storage = deviceStorage()
        if (storage.getItem(key) !== raw) unsaved = true
        else {
          storage.setItem(key, encoded)
          raw = encoded
        }
      } catch {
        unsaved = true
      }
    }
    current = { data: result.state, unsaved }
    listeners.forEach((fn) => fn())
    return result.error ?? ''
  }
  readStorage()
  return {
    subscribe(fn: () => void) {
      listeners.add(fn)
      if (listeners.size === 1) {
        window.addEventListener('storage', sync)
        refresh()
      }
      return () => {
        listeners.delete(fn)
        if (listeners.size === 0) window.removeEventListener('storage', sync)
      }
    },
    get: () => current,
    evaluate: (quotes: ReadonlyMap<string, Quote>, asOf: number, available: boolean) => {
      // Avoid synchronous storage reads as unchanged market snapshots arrive.
      const prior = current.data
      const next = observe(prior, quotes, asOf, available)
      let created: JournalEntry[] = []
      if (next.state !== prior)
        update((s) => {
          const result = s === prior ? next : observe(s, quotes, asOf, available)
          if (result.state.entries !== s.entries)
            created = result.state.entries.filter((e) => !s.entries.includes(e))
          return result
        })
      return created
    },
    recordDrawing: (event: JournalEntry) => update((s) => recordDrawing(s, event)),
    actions: {
      markRead: () => update(markObserved),
      addAlert: (
        symbol: string,
        direction: Direction,
        threshold: number,
        field?: AlertField,
        repeat?: boolean,
      ) => update((s) => newAlert(s, crypto.randomUUID(), symbol, direction, threshold, field, repeat)),
      setEnabled: (id: string, enabled: boolean) => update((s) => enable(s, id, enabled)),
      deleteAlert: (id: string) => update((s) => removeAlert(s, id)),
      deleteEntry: (id: string) => update((s) => removeEntry(s, id)),
      submitNote: (symbol: string, text: string, editing?: Note, fill?: PaperFill) =>
        update((s) => {
          if (editing && !noteUnchanged(s, editing)) return { state: s, error: NOTE_CHANGED }
          if (fill && source !== fill.source) return { state: s, error: 'Reopen this paper fill.' }
          return saveNote(s, editing?.id ?? crypto.randomUUID(), symbol, text, now(), !!editing, fill)
        }),
      deleteNote: (note: Note) =>
        update((s) =>
          noteUnchanged(s, note) ? removeNote(s, note.id) : { state: s, error: NOTE_CHANGED },
        ),
    },
  }
}

const stores = new Map<Source, ReturnType<typeof createStore>>()
function storeFor(source: Source) {
  let store = stores.get(source)
  if (!store) {
    store = createStore(source)
    stores.set(source, store)
  }
  return store
}
export function recordDrawingTrigger(source: Source, event: JournalEntry) {
  storeFor(source).recordDrawing(event)
}
function useStore(source: Source) {
  const store = storeFor(source)
  const snapshot = useSyncExternalStore(store.subscribe, store.get, store.get)
  return { store, ...snapshot }
}

// The statement needs the journal's existing local store, without starting a
// second alert observer or requesting any symbols.
export function useFillNotes(source: Source) {
  const { store, data, unsaved } = useStore(source)
  return { notes: data.notes, ...store.actions, unsaved }
}

function watchVisibility(fn: () => void) {
  document.addEventListener('visibilitychange', fn)
  return () => document.removeEventListener('visibilitychange', fn)
}

export function useAlertSymbols(source: Source) {
  const { data } = useStore(source)
  return useMemo(() => getSymbols(data.alerts), [data.alerts])
}

export function useJournal(
  source: Source,
  quotes: ReadonlyMap<string, Quote>,
  asOf: number,
  available: boolean,
  notify?: (message: string) => void,
) {
  const { store, data, unsaved } = useStore(source)
  const visible = useSyncExternalStore(
    watchVisibility,
    () => document.visibilityState === 'visible',
    () => false,
  )
  const ready = available && visible
  // A new trade can arrive between ticks of the shell's slower market-status clock.
  const observedAt = source === 'demo' ? asOf : now()
  useEffect(() => {
    if (!ready || !data.alerts.some((a) => a.enabled)) return
    const events = store.evaluate(quotes, observedAt, ready)
    const first = events[0]
    if (first)
      notify?.(
        (source === 'demo' ? 'Demo alert · ' : 'Alert · ') +
          first.symbol +
          ' ' +
          fields[first.field ?? 'last'] +
          ' ' +
          alertValue(first.price, first.field) +
          (events.length > 1 ? ' · +' + (events.length - 1) + ' more' : ''),
      )
  }, [data.alerts, ready, quotes, store, observedAt, notify, source])
  return {
    ...store.actions,
    ...data,
    source,
    asOf: observedAt,
    ready,
    unsaved,
    unread: data.entries.filter((e) => !e.read).length,
    quoteFor: (symbol: string, field?: AlertField) =>
      ready ? checkQuote(quotes.get(symbol), symbol, observedAt, field) : null,
  }
}

export type JournalControls = ReturnType<typeof useJournal>
