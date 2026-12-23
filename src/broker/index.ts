import { useEffect, useMemo, useSyncExternalStore } from 'react'
import type { Quote, Source } from '../../shared/model.ts'
import { PaperStore } from './store.ts'
import type { SymbolReview } from './symbolActions.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { paperSymbols, type OrderSetReview, type PaperDraft, type PaperOrder } from './engine.ts'

export { START_CASH, markBook, preview } from './engine.ts'
export type { PaperBook, PaperDraft, PaperOrder, PaperPosition, PaperPreview } from './engine.ts'

const stores = new Map<Source, PaperStore>()

function useAccount(source: Source) {
  let found = stores.get(source)
  if (!found) {
    found = new PaperStore(source)
    stores.set(source, found)
  }
  const store = found
  const state = useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot)
  return { store, state }
}

// Subscribe before loading the watchlist to keep held and working symbols marked
// even after the trader selects or removes a different symbol.
export function usePaperSymbols(source: Source) {
  const {
    state: { book },
  } = useAccount(source)
  return useMemo(() => paperSymbols(book), [book])
}

function startWriter(store: PaperStore) {
  let release: (() => void) | undefined
  let waiting: AbortController | undefined
  const storage = (event: StorageEvent) => {
    if (event.key === store.key || event.key === null) store.reload()
  }

  const stop = () => {
    waiting?.abort()
    waiting = undefined
    release?.()
    release = undefined
    store.setWriter(false, null)
  }
  const start = () => {
    if (waiting || document.hidden) return
    // A connected desk keeps its journal in this page's memory. No other
    // window can write it, so a cross-tab lease would only block other desks.
    if (ephemeral) {
      store.setWriter(true)
      return
    }
    if (!navigator.locks) {
      store.setWriter(false, 'This browser cannot safely coordinate paper accounts between tabs.')
      return
    }
    const controller = new AbortController()
    waiting = controller
    // The uncontested lease normally resolves immediately. Avoid flashing a misleading
    // "another tab" message while the browser decides who owns it.
    store.setWriter(false, null)
    const delayedNotice = window.setTimeout(() => {
      if (!controller.signal.aborted && !release) store.setWriter(false)
    }, 150)
    controller.signal.addEventListener('abort', () => window.clearTimeout(delayedNotice), { once: true })
    void navigator.locks
      .request(store.key, { signal: controller.signal }, async () => {
        window.clearTimeout(delayedNotice)
        if (controller.signal.aborted) return
        await new Promise<void>((resolve) => {
          release = resolve
          store.setWriter(true)
        })
      })
      .catch(() => {
        window.clearTimeout(delayedNotice)
        if (!controller.signal.aborted)
          store.setWriter(false, 'Could not lock this paper account. Reload this tab.')
      })
  }
  const visibility = () => {
    if (document.hidden) stop()
    else start()
  }
  if (!ephemeral) window.addEventListener('storage', storage)
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('pagehide', stop)
  window.addEventListener('pageshow', start)
  start()
  return () => {
    window.removeEventListener('storage', storage)
    document.removeEventListener('visibilitychange', visibility)
    window.removeEventListener('pagehide', stop)
    window.removeEventListener('pageshow', start)
    stop()
  }
}

export function usePaper(
  source: Source,
  quotes: ReadonlyMap<string, Quote>,
  asOf: number,
  available: boolean,
) {
  const { store, state } = useAccount(source)
  useEffect(() => startWriter(store), [store])
  // The demo clock is frozen. Evaluate a newly confirmed rule once against the
  // existing page feed even when no quote subscription or clock has changed.
  const newest = state.book.orders[0]
  const ruleId = newest?.rules ? newest.id : undefined
  useEffect(() => {
    if (state.writable && !document.hidden) store.match(quotes, asOf, available)
  }, [store, quotes, asOf, available, state.writable, ruleId])
  return {
    book: state.book,
    isCurrent: store.isCurrent,
    submit: (draft: PaperDraft) => store.submit(draft, quotes, asOf, available),
    submitSet: (review: OrderSetReview) => store.submitSet(review, quotes, asOf, available),
    replace: (order: PaperOrder, draft: PaperDraft) =>
      store.submit(draft, quotes, asOf, available, order),
    cancelGroup: (reviewed: PaperOrder[]) => store.cancelGroup(reviewed, asOf),
    actOnSymbol: (review: SymbolReview) => store.actOnSymbol(review, quotes, asOf, available),
    asOf,
    available,
    cancel: (id: string) => store.cancel(id, asOf),
    reset: store.reset,
    error: state.error,
    writable: state.writable,
  }
}

export type PaperControls = ReturnType<typeof usePaper>
