import { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import type { PaperBook } from '../broker/engine.ts'
import type { JournalEntry } from '../journal/state.ts'
import type { StudyNotice } from '../strategy/alertRules.ts'
import { useStored } from '../lib/store.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { parseLedger } from '../options/paper.ts'
import { messagesFor, readArchive, receive, type DeskEvent } from './events.ts'

export function useDeskInbox(
  book: PaperBook,
  alerts: JournalEntry[],
  studies: StudyNotice[],
  notice: string,
  offline: boolean,
) {
  const source = book.source
  const [lots] = useDeskValue('option-ledger.' + source, parseLedger, true)
  const [items, set, failed] = useStored('messages.' + source, readArchive, true)
  const previous = useRef<Set<string> | null>(null)
  const events = useMemo(
    () => messagesFor(book.orders, lots, alerts, studies),
    [book.orders, lots, alerts, studies],
  )
  useEffect(() => {
    const prior = previous.current
    previous.current = new Set(events.map((e) => e.id))
    // Existing working orders are a snapshot, not a burst of new executions.
    if (!prior) return
    const incoming = events.filter((e) => !prior.has(e.id))
    if (!incoming.length) return
    const now = Date.now()
    set((rows) => receive(rows, incoming, now))
  }, [events, set])
  useEffect(() => {
    const prune = () => {
      const now = Date.now()
      set((rows) => {
        const recent = readArchive(rows, now)
        return recent.length === rows.length ? rows : recent
      })
    }
    const timer = window.setInterval(prune, 60000)
    document.addEventListener('visibilitychange', prune)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', prune)
    }
  }, [set])
  const previousOffline = useRef<boolean | null>(null)
  useEffect(() => {
    if (previousOffline.current === offline) return
    const start = previousOffline.current === null
    previousOffline.current = offline
    const text = offline
      ? 'Quote feed unavailable. Check the connection before relying on prices.'
      : start
        ? 'Demo desk opened. Quotes and orders are simulated.'
        : 'The quote feed is responding again.'
    const now = Date.now()
    const entry: DeskEvent = {
      id: 'system/' + (start ? 'start' : crypto.randomUUID()),
      category: 'System',
      text,
    }
    set((old) => receive(old, [entry], now))
  }, [offline, source, set])
  useEffect(() => {
    // Archive only workstation-generated notices. Never save raw transport errors.
    if (
      !/^(Account access |Study alerts? paused|Display settings applied|Allow pop-ups|Three linked windows|Local storage unavailable)/.test(
        notice,
      )
    )
      return
    const now = Date.now()
    const entry: DeskEvent = { id: 'notice/' + crypto.randomUUID(), text: notice, category: 'System' }
    set((old) => receive(old, [entry], now))
  }, [notice, set])
  return {
    source,
    items,
    failed,
    unread: items.filter((m) => !m.read).length,
    mark: (ids: Set<string>) => set((old) => old.map((m) => (ids.has(m.id) ? { ...m, read: true } : m))),
    remove: (ids: Set<string>) => set((old) => old.filter((m) => !ids.has(m.id))),
  }
}
export type DeskInbox = ReturnType<typeof useDeskInbox>
export type MessagePanel = DeskInbox & { expand: () => void; inspect: (item: DeskEvent) => void }
export const InboxContext = createContext<MessagePanel | null>(null)
export function useMessages() {
  const state = useContext(InboxContext)
  if (!state) throw Error('Message Center requires an open desk.')
  return state
}
