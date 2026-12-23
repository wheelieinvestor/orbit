import type { Depth, PriceLevel, Print } from '../../shared/stream.ts'
import type { Tick } from '../tools/replay.ts'
export interface Frame {
  at: number
  bids: PriceLevel[]
  asks: PriceLevel[]
  packetTime?: boolean
}
export interface TradeMark {
  time: number
  price: number
  size: number
  exchange?: string
  sequence?: string
}
export type MapHistory = { frames: Frame[]; trades: TradeMark[] }
export const historyLimit = 240
export const levelLimit = 24
const sane = (p: PriceLevel) =>
  Array.isArray(p) &&
  p.length === 2 &&
  Number.isFinite(p[0]) &&
  p[0] > 0 &&
  Number.isFinite(p[1]) &&
  p[1] > 0
const ordered = (side: PriceLevel[], direction: number) =>
  Array.isArray(side) &&
  side.length > 0 &&
  side.every((p, i) => sane(p) && (i === 0 || direction * (p[0] - side[i - 1][0]) > 0))
export function snapshot(book: Depth | undefined, symbol: string): Frame | undefined {
  if (!book?.levels || book.symbol !== symbol) return
  const { bids, asks } = book.levels
  const at = book.time ?? book.at
  if (
    !Number.isSafeInteger(at) ||
    at <= 0 ||
    !ordered(bids, -1) ||
    !ordered(asks, 1) ||
    bids[0][0] > asks[0][0]
  )
    return
  return {
    at,
    bids: bids.slice(0, levelLimit),
    asks: asks.slice(0, levelLimit),
    packetTime: book.time == null,
  }
}
// Retain only received books. Replace the last observation within a 250 ms
// interval so bursty updates do not consume the entire chart in a few seconds.
export function append(before: Frame[], next?: Frame) {
  const last = before.at(-1)
  if (!next || next.at < (last?.at ?? 0)) return before
  if (last && last.at === next.at && last.bids[0] === next.bids[0] && last.asks[0] === next.asks[0])
    return before
  if (last && Math.floor(last.at / 250) === Math.floor(next.at / 250))
    return [...before.slice(0, -1), next]
  return [...before.slice(1 - historyLimit), next]
}
export function replayFrames(ticks: Tick[]): MapHistory {
  return {
    frames: ticks.map((t) => ({ at: t.time, bids: t.bids, asks: t.asks })),
    trades: ticks.flatMap((t) =>
      t.trade ? [{ time: t.time, price: t.trade[0], size: t.trade[1], exchange: t.venue }] : [],
    ),
  }
}
export function printsFor(symbol: string, prints: Print[], after: number) {
  return prints.filter((p) => p.symbol === symbol && p.time >= after && sane([p.price, p.size]))
}
export function viewOf({ frames, trades }: MapHistory, count: number, depth: number, minimum: number) {
  const length = Math.max(1, Math.min(historyLimit, Math.trunc(count)))
  const width = Math.min(levelLimit, Math.max(1, Math.trunc(depth)))
  const columns = frames
    .slice(-length)
    .map((f) => ({ ...f, bids: f.bids.slice(0, width), asks: f.asks.slice(0, width) }))
  const last = columns.at(-1)
  if (!last) return
  let lo = Infinity,
    hi = -Infinity,
    peak = 0,
    step = Infinity
  for (const f of columns) {
    const spread = f.asks[0][0] - f.bids[0][0]
    if (spread > 0) step = Math.min(step, spread)
    for (const side of [f.bids, f.asks])
      for (const [i, [price, size]] of side.entries()) {
        peak = Math.max(peak, size)
        lo = Math.min(lo, price)
        hi = Math.max(hi, price)
        if (i) step = Math.min(step, Math.abs(price - side[i - 1][0]))
      }
  }
  if (!isFinite(step) || step < 1e-8) step = Math.max(0.0001, (hi - lo) / 30)
  lo -= step * 1.5
  hi += step * 1.5
  const marks = trades.flatMap((t) => {
    if (t.time < columns[0].at || t.time > last.at || t.size < minimum || t.price < lo || t.price > hi)
      return []
    let a = 0,
      b = columns.length - 1
    while (a < b) {
      const mid = Math.ceil((a + b) / 2)
      if (columns[mid].at <= t.time) a = mid
      else b = mid - 1
    }
    return [{ ...t, index: a }]
  })
  return { columns, last, lo, hi, peak, step, marks }
}
export type Projection = NonNullable<ReturnType<typeof viewOf>>
export function totals(frame: Frame) {
  const sum = (levels: PriceLevel[]) => levels.reduce((s, n) => s + n[1], 0)
  const bids = sum(frame.bids),
    asks = sum(frame.asks)
  return { bids, asks, ratio: bids / (bids + asks) }
}
