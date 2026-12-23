import { openDate, tradingDay } from './sessions.ts'
import type { Source } from './model.ts'

export interface Series {
  code: string
  root: string
  expiry: string
  right: 'Call' | 'Put'
  strike: number
}
export interface DayBar {
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  volume: number | null
}
export interface QuoteTick {
  time: number
  bid: number | null
  ask: number | null
  bidSize: number | null
  askSize: number | null
}
export interface TradeTick {
  time: number
  price: number
  size: number
}
export const historySampleLimit = 50
export interface HistorySamples {
  trades: TradeTick[]
  quotes: QuoteTick[]
}
export type Finding<T> =
  { status: 'ready'; data: T } | { status: 'missing' | 'restricted' | 'unavailable'; data: null }
export interface HistoryDay {
  date: string
  samples?: HistorySamples
  bar: Finding<DayBar>
  quote: Finding<QuoteTick>
  trade: Finding<TradeTick>
}
export interface HistoryResponse {
  source: Source
  contract: string
  from: string
  to: string
  checked: number
  days: HistoryDay[]
}

export function historyDate(day: unknown): day is string {
  return (
    typeof day === 'string' &&
    /^20\d\d-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  )
}
export function parseSeries(input: unknown): Series | null {
  if (typeof input !== 'string' || input.length > 32 || !/^[A-Za-z0-9:. -]+$/.test(input)) return null
  const parts = /^(?:O:)?([A-Z][A-Z0-9.-]{0,5})( *)(\d{2})(\d\d)(\d\d)([CP])(\d{8})$/.exec(
    input.trim().toUpperCase(),
  )
  if (!parts) return null
  const [, root, spaces, y, m, d, cp, amount] = parts
  if (spaces && root.length + spaces.length !== 6) return null
  const expiry = '20' + y + '-' + m + '-' + d
  if (!historyDate(expiry) || !Number(amount) || !/^[A-Z][A-Z0-9]*([.-][A-Z0-9]+)?$/.test(root))
    return null
  return {
    code: root + y + m + d + cp + amount,
    root,
    expiry,
    right: cp === 'C' ? 'Call' : 'Put',
    strike: Number(amount) / 1000,
  }
}
// Daily marks use past New York dates. Do not assume the equity close is
// also the end of an option's trading session.
export function priorDay(today: string) {
  let t = Date.parse(today)
  for (let i = 0; i < 10; i++) {
    t -= 86400000
    const d = new Date(t).toISOString().slice(0, 10)
    if (openDate(d)) return d
  }
  throw Error('No prior session.')
}
export function historyIssue(
  series: Series | null,
  from: string,
  to: string,
  today = tradingDay(Date.now() / 1000),
) {
  if (!series) return 'Enter an OCC code with the root, YYMMDD, C or P and eight strike digits.'
  if (!historyDate(from) || !historyDate(to))
    return 'Choose two valid dates, or the same date for open to close.'
  if (from > to) return 'The entry date must be on or before the exit date.'
  if (to >= today) return 'Use past dates. Current-day prices may still be changing.'
  if (to > series.expiry) return 'The selected date is past this contract’s expiration.'
  if (!openDate(from) || !openDate(to))
    return 'Choose trading days. Weekends and known exchange holidays are excluded.'
  return ''
}
export const bases = ['Close to close', 'Open to close', 'Trade to trade', 'Bid / ask'] as const
export type Basis = (typeof bases)[number]
export type Direction = 'Long' | 'Short'
export function marks(days: HistoryDay[], basis: Basis, direction: Direction) {
  const first = days[0],
    last = days.at(-1)
  if (!first || !last || (first.date === last.date && basis !== 'Open to close')) return null
  const from = first.bar.data,
    to = last.bar.data
  let entry = from?.close,
    exit = to?.close
  if (basis === 'Open to close') entry = from?.open
  if (basis === 'Trade to trade') {
    entry = first.trade.data?.price
    exit = last.trade.data?.price
  }
  if (basis === 'Bid / ask') {
    const side = (q: QuoteTick | null, buy: boolean) => {
      if (!q || q.bid === null || q.ask === null || q.bid > q.ask) return null
      if (buy) return q.askSize === 0 ? null : q.ask
      return q.bidSize === 0 ? null : q.bid
    }
    entry = side(first.quote.data, direction === 'Long')
    exit = side(last.quote.data, direction === 'Short')
  }
  if (!entry || !exit || entry <= 0 || exit <= 0 || !Number.isFinite(entry) || !Number.isFinite(exit))
    return null
  return { entry, exit }
}
export type PositionSpec = { quantity: number; multiplier: number; fee: number; direction: Direction }
export function compare(values: { entry: number; exit: number }, spec: PositionSpec) {
  const { quantity, multiplier, fee, direction } = spec
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > 10000 ||
    !Number.isSafeInteger(multiplier) ||
    multiplier < 1 ||
    multiplier > 10000 ||
    !Number.isFinite(fee) ||
    fee < 0 ||
    fee > 10000 ||
    !Number.isFinite(values.entry) ||
    !Number.isFinite(values.exit) ||
    values.entry <= 0 ||
    values.exit < 0
  )
    return null
  const unit = (direction === 'Long' ? 1 : -1) * (values.exit - values.entry)
  const gross = unit * multiplier * quantity,
    fees = 2 * fee * quantity
  if (!Number.isFinite(gross) || Math.abs(gross) > Number.MAX_SAFE_INTEGER) return null
  return { unit, gross, fees, net: gross - fees }
}
export function intrinsic(series: Series, spot: number) {
  if (!Number.isFinite(spot) || spot < 0 || spot > 1e8) return null
  return Math.max(0, series.right === 'Call' ? spot - series.strike : series.strike - spot)
}

export function breakEvenPrice(series: Series, entry: number, spec: PositionSpec) {
  if (!compare({ entry, exit: 0 }, spec)) return null
  const threshold = entry + ((spec.direction === 'Long' ? 1 : -1) * 2 * spec.fee) / spec.multiplier
  if (threshold <= 0) return null
  const value = series.strike + (series.right === 'Call' ? 1 : -1) * threshold
  return value < 0 ? null : value
}
