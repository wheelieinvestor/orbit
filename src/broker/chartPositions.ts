import type { Quote } from '../../shared/model.ts'
import { expirationTime } from '../options/payoff.ts'
import type { OptionLot } from '../options/paper.ts'
import { markBook, STALE_SECONDS, type PaperBook } from './engine.ts'

export type PanePositions = 'off' | 'shares' | 'options' | 'all'

// Use the paper engine's remaining cost after a partial sale. A bar from a
// historical chart, an unrelated quote or an old last price is never a mark.
export function chartHoldings(
  mode: PanePositions,
  symbol: string,
  book: PaperBook,
  lots: readonly OptionLot[],
  clock: number,
  quote: Quote | null,
) {
  const shares = mode === 'shares' || mode === 'all'
  const options = mode === 'options' || mode === 'all'
  const lastTime = quote?.lastTime
  const canMark =
    quote?.symbol === symbol &&
    !quote.closeDate &&
    lastTime != null &&
    Number.isSafeInteger(lastTime) &&
    lastTime > 0 &&
    Number.isSafeInteger(clock) &&
    lastTime <= clock &&
    clock - lastTime <= (book.source === 'demo' ? 0 : STALE_SECONDS)
  const position =
    shares && book.positions.some((p) => p.symbol === symbol && p.quantity > 0)
      ? markBook(book, canMark ? new Map([[symbol, quote]]) : new Map()).positions.find(
          (p) => p.symbol === symbol && p.quantity > 0,
        )
      : undefined
  // Keep spreads separate, even when two lots share a contract. Closing,
  // rolling or expiring a lot must never net out a different paper holding.
  const open =
    options && Number.isSafeInteger(clock)
      ? lots.filter(
          (lot) =>
            lot.underlying === symbol &&
            !lot.exit &&
            lot.opened <= clock &&
            expirationTime(lot.expiry) > clock,
        )
      : []
  return {
    position,
    markedAt: position?.last != null && canMark ? lastTime : null,
    open,
    count: open.reduce((n, lot) => n + lot.legs.length, 0),
  }
}
