import {
  emptyTape,
  maxPrints,
  type Tape,
  type Print,
  type PriceLevel,
  type Venue,
} from '../../shared/stream.ts'
import { printLocation, type Location } from '../tools/tapeEvents.ts'
import type { Tick } from '../tools/replay.ts'

import { tapeLabels } from './gadgetModel.ts'
export { tapeLabels }
export type View = keyof typeof tapeLabels
export const fields = {
  sales: ['Time ET', 'Price', 'Size', 'Venue', 'At quote', 'Tick', 'Sequence'],
  depth: ['Venue', 'Bid sz', 'Bid', 'Ask', 'Ask sz', 'Spread'],
  prices: ['Bid sz', 'Bid', 'Ask', 'Ask sz', 'Bid venue', 'Ask venue', 'Bid total', 'Ask total'],
} as const
export type Cell = (typeof fields)[View][number]
export function defaults(view: View): Cell[] {
  return fields[view].slice(0, view === 'depth' ? 5 : 4)
}
export function readTapeFields(view: View, raw: unknown): Cell[] {
  if (!Array.isArray(raw)) return defaults(view)
  const choices: readonly Cell[] = fields[view]
  const result = [...new Set(raw.filter((key): key is Cell => choices.includes(key)))]
  const required: Cell[] =
    view === 'sales' ? ['Time ET', 'Price'] : view === 'depth' ? ['Venue'] : ['Bid', 'Ask']
  return required.every((f) => result.includes(f)) ? result : defaults(view)
}
export const matches: Location[] = ['At bid', 'At ask', 'Inside', 'Outside', 'Unknown']
export type Filters = { min: string; max: string; match: Location | 'All'; tick: string; venue: string }
export const noFilter: Filters = { min: '', max: '', match: 'All', tick: '', venue: '' }
export function filterTrades(
  prints: Print[],
  locations: WeakMap<Print, Location>,
  filter: Filters,
  now: number,
) {
  const parse = (s: string, fallback: number) =>
    !s
      ? fallback
      : /^\d{1,16}(?:\.\d{1,8})?$/.test(s) && Number(s) <= Number.MAX_SAFE_INTEGER
        ? Number(s)
        : NaN
  const min = parse(filter.min, 0)
  const max = parse(filter.max, Number.MAX_SAFE_INTEGER)
  const invalid = !(max >= min && max > 0)
  const recent = prints
    .filter((p) => p.time <= now + 1000 && now - p.time <= 30000)
    .sort((a, b) => b.time - a.time)
  const rows = invalid
    ? []
    : recent.filter(
        (p) =>
          p.size >= min &&
          p.size <= max &&
          (!filter.venue || p.exchange === filter.venue) &&
          (!filter.tick || (p.tick ?? 'unknown') === filter.tick) &&
          (filter.match === 'All' || (locations.get(p) ?? 'Unknown') === filter.match),
      )
  return { rows, recent: recent.length, invalid }
}

