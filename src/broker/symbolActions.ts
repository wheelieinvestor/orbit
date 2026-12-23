import type { Quote } from '../../shared/model.ts'
import {
  applyPaperEvent,
  expired,
  isPending,
  preview,
  type PaperBook,
  type PaperDraft,
  type PaperEvent,
  type PaperOrder,
} from './engine.ts'

export type SymbolAction = 'flatten' | 'all' | 'buy' | 'sell'

// Rows in a set are stored in dependency order. Include everything the
// cancellation would take with it, even outside a symbol or side filter.
export function cancellationImpact(all: PaperOrder[], selected: PaperOrder[]) {
  const affected = new Set(selected.map((o) => o.id))
  const result = [...selected]
  for (const row of all) {
    if (
      row.status !== 'queued' ||
      !row.batch?.after ||
      !affected.has(row.batch.after) ||
      affected.has(row.id)
    )
      continue
    affected.add(row.id)
    result.push(row)
  }
  return result
}

export function reviewSymbol(book: PaperBook, symbol: string, action: SymbolAction, quote?: Quote) {
  const position = book.positions.find((p) => p.symbol === symbol)
  const orders = cancellationImpact(
    book.orders,
    book.orders.filter(
      (o) =>
        o.symbol === symbol &&
        isPending(o) &&
        (action === 'all' || action === 'flatten' || action === o.side),
    ),
  )
  return {
    source: book.source,
    symbol,
    action,
    orders,
    position,
    bid: quote?.symbol === symbol ? quote.bid : null,
    // A same-size position could have been sold and bought again during review.
    fills:
      action === 'flatten'
        ? book.orders.filter((o) => o.symbol === symbol && o.status === 'filled')
        : [],
  }
}

export type SymbolReview = ReturnType<typeof reviewSymbol>

export function cancellations(orders: PaperOrder[], time: number): PaperEvent[] {
  const reviewed = new Set(orders.map((o) => o.id))
  return orders
    .filter((o) => !o.batch?.after || !reviewed.has(o.batch.after))
    .map((o) => ({
      op: 'cancel',
      id: o.id,
      time: Number.isSafeInteger(time) ? Math.max(time, o.updatedAt) : o.updatedAt,
    }))
}

function sameOrders(a: PaperOrder[], b: PaperOrder[]) {
  return a.length === b.length && a.every((order, i) => order === b[i])
}

// Recheck the complete reviewed scope, including any new orders that a plain
// "cancel the selected IDs" transaction would otherwise miss. Changes to a
// different ticker must not invalidate the review.
export function symbolActionPlan(
  book: PaperBook,
  review: SymbolReview,
  quote: Quote | undefined,
  time: number,
  available: boolean,
) {
  const { symbol, action, orders } = review
  const current = reviewSymbol(book, symbol, action, quote)
  if (
    review.source !== book.source ||
    !sameOrders(orders, current.orders) ||
    !sameOrders(review.fills, current.fills) ||
    (action === 'flatten' && current.position?.quantity !== review.position?.quantity)
  )
    throw new Error('The paper position or working orders changed. Review the updated action.')

  const events = cancellations(orders, time)
  if (action !== 'flatten') {
    if (!events.length) throw new Error('No matching working orders.')
    return { events }
  }

  if (!current.position) throw new Error('No open paper position for this symbol.')
  if (!available) throw new Error('Quotes unavailable. Flatten is paused.')
  if (orders.some((order) => order.updatedAt > time || expired(order, time)))
    throw new Error('A working order is out of date. Wait for Monitor to refresh.')
  const basis = events.reduce(applyPaperEvent, book)
  const draft: PaperDraft = { symbol, side: 'sell', type: 'market', quantity: current.position.quantity }
  const check = preview(basis, draft, quote, time, book.source)
  if (!check.ok || !check.willFill || check.total == null)
    throw new Error(check.error ?? 'Could not close the entire position.')
  if (check.price !== review.bid) throw new Error('The bid changed. Review the updated action.')
  return { events, basis, draft, proceeds: check.total }
}
