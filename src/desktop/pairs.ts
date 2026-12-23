import type { Bar, Quote, Source } from '../../shared/model.ts'
import { isSymbol, indices } from '../../shared/symbols.ts'
import { quoteIssue } from '../broker/engine.ts'

export type Side = 1 | -1
export type PairLot = { left: string; right: string; leftQty: number; rightQty: number; direction: Side }
export type PairFill = PairLot & { leftPrice: number; rightPrice: number; at: number }

export function pairSeries(left: Bar[], right: Bar[], lookback: number) {
  const series = (bars: Bar[]) => {
    const out = new Map<number, number>()
    for (const bar of bars) {
      if (!Number.isSafeInteger(bar.time) || !Number.isFinite(bar.close) || bar.close <= 0) continue
      if (out.has(bar.time)) out.set(bar.time, 0)
      else out.set(bar.time, bar.close)
    }
    return out
  }
  const l = series(left),
    r = series(right)
  const dates = [...l.keys()]
    .filter((t) => l.get(t) && r.get(t))
    .sort((a, b) => a - b)
    .slice(-Math.max(2, Math.min(500, lookback)))
  const points = dates.map((time) => ({
    time,
    left: l.get(time)!,
    right: r.get(time)!,
    ratio: l.get(time)! / r.get(time)!,
  }))
  if (points.length < 2) return null
  const last = points[points.length - 1]
  const avg = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length
  const mean = avg(points.map((p) => p.ratio))
  const std = Math.sqrt(points.reduce((s, p) => s + (p.ratio - mean) ** 2, 0) / (points.length - 1))
  const returns = (key: 'left' | 'right') => points.slice(1).map((q, i) => q[key] / points[i][key] - 1)
  const xs = returns('left'),
    ys = returns('right')
  const a = avg(xs),
    b = avg(ys)
  const cov = xs.reduce((n, x, i) => n + (x - a) * (ys[i] - b), 0)
  const x2 = xs.reduce((n, x) => n + (x - a) ** 2, 0),
    y2 = ys.reduce((n, y) => n + (y - b) ** 2, 0)
  const correlation =
    x2 > 1e-16 && y2 > 1e-16 && xs.length >= 3
      ? Math.min(1, Math.max(-1, cov / Math.sqrt(x2 * y2)))
      : null
  return {
    points,
    mean,
    last,
    std,
    z: std > 1e-12 ? (last.ratio - mean) / std : null,
    correlation,
    beta: y2 > 1e-16 && xs.length >= 3 ? cov / y2 : null,
  }
}

export function pairIssue(
  lot: PairLot,
  quotes: ReadonlyMap<string, Quote>,
  clock: number,
  source: Source,
) {
  if (!isSymbol(lot.left) || !isSymbol(lot.right) || lot.left === lot.right)
    return 'Choose two distinct symbols.'
  if (indices.has(lot.left) || indices.has(lot.right))
    return 'Indices are available for chart comparisons only.'
  if (![lot.leftQty, lot.rightQty].every((n) => Number.isSafeInteger(n) && n >= 1 && n <= 100000))
    return 'Enter 1–100,000 shares on each side.'
  if (lot.direction !== 1 && lot.direction !== -1) return 'Choose a direction.'
  for (const ticker of [lot.left, lot.right]) {
    const issue = quoteIssue(ticker, quotes.get(ticker), clock, source)
    if (issue) return ticker + ' · ' + issue
  }
  return null
}
export function pairFill(
  lot: PairLot,
  quotes: ReadonlyMap<string, Quote>,
  clock: number,
  source: Source,
): PairFill | null {
  if (pairIssue(lot, quotes, clock, source)) return null
  return {
    ...lot,
    leftPrice: quotes.get(lot.left)![lot.direction === 1 ? 'ask' : 'bid']!,
    rightPrice: quotes.get(lot.right)![lot.direction === 1 ? 'bid' : 'ask']!,
    at: clock,
  }
}
export function pairPnl(open: PairFill, close: PairFill) {
  if (
    open.left !== close.left ||
    open.right !== close.right ||
    open.leftQty !== close.leftQty ||
    open.rightQty !== close.rightQty ||
    open.direction !== -close.direction ||
    open.at > close.at
  )
    return null
  return (
    open.direction *
    (open.leftQty * (close.leftPrice - open.leftPrice) -
      open.rightQty * (close.rightPrice - open.rightPrice))
  )
}