export type VenueSort = 'Venue' | 'Bid sz' | 'Bid' | 'Ask' | 'Ask sz' | 'Spread'
export const spread = (r: Venue) => (r.ask !== null && r.bid !== null ? r.ask - r.bid : null)
export function sortVenues(rows: Venue[], column: VenueSort, reverse: boolean, venue: string) {
  const get = (r: Venue) =>
    column === 'Bid'
      ? r.bid
      : column === 'Ask'
        ? r.ask
        : column === 'Bid sz'
          ? r.bid === null
            ? null
            : r.bidSize
          : column === 'Ask sz'
            ? r.ask === null
              ? null
              : r.askSize
            : column === 'Spread'
              ? spread(r)
              : r.exchange
  return rows
    .filter((r) => !venue || r.exchange === venue)
    .sort((a, b) => {
      const x = get(a),
        y = get(b)
      if (x === y) return a.exchange.localeCompare(b.exchange)
      if (x === null) return 1
      if (y === null) return -1
      return (x < y ? -1 : 1) * (reverse ? -1 : 1)
    })
}
export interface RankedLevel {
  price: number
  size: number
  total: number | null
  exchange?: string
}
export type Side = 'Both' | 'Bids' | 'Asks'
function ranked(rows: Omit<RankedLevel, 'total'>[], bids: boolean, limit: number) {
  let total = 0
  return rows
    .sort(
      (a, b) =>
        (bids ? b.price - a.price : a.price - b.price) ||
        (a.exchange ?? '').localeCompare(b.exchange ?? ''),
    )
    .slice(0, limit)
    .map((row) => {
      total += row.size
      return { ...row, total: total <= Number.MAX_SAFE_INTEGER ? total : null }
    })
}
export function rankedBook(tape: Tape, byVenue: boolean, limit: number, venue: string) {
  const pair = (level: PriceLevel) => ({ price: level[0], size: level[1] })
  const rows = tape.venues?.venues?.filter((v) => !venue || v.exchange === venue) ?? []
  const bids = byVenue
    ? rows.flatMap((v) =>
        v.bid === null ? [] : [{ price: v.bid, size: v.bidSize, exchange: v.exchange }],
      )
    : (tape.book?.levels?.bids.map(pair) ?? [])
  const asks = byVenue
    ? rows.flatMap((v) =>
        v.ask === null ? [] : [{ price: v.ask, size: v.askSize, exchange: v.exchange }],
      )
    : (tape.book?.levels?.asks.map(pair) ?? [])
  return { bids: ranked(bids, true, limit), asks: ranked(asks, false, limit) }
}

export function levelColumns(cols: Cell[], byVenue: boolean, side: Side): Cell[] {
  // Venue rows identify their source even if the user started from the by-price preset.
  const result = cols.filter((f) => byVenue || !f.endsWith('venue'))
  if (byVenue && !result.includes('Bid venue')) result.unshift('Bid venue')
  if (byVenue && !result.includes('Ask venue')) result.push('Ask venue')
  return result.filter((f) => side === 'Both' || f.startsWith(side === 'Bids' ? 'Bid' : 'Ask'))
}

// The same synthetic replay used by Depth Map supplies one SIM venue and
// a dozen prices per side. Don't invent exchanges or include a future frame.
export function demoView(symbol: string, ticks: Tick[], through: number) {
  const tape = emptyTape()
  const locations = new WeakMap<Print, Location>()
  const end = Math.min(ticks.length, Math.max(0, Math.floor(through)))
  const frame = ticks[end - 1]
  if (!frame) return { tape, locations, now: 0 }
  const [bid, bidSize] = frame.bids[0]
  const [ask, askSize] = frame.asks[0]
  tape.book = {
    type: 'depth',
    at: frame.time,
    time: frame.time,
    symbol,
    levels: { bids: frame.bids, asks: frame.asks },
  }
  tape.venues = {
    type: 'depth',
    at: frame.time,
    time: frame.time,
    symbol,
    venues: [{ exchange: frame.venue, bid, ask, bidSize, askSize }],
  }
  for (let i = end - 1; i >= 0 && tape.prints.length < maxPrints; i--) {
    const frame = ticks[i]
    if (!frame.trade) continue
    const [price, size] = frame.trade
    const prior = ticks[i - 1]?.trade?.[0]
    const p: Print = {
      symbol,
      type: 'print',
      price,
      size,
      time: frame.time,
      exchange: frame.venue,
      sequence: String(i + 1),
      tick: prior === undefined ? null : price > prior ? 'up' : price < prior ? 'down' : 'unchanged',
    }
    tape.prints.push(p)
    locations.set(
      p,
      printLocation(p, { bid: frame.bids[0][0], ask: frame.asks[0][0], time: frame.time }),
    )
  }
  return { tape, locations, now: frame.time }
}
