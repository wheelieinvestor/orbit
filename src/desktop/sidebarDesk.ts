import type { Quote } from '../../shared/model.ts'
import { intervals, isSymbol } from '../../shared/symbols.ts'
import { markBook, preview, type PaperBook } from '../broker/engine.ts'
import type { StageQuote } from '../components/Paper.tsx'
import type { Link, Pane } from '../lib/store.ts'

// No order writer or private account identifier travels through the sidebar.
export interface SidebarDesk {
  book: PaperBook
  asOf: number
  available: boolean
  account: boolean
  stage: (intent: StageQuote) => void
  monitor: () => void
  orderWindow: () => void
  chart: (s: string, pane: Pick<Pane, 'interval' | 'session'>) => void
  trade: (symbol: string) => void
  actions: (symbol: string) => void
}

export function quickPane(input: unknown, group: Link): Pane {
  const pane = input as Partial<Pane> | null
  return {
    interval: pane?.interval && intervals.includes(pane.interval) ? pane.interval : '1d',
    session: pane?.session === 'extended' ? 'extended' : 'regular',
    pinned: isSymbol(pane?.pinned) ? pane.pinned : null,
    group,
  }
}

export const paperFields = [
  'Net liquidation',
  'Cash',
  'Available cash',
  'Reserved cash',
  'Stock value',
  'Open P/L',
  'Realized P/L',
  'Positions',
  'Working',
  'Queued',
] as const

export function readFields<T extends string>(
  raw: unknown,
  available: readonly T[],
  defaults: readonly T[],
): T[] {
  const values = Array.isArray(raw)
    ? [...new Set(raw.filter((item): item is T => available.includes(item)))]
    : []
  return values.length ? values : [...defaults]
}

export function paperInfo(book: PaperBook, quotes: ReadonlyMap<string, Quote>) {
  const totals = markBook(book, quotes)
  return {
    'Net liquidation': totals.equity,
    Cash: book.cash,
    'Available cash': (Math.round(book.cash * 10000) - Math.round(book.reserved * 10000)) / 10000,
    'Reserved cash': book.reserved,
    'Stock value': totals.marketValue,
    'Open P/L': totals.unrealized,
    'Realized P/L': book.realized,
    Positions: book.positions.filter((p) => p.quantity > 0).length,
    Working: book.orders.filter((o) => o.status === 'working').length,
    Queued: book.orders.filter((o) => o.status === 'queued').length,
  } satisfies Record<(typeof paperFields)[number], number | null>
}

export function dashboardOrder(
  book: PaperBook,
  q: Quote | undefined,
  symbol: string,
  side: 'buy' | 'sell',
  size: string,
  asOf: number,
  available: boolean,
) {
  const quantity = /^[1-9]\d{0,7}$/.test(size) ? Number(size) : 0
  const price = side === 'buy' ? q?.ask : q?.bid
  const result = preview(
    book,
    { symbol, side, type: 'limit', limitPrice: price, quantity },
    q,
    asOf,
    book.source,
  )
  const error = !available ? 'Waiting for current quotes.' : result.error
  return {
    error,
    intent: available && result.ok && price ? { symbol, side, quantity, price } : null,
  }
}
