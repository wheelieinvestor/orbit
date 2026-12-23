import type { OptionContract, Source } from '../../shared/model.ts'
import { regularMinutes, sessionLabel, tradingDay } from '../../shared/sessions.ts'
import { parseSeries } from '../../shared/optionHistory.ts'
import { indices } from '../../shared/symbols.ts'
import { MAX_QUANTITY } from './chain.ts'
import { fillTerms, maxLots, quoteSpread, type OptionLot } from './paper.ts'
import { expirationTime, type Leg } from './payoff.ts'

// Prices are signed integer cents per share of one reduced strategy ratio.
// A debit walks up, a credit walks down in magnitude. In either case a lower
// signed execution cost is better. Never price one side using a midpoint.
export interface WalkDesk {
  source: Source
  symbol: string
  expiry: string
  contracts: Map<string, OptionContract>
  ready: boolean
  legs: Leg[]
  lots: OptionLot[]
  closeId: string | null
  at: number
}
export interface WalkFields {
  start: string
  end: string
  increment: string
  seconds: string
}
type Offer = NonNullable<ReturnType<typeof quoteSpread>>
export interface WalkMarket {
  low: number
  high: number
  units: number
  offer: Offer
  identity: string
  terms: string
}
export interface WalkReview {
  market: WalkMarket
  book: OptionLot[]
  levels: number[]
  seconds: number
  closeId: string | null
  tradeDate: string
}
export interface RunningWalk {
  review: WalkReview
  step: number
  due: number
  closeAt: number
  lastTick: number
  lastAt: number
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a)
export const walkDollars = (cents: number) => (Math.abs(cents) / 100).toFixed(2)
export const walkLabel = (cents: number) => walkDollars(cents) + (cents < 0 ? ' CR' : ' DR')
export const totalCost = (market: WalkMarket, cents: number) => cents * market.units

function cents(input: string) {
  if (typeof input !== 'string' || !/^(?:\d{1,10}(?:\.\d{1,2})?|\.\d{1,2})$/.test(input)) return null
  const value = Math.round(Number(input) * 100)
  return Number.isSafeInteger(value) && value > 0 ? value : null
}
const regular = (at: number) =>
  Number.isSafeInteger(at) && at > 0 && at < 253402300800 && sessionLabel(at) === 'Regular hours'

export function openingWindow(at: number) {
  if (!regular(at)) return false
  const date = tradingDay(at)
  const close = expirationTime(date)
  const open = close - regularMinutes(date) * 60
  return at >= open + 300 && at < close - 300
}

export function walkMarket(d: WalkDesk): WalkMarket | string {
  const position = d.closeId === null ? null : d.lots.find((l) => l.id === d.closeId)
  if (
    d.closeId !== null &&
    (!position ||
      position.exit ||
      position.underlying !== d.symbol ||
      position.expiry !== d.expiry ||
      d.at < position.opened)
  )
    return 'The original lot is no longer available for this series.'
  if (!position && d.lots.length >= maxLots)
    return 'Clear closed paper positions before adding another lot.'
  const legs = position?.legs ?? d.legs
  if (!legs.length || legs.length > 4) return 'Stage one to four legs in the same expiration.'
  if (indices.has(d.symbol) || legs.some((l) => l.multiplier !== 100 || l.assumedMultiplier))
    return 'Use standard stock or ETF options with a confirmed 100-share multiplier.'
  for (const l of legs) {
    const code = parseSeries(l.symbol)
    if (
      !code ||
      code.code !== l.symbol ||
      code.root !== d.symbol ||
      code.expiry !== d.expiry ||
      code.strike !== l.strike ||
      code.right.toLowerCase() !== l.type ||
      !Number.isInteger(l.quantity) ||
      l.quantity < 1 ||
      l.quantity > MAX_QUANTITY
    )
      return 'Check the contract code, date, strike, side and quantity on every leg.'
  }
  if (!regular(d.at)) return 'Walk Limit runs only during regular equity hours.'
  if (!d.ready) return 'The current option chain is unavailable.'
  const offer = quoteSpread(legs, d.contracts, d.symbol, d.expiry, d.source, d.at, !!position)
  const inverse = quoteSpread(legs, d.contracts, d.symbol, d.expiry, d.source, d.at, !position)
  if (!offer || !inverse) return 'Fresh two-sided quotes are required on every matching leg.'
  const units = legs.reduce((common, l) => gcd(common, l.quantity), 0)
  function cost(quote: Offer) {
    let sum = 0
    for (const leg of quote.fills) {
      const raw = leg.price * 100
      if (Math.abs(raw - Math.round(raw)) > 1e-7) return NaN
      sum += Math.round(raw) * (leg.quantity / units) * (leg.side === 'buy' ? 1 : -1)
    }
    return sum
  }
  const low = -cost(inverse),
    high = cost(offer)
  if (!Number.isSafeInteger(low) || !Number.isSafeInteger(high) || low > high)
    return 'The paper walk needs whole-cent leg quotes.'
  const identity = JSON.stringify([
    d.source,
    d.symbol,
    d.expiry,
    d.closeId,
    ...offer.fills.map((l) => [l.symbol, l.type, l.strike, l.side, l.quantity, l.multiplier]),
  ])
  return {
    low,
    high,
    units,
    offer,
    identity,
    terms: JSON.stringify([identity, fillTerms(offer), fillTerms(inverse)]),
  }
}

