import { indices } from './symbols.ts'

export const streamIndex = (symbol: string) =>
  indices.has(symbol) || ['MID', 'SML', 'NYA'].includes(symbol)
export type Access = 'top' | 'prints' | 'depth' | 'all'
export interface Top {
  bid?: number | null
  ask?: number | null
  bidSize?: number | null
  askSize?: number | null
  last?: number | null
  change?: number | null
  volume?: number | null
  open?: number | null
  high?: number | null
  low?: number | null
}
export interface QuoteTick {
  type: 'quote'
  symbol: string
  channel: 'quote' | 'trade'
  snapshot: boolean
  at: number // server envelope, milliseconds
  time: number | null // quote or trade time, milliseconds
  values: Top
}
export interface Print {
  type: 'print'
  symbol: string
  time: number
  price: number
  size: number
  exchange: string
  sequence: string
  tick: 'up' | 'down' | 'unchanged' | null
}
export type PriceLevel = [price: number, size: number]
export interface Venue {
  exchange: string
  bid: number | null
  ask: number | null
  bidSize: number
  askSize: number
}
export interface Depth {
  type: 'depth'
  symbol: string
  at: number
  time: number | null
  levels?: { bids: PriceLevel[]; asks: PriceLevel[] }
  venues?: Venue[]
}
export type StreamEvent =
  | QuoteTick
  | Print
  | Depth
  | { type: 'issue'; symbol: string; feed: Access }
  | { type: 'auth' }
  | { type: 'denied' }
  | { type: 'pong' }
  | { type: 'refresh' }

export interface Tape {
  quote?: QuoteTick
  trade?: QuoteTick
  book?: Depth
  venues?: Depth
  prints: Print[]
  blocked: Access[]
}

export const emptyTape = (): Tape => ({ prints: [], blocked: [] })
export const maxPrints = 250

function newer(event: QuoteTick | Depth, previous?: QuoteTick | Depth) {
  return (
    !previous ||
    (event.at >= previous.at &&
      (event.time === null || previous.time === null || event.time >= previous.time))
  )
}

// Apply a bounded render batch. Keep the two independent snapshot channels apart:
// partial bids must not erase last sales, and summary trades are never tape prints.
export function updateTape(before: Tape, events: StreamEvent[], symbol: string): Tape {
  const next = { ...before }
  const blocked = new Set(before.blocked)
  const seen = new Set(before.prints.map((p) => p.sequence))
  const fresh: Print[] = []
  for (const event of events) {
    if (!('symbol' in event) || event.symbol !== symbol) continue
    if (event.type === 'issue') {
      blocked.add(event.feed)
      if (event.feed === 'all' || event.feed === 'depth') {
        next.book = undefined
        next.venues = undefined
      }
      if (event.feed === 'all' || event.feed === 'top') {
        next.quote = undefined
        next.trade = undefined
      }
      if (event.feed === 'all' || event.feed === 'prints') {
        next.prints = []
        fresh.length = 0
        seen.clear()
      }
    } else if (event.type === 'quote') {
      const current = next[event.channel]
      if (!newer(event, current)) continue
      blocked.delete('top')
      next[event.channel] =
        !current || event.snapshot ? event : { ...event, values: { ...current.values, ...event.values } }
    } else if (event.type === 'print') {
      if (seen.has(event.sequence)) continue
      seen.add(event.sequence)
      blocked.delete('prints')
      fresh.push(event)
    } else if (event.type === 'depth') {
      // A compact array is the latest displayed set, never a delta to add to old size.
      blocked.delete('depth')
      if (event.levels && newer(event, next.book)) next.book = event
      if (event.venues && newer(event, next.venues)) next.venues = event
    }
  }
  if (fresh.length) next.prints = [...fresh.reverse(), ...next.prints].slice(0, maxPrints)
  next.blocked = [...blocked]
  return next
}
