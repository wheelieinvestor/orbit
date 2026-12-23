import type { Depth, Print, QuoteTick, StreamEvent, Top, Venue } from '../../shared/stream.ts'

const time = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 946684800000 && n < 4102444800000
const quantity = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER
const price = (n: unknown): n is number => quantity(n) && n > 0
const venue = (n: unknown): n is string => typeof n === 'string' && /^[A-Z0-9]{1,10}$/.test(n)
const topFields = new Set<keyof Top>([
  'bid',
  'ask',
  'bidSize',
  'askSize',
  'open',
  'high',
  'low',
  'last',
  'volume',
  'change',
])
const ranked = (levels: unknown, direction: number) =>
  Array.isArray(levels) &&
  levels.length <= 20 &&
  levels.every(
    (r, i) =>
      Array.isArray(r) &&
      r.length === 2 &&
      price(r[0]) &&
      price(r[1]) &&
      (!i || (r[0] - levels[i - 1][0]) * direction > 0),
  )
function validVenue(v: Venue) {
  return (
    !!v &&
    venue(v.exchange) &&
    quantity(v.bidSize) &&
    quantity(v.askSize) &&
    (v.bidSize ? price(v.bid) : v.bid === null) &&
    (v.askSize ? price(v.ask) : v.ask === null)
  )
}

// The relay normalizes these values. Validate the small normalized contract before
// any shared consumer sees a packet, including field names used as channel keys.
export function validMarketEvent(e: StreamEvent) {
  switch (e.type) {
    case 'quote':
      return (
        time(e.at) &&
        (e.time === null || time(e.time)) &&
        (e.channel === 'quote' || e.channel === 'trade') &&
        typeof e.snapshot === 'boolean' &&
        !!e.values &&
        typeof e.values === 'object' &&
        !Array.isArray(e.values) &&
        Object.entries(e.values).every(
          ([k, v]) =>
            topFields.has(k as keyof Top) &&
            (v === null ||
              (k === 'change'
                ? typeof v === 'number' && quantity(Math.abs(v))
                : ['bidSize', 'askSize', 'volume'].includes(k)
                  ? quantity(v)
                  : price(v))),
        )
      )
    case 'print':
      return (
        time(e.time) &&
        price(e.price) &&
        price(e.size) &&
        venue(e.exchange) &&
        typeof e.sequence === 'string' &&
        /^\d{1,22}$/.test(e.sequence) &&
        (e.tick === null || ['up', 'down', 'unchanged'].includes(e.tick))
      )
    case 'depth':
      return (
        time(e.at) &&
        (e.time === null || time(e.time)) &&
        (!!e.levels || !!e.venues) &&
        (e.levels === undefined ||
          (e.levels && ranked(e.levels.bids, -1) && ranked(e.levels.asks, 1))) &&
        (e.venues === undefined ||
          (Array.isArray(e.venues) && e.venues.length <= 100 && e.venues.every(validVenue)))
      )
    case 'issue':
      return ['all', 'top', 'depth', 'prints'].includes(e.feed)
    default:
      return false
  }
}

export type Location = 'At bid' | 'At ask' | 'Inside' | 'Outside' | 'Unknown'
type QuotePair = { bid: number; ask: number; time: number }
export function printLocation(trade: Print, pair?: QuotePair): Location {
  if (
    !pair ||
    !price(pair.bid) ||
    !price(pair.ask) ||
    pair.bid >= pair.ask ||
    pair.time > trade.time ||
    trade.time - pair.time > 2000
  )
    return 'Unknown'
  if (trade.price === pair.bid) return 'At bid'
  if (trade.price === pair.ask) return 'At ask'
  return trade.price > pair.bid && trade.price < pair.ask ? 'Inside' : 'Outside'
}

// A tick direction isn't an aggressor flag. Match only an intact, earlier
// timestamped quote from the same feed. Never impute a missing side.
export class QuoteMatches {
  readonly locations = new WeakMap<Print, Location>()
  private pair?: QuotePair
  private previous?: QuoteTick
  constructor(private symbol: string) {}
  receive(events: readonly StreamEvent[]) {
    for (const e of events) {
      if (!('symbol' in e) || e.symbol !== this.symbol) continue
      if (e.type === 'issue' && (e.feed === 'all' || e.feed === 'top')) {
        this.pair = undefined
        this.previous = undefined
      }
      if (e.type === 'quote' && e.channel === 'quote') {
        const prev = this.previous
        if (prev && (e.at < prev.at || (e.time !== null && prev.time !== null && e.time < prev.time)))
          continue
        this.previous = e
        const { bid, ask, bidSize, askSize } = e.values
        this.pair =
          e.time !== null &&
          price(bid) &&
          price(ask) &&
          bidSize !== 0 &&
          askSize !== 0 &&
          Math.abs(e.at - e.time) <= 2000
            ? { bid, ask, time: e.time }
            : undefined
      }
      if (e.type === 'print') this.locations.set(e, printLocation(e, this.pair))
    }
  }
}

export function depthFault(d: Depth | undefined, now: number) {
  if (!d) return 'missing'
  const source = d.time ?? d.at
  if (source > now + 1000 || d.at > now + 1000) return 'future'
  if (now - source > 30000 || now - d.at > 30000) return 'stale'
  return null
}

// The Worker admits 24 stream upgrades per minute across a session. Allow
// headroom for other tabs and don't put a rejected connection in a retry loop.
export class UpgradeWindow {
  private opens: number[] = []
  private paused = 0
  deny(now: number) {
    this.paused = Math.max(this.paused, now + 60000)
  }
  take(now: number) {
    if (now < this.paused) return false
    this.opens = this.opens.filter((at) => now - at < 60000)
    if (this.opens.length >= 18) return false
    this.opens.push(now)
    return true
  }
}