export function suggestedWalk(m: WalkMarket): WalkFields {
  return {
    start: walkDollars(m.low),
    end: walkDollars(m.high),
    increment: walkDollars(Math.max(1, Math.ceil((m.high - m.low) / 5))),
    seconds: '2',
  }
}

export function reviewWalk(d: WalkDesk, fields: WalkFields): WalkReview | string {
  const market = walkMarket(d)
  if (typeof market === 'string') return market
  const { low, high } = market
  if (!openingWindow(d.at))
    return 'Start at least five minutes after the open and before the last five minutes of the regular session.'
  if (low === high || !(low * high > 0))
    return 'Choose a spread with a positive width and one clear debit or credit direction.'
  const a = cents(fields.start),
    b = cents(fields.end),
    inc = cents(fields.increment)
  if (!a || !b || !inc) return 'Prices and increment must be positive with at most two decimal places.'
  const sign = Math.sign(low)
  const start = a * sign,
    end = b * sign
  if (start >= end)
    return sign < 0 ? 'Decrease the credit at each step.' : 'Increase the debit at each step.'
  if (start < low || end > high) return 'Keep start and end prices inside the quoted range.'
  if (!/^\d{1,2}$/.test(fields.seconds) || Number(fields.seconds) < 2 || Number(fields.seconds) > 60)
    return 'Use a whole time interval from 2 to 60 seconds.'
  const count = Math.ceil((end - start) / inc)
  if (count > 10) return 'Increase the increment to use at most 10 walks.'
  if (inc > end - start) return 'Choose an increment no wider than the walk.'
  const levels = Array.from({ length: count + 1 }, (_, i) => Math.min(end, start + i * inc))
  return {
    market,
    book: d.lots,
    levels,
    seconds: Number(fields.seconds),
    closeId: d.closeId,
    tradeDate: tradingDay(d.at),
  }
}

export function startWalk(review: WalkReview, d: WalkDesk, ms: number): RunningWalk | string {
  const current = walkMarket(d)
  if (typeof current === 'string') return current
  if (!openingWindow(d.at) || review.tradeDate !== tradingDay(d.at) || !Number.isFinite(ms))
    return 'The entry window closed. Review the market again.'
  if (review.book !== d.lots) return 'The paper ledger changed. Review the current lots.'
  if (current.terms !== review.market.terms) return 'Quote or contract terms changed. Review again.'
  const closeAt = ms + (expirationTime(review.tradeDate) - d.at) * 1000
  return { review, step: 0, due: ms + review.seconds * 1000, lastTick: ms, lastAt: d.at, closeAt }
}

export type WalkResult =
  | { status: 'working'; walk: RunningWalk }
  | { status: 'stopped'; reason: string }
  | { status: 'filled'; offer: Offer; limit: number; price: number; step: number }

// One actual interval must elapse at every price. A suspended browser cannot
// catch up on historical prices or manufacture fills while a tab is away.
export function advanceWalk(w: RunningWalk, d: WalkDesk, ms: number): WalkResult {
  const { review } = w
  const stop = (reason: string): WalkResult => ({ status: 'stopped', reason })
  if (
    !Number.isFinite(ms) ||
    ms < w.lastTick ||
    ms - w.lastTick > 2500 ||
    d.at < w.lastAt ||
    d.at - w.lastAt > 3
  )
    return stop('The clock paused or changed. No steps were replayed.')
  if (review.book !== d.lots) return stop('The paper ledger changed.')
  if (ms >= w.closeAt) return stop('The trading day ended.')
  const latest = walkMarket(d)
  if (typeof latest === 'string') return stop(latest)
  if (tradingDay(d.at) !== review.tradeDate) return stop('The trading day ended.')
  if (latest.identity !== review.market.identity) return stop('Contract terms changed.')
  const next = ms >= w.due && w.step < review.levels.length - 1
  const step = next ? w.step + 1 : w.step
  const limit = review.levels[step]
  if (latest.high <= limit)
    return { status: 'filled', offer: latest.offer, limit, price: latest.high, step }
  return {
    status: 'working',
    walk: { ...w, step, due: next ? ms + review.seconds * 1000 : w.due, lastTick: ms, lastAt: d.at },
  }
}
