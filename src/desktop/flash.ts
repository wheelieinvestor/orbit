import type { Quote } from '../../shared/model.ts'
import type { Print } from '../../shared/stream.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { percent, signed, unitPrice, valid } from '../lib/format.ts'

export const categories = [
  'Day move',
  'At high/low',
  'Size imbalance',
  'Large print',
  'Analysts',
] as const
export type Category = (typeof categories)[number]
export const defaults = { move: 1, ratio: 3, shares: 1000, kinds: [...categories] }
export type Filters = typeof defaults
export const sizes = [100, 500, 1000, 5000, 10000, 50000]
export const moves = [0.5, 1, 2, 3, 5, 10]
export const ratios = [2, 3, 5, 10]
export function readFilters(input: unknown): Filters {
  const f = input as Partial<Filters> | null
  return {
    move: f?.move && moves.includes(f.move) ? f.move : defaults.move,
    shares: f?.shares && sizes.includes(f.shares) ? f.shares : defaults.shares,
    ratio: f?.ratio && ratios.includes(f.ratio) ? f.ratio : defaults.ratio,
    kinds: Array.isArray(f?.kinds) ? categories.filter((k) => f.kinds!.includes(k)) : [...categories],
  }
}
export type Flash = {
  symbol: string
  kind: Exclude<Category, 'Analysts'>
  at: number
  id: string
  detail: string
  direction: number
}
const positive = (x?: number | null): x is number => valid(x) && x > 0
const fresh = (t: number | null, now: number, seconds = 90): t is number =>
  positive(t) && t <= now + 2 && t >= now - seconds

// Snapshot observations are independent of print activity. A volume delta is
// never promoted to a single print. Book sizes have to be simultaneous.
export function quoteFlash(symbol: string, q: Quote | undefined, now: number, f: Filters): Flash[] {
  if (!q || q.symbol !== symbol || !isSymbol(symbol) || q.closeDate) return []
  const rows: Flash[] = []
  const { last, lastTime, high, low, bid, ask, bidTime, askTime, bidSize, askSize } = q
  if (positive(last) && fresh(lastTime, now)) {
    const move = percent(q)
    if (
      f.kinds.includes('Day move') &&
      positive(q.previousClose) &&
      valid(move) &&
      Math.abs(move) >= f.move - 1e-9
    ) {
      rows.push({
        symbol,
        kind: 'Day move',
        at: lastTime,
        direction: Math.sign(move),
        id: symbol + '-move-' + Math.trunc((move + Math.sign(move) * 1e-9) / f.move),
        detail: signed(move, '%') + ' vs prior close · $' + unitPrice(last),
      })
    }
    if (
      f.kinds.includes('At high/low') &&
      positive(high) &&
      positive(low) &&
      high > low &&
      (last === high || last === low)
    ) {
      const top = last === high
      rows.push({
        symbol,
        kind: 'At high/low',
        at: lastTime,
        direction: top ? 1 : -1,
        id: symbol + (top ? '-high-' : '-low-') + last,
        detail: 'At session ' + (top ? 'high' : 'low') + ' · $' + unitPrice(last),
      })
    }
  }
  if (
    f.kinds.includes('Size imbalance') &&
    positive(bid) &&
    positive(ask) &&
    bid < ask &&
    positive(bidSize) &&
    positive(askSize) &&
    fresh(bidTime, now, 15) &&
    fresh(askTime, now, 15) &&
    Math.abs(bidTime - askTime) <= 2
  ) {
    const moreBid = bidSize > askSize
    const ratio = moreBid ? bidSize / askSize : askSize / bidSize
    if (valid(ratio) && ratio >= f.ratio)
      rows.push({
        symbol,
        kind: 'Size imbalance',
        at: Math.max(bidTime, askTime),
        direction: 0,
        id: symbol + (moreBid ? '-bid' : '-ask'),
        detail:
          (moreBid ? 'Bid' : 'Ask') +
          ' size ' +
          ratio.toFixed(1) +
          '× opposite · ' +
          bidSize.toLocaleString('en-US') +
          ' / ' +
          askSize.toLocaleString('en-US'),
      })
  }
  return rows
}

export function largePrints(symbol: string, prints: Print[], now: number, f: Filters) {
  const result: Flash[] = []
  if (!f.kinds.includes('Large print')) return result
  const seen = new Set<string>()
  for (const p of prints) {
    const at = p.time / 1000
    if (
      p.symbol !== symbol ||
      !isSymbol(symbol) ||
      !fresh(at, now, 900) ||
      !positive(p.price) ||
      !positive(p.size) ||
      p.size < f.shares
    )
      continue
    const id = JSON.stringify([symbol, p.time, p.exchange, p.sequence, p.price, p.size])
    if (seen.has(id)) continue
    seen.add(id)
    result.push({
      symbol,
      kind: 'Large print',
      at,
      id,
      direction: 0,
      detail:
        p.size.toLocaleString('en-US') +
        ' at $' +
        unitPrice(p.price) +
        ' · ' +
        (p.exchange || 'venue unavailable'),
    })
  }
  return result
}

export function mergeFlashes(quotes: Flash[], prints: Flash[]) {
  return [...quotes, ...prints]
    .sort((a, b) => b.at - a.at || a.symbol.localeCompare(b.symbol))
    .slice(0, 100)
}
