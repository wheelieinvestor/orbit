import {
  historyLimit,
  levelLimit,
  viewOf,
  type MapHistory,
  type TradeMark,
  type Frame,
} from './depthModel.ts'

export type Scope = 'visible' | 'capture'
export type Side = 'buy' | 'sell' | 'unknown'
export type Classified = TradeMark & { side: Side }
export interface Volume {
  count: number
  buy: number
  sell: number
  unknown: number
}
export const sizeOf = (v: Volume) => v.buy + v.sell + v.unknown
export const delta = (v: Volume) => v.buy - v.sell
const blank = (): Volume => ({ count: 0, buy: 0, sell: 0, unknown: 0 })
function add(to: Volume, trade: Classified) {
  to.count++
  to[trade.side] += trade.size
}

// Tick direction measures a price change, not the aggressor. Only estimate from
// a fresh, unlocked, exchange-timed book available at or before execution.
function direction(t: TradeMark, f: Frame): Side {
  const bid = f.bids[0][0],
    ask = f.asks[0][0]
  if (f.packetTime || bid >= ask || t.time < f.at || t.time - f.at > 2000) return 'unknown'
  return t.price >= ask ? 'buy' : t.price <= bid ? 'sell' : 'unknown'
}

export interface Sample {
  first: number
  last: number
  bar: Volume
  visible: Volume
  capture: Volume
  cumulative: Volume
  dots: Map<number, Volume>
}

export interface FlowOptions {
  window: number
  levels: number
  floor: number
  scope: Scope
  reset?: number
  live?: boolean
}

// Both inputs are chronological. Keep every raw book for attribution and size
// changes even when bursts share one rendered column. A column closes at the
// last book in its bucket. Unclosed prints stay pending for the next book.
export function buildFlow({ frames, trades }: MapHistory, options: FlowOptions) {
  const { window, levels, floor, scope, live } = options
  const end = frames.at(-1)
  if (!end) return
  const reset =
    options.reset != null && options.reset >= frames[0].at && options.reset <= end.at
      ? options.reset
      : undefined
  const length = Math.min(historyLimit, Math.max(1, Math.trunc(window)))
  const retained: { first: number; last: number }[] = []
  for (let i = frames.length - 1; i >= 0 && retained.length < length;) {
    const last = i
    if (live)
      while (i > 0 && Math.floor(frames[i - 1].at / 250) === Math.floor(frames[last].at / 250)) i--
    retained.push({ first: i, last })
    i--
  }
  retained.reverse()
  const chart = viewOf({ frames: retained.map((c) => frames[c.last]), trades: [] }, length, levels, 0)!
  const visibleStart = frames[retained[0].first].at
  const start = scope === 'visible' ? visibleStart : frames[0].at
  const capture = blank(),
    visible = blank(),
    cumulative = blank()
  const prints: Classified[] = []
  let book = 0,
    print = 0
  let ambiguous = false
  const samples = retained.map(({ first, last }, index): Sample => {
    const bar = blank(),
      dots = new Map<number, Volume>()
    // For columns after the first, include prints between consecutive samples
    // even if the next book has a different price or arrived after a delay.
    while (print < trades.length && trades[print].time <= frames[last].at) {
      const t = trades[print++]
      if (t.time < frames[0].at) continue
      while (book < last && frames[book + 1].at <= t.time) {
        const before = frames[book++],
          now = frames[book]
        ambiguous =
          before.at === now.at &&
          (ambiguous ||
            !!before.packetTime ||
            before.bids[0][0] !== now.bids[0][0] ||
            before.asks[0][0] !== now.asks[0][0])
      }
      // Timestamp ties cannot establish which side traded if the best prices moved.
      const sale: Classified = {
        ...t,
        side: ambiguous && frames[book].at === t.time ? 'unknown' : direction(t, frames[book]),
      }
      prints.push(sale)
      add(capture, sale)
      if (t.time >= start && (reset == null || t.time > reset)) add(cumulative, sale)
      if (!index && t.time < visibleStart) continue
      add(visible, sale)
      add(bar, sale)
      if (t.size < floor || t.price < chart.lo || t.price > chart.hi) continue
      const dot = dots.get(t.price) ?? blank()
      add(dot, sale)
      dots.set(t.price, dot)
    }
    return {
      first,
      last,
      bar,
      visible: { ...visible },
      capture: { ...capture },
      cumulative: { ...cumulative },
      dots,
    }
  })
  return {
    chart,
    samples,
    frames,
    prints,
    start,
    reset,
    levels: Math.max(1, Math.min(levelLimit, levels)),
    pending: trades.length - print,
  }
}
export type Flow = NonNullable<ReturnType<typeof buildFlow>>

interface Changes {
  count: number
  net: number | null
}

export interface PriceFlow {
  volume: Volume
  bids: Changes
  asks: Changes
}
const emptyPrice = (): PriceFlow => ({
  volume: blank(),
  bids: { count: 0, net: null },
  asks: { count: 0, net: null },
})

// Snapshot comparisons are observations, never order add/cancel counts. Match
// the same price and side in adjacent depth messages. If a level disappears or
// the best price changes, its signed size baseline no longer applies.
export function profileAt(flow: Flow, index: number) {
  const { frames, prints, samples, start, reset, levels } = flow
  const last = samples[index].last
  const end = frames[last].at
  const rows = new Map<number, PriceFlow>()
  const row = (price: number) => {
    let value = rows.get(price)
    if (!value) {
      value = emptyPrice()
      rows.set(price, value)
    }
    return value
  }
  let peak = 0
  for (const p of prints) {
    if (p.time > end) break
    if (p.time < start || (reset != null && p.time <= reset)) continue
    const value = row(p.price).volume
    add(value, p)
    peak = Math.max(peak, sizeOf(value))
  }
  const from = Math.max(start, reset ?? -Infinity)
  for (const side of ['bids', 'asks'] as const) {
    // Only current displayed rows need a quote counter. Trades are retained
    // by price independently, including prices now outside the ladder.
    const changes = new Map<number, Changes>()
    for (const [p] of frames[last][side].slice(0, levels)) changes.set(p, row(p)[side])
    const contiguous = new Set(changes.keys())
    for (let i = last; i > 0 && frames[i - 1].at >= from && frames[i].at > (reset ?? 0); i--) {
      const before = frames[i - 1][side],
        now = frames[i][side]
      if (before[0][0] !== now[0][0]) contiguous.clear()
      let j = 0
      const sign = side === 'bids' ? -1 : 1
      for (let k = 0; k < Math.min(levels, now.length); k++) {
        const [price, size] = now[k]
        const change = changes.get(price)
        if (!change) continue
        while (j < before.length && sign * (before[j][0] - price) < 0) j++
        if (j >= levels || before[j]?.[0] !== price) {
          contiguous.delete(price)
          continue
        }
        const diff = before[j][1] - size
        if (diff) change.count++
        if (contiguous.has(price)) change.net = (change.net ?? 0) + diff
      }
    }
  }
  return { rows, peak }
}

export function imbalance(frame: Frame, halfLife: number) {
  const sum = (levels: Frame['bids']) =>
    levels.reduce((n, [, size], i) => n + size * (halfLife > 0 ? 0.5 ** Math.floor(i / halfLife) : 1), 0)
  const bid = sum(frame.bids),
    ask = sum(frame.asks)
  return (bid - ask) / (bid + ask)
}
