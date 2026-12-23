import type { OptionContract, Quote, Source } from '../../shared/model.ts'
import { openDate, sessionLabel, tradingDay } from '../../shared/sessions.ts'
import { indices, isSymbol } from '../../shared/symbols.ts'
import { quoteIssue, type PaperBook } from '../broker/engine.ts'
import { closestStrike, createLeg, MAX_ENTRY, positive, seriesRows } from '../options/chain.ts'
import {
  fillTerms,
  lotPnl,
  maxLots,
  parseLedger,
  quoteSpread,
  type OptionLot,
} from '../options/paper.ts'
import { daysToExpiry, expirationTime, type Leg } from '../options/payoff.ts'

type Choice = 'offset' | 'delta' | 'strike'
type Price = 'natural' | 'midpoint' | 'credit' | 'debit'
export interface Rules {
  choose: Choice
  offset: string
  delta: string
  strike: string
  days: string
  from: string
  until: string
  minimum: string
  maximum: string
  price: Price
  amount: string
}
export const defaults: Rules = {
  choose: 'offset',
  offset: '0',
  delta: '30',
  strike: '',
  days: '7',
  from: '09:30',
  until: '16:00',
  minimum: '1',
  maximum: '365',
  price: 'natural',
  amount: '0.10',
}
const wall = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})
const time = /^(?:[01]\d|2[0-3]):[0-5]\d$/
function whole(v: string, min: number, max: number) {
  return typeof v === 'string' && /^-?\d{1,4}$/.test(v) && Number(v) >= min && Number(v) <= max
}
function decimal(v: string, max: number, positive = false) {
  return (
    typeof v === 'string' &&
    /^\d{1,6}(?:\.\d{1,4})?$/.test(v) &&
    Number(v) <= max &&
    (!positive || Number(v) > 0)
  )
}
export function ruleIssue(r: Rules) {
  if (!whole(r.days, 0, 1095)) return 'Enter a start between 0 and 1,095 days before expiry.'
  if (
    !time.test(r.from) ||
    !time.test(r.until) ||
    r.from < '09:30' ||
    r.until > '16:00' ||
    r.from >= r.until
  )
    return 'Choose a time window between 09:30 and 16:00 ET. The end must follow the start.'
  if (!whole(r.minimum, 1, 1095) || !whole(r.maximum, 1, 1095) || Number(r.minimum) > Number(r.maximum))
    return 'Use 1 to 1,095 target days. The maximum must equal or exceed the minimum.'
  if (!['offset', 'delta', 'strike'].includes(r.choose)) return 'Select a strike method.'
  if (r.choose === 'offset' && !whole(r.offset, -100, 100))
    return 'Choose a whole strike offset from −100 to +100.'
  if (r.choose === 'delta' && !whole(r.delta, 1, 99)) return 'Enter a whole call delta from 1 to 99.'
  if (r.choose === 'strike' && !decimal(r.strike, 99999.999, true)) return 'Select a listed strike.'
  if (!['natural', 'midpoint', 'credit', 'debit'].includes(r.price)) return 'Choose a price rule.'
  if ((r.price === 'credit' || r.price === 'debit') && !decimal(r.amount, MAX_ENTRY))
    return 'Use a nonnegative limit with up to four decimals per share.'
  return ''
}
// Persist only validated rule values. No contract identifiers, prices from a
// chain, open lots or account data belong to the rule preset.
export function readRules(raw: unknown): Rules {
  if (!raw || typeof raw !== 'object') return { ...defaults }
  const v = raw as Record<string, unknown>
  const out = { ...defaults }
  for (const key of Object.keys(defaults) as (keyof Rules)[]) {
    const value = v[key]
    if (typeof value !== 'string' || value.length > 16) return { ...defaults }
    Object.assign(out, { [key]: value })
  }
  if (ruleIssue(out)) return { ...defaults }
  if (!whole(out.offset, -100, 100)) out.offset = defaults.offset
  if (!whole(out.delta, 1, 99)) out.delta = defaults.delta
  if (!decimal(out.strike, 99999.999, true)) out.strike = ''
  if (!decimal(out.amount, MAX_ENTRY)) out.amount = defaults.amount
  return out
}

export interface Coverage {
  lot: OptionLot
  leg: Leg
  owned: number
  available: number
  required: number
  issue: string
}
function exactCall(
  underlying: string,
  expiry: string,
  call: Pick<Leg, 'symbol' | 'type' | 'strike' | 'multiplier'> | OptionContract,
) {
  const strike = Math.round(call.strike * 1000)
  return (
    call.type === 'call' &&
    call.multiplier === 100 &&
    strike > 0 &&
    strike <= 99999999 &&
    strike / 1000 === call.strike &&
    call.symbol ===
      underlying + expiry.slice(2).replaceAll('-', '') + 'C' + String(strike).padStart(8, '0')
  )
}
function isActive(lot: OptionLot, at: number) {
  return !lot.exit && at < expirationTime(lot.expiry)
}
// Reserve against every open short call, including spread legs. One block of
// shares cannot qualify two separate lots just because either fits by itself.
export function coverage(book: PaperBook, lots: OptionLot[], at: number): Coverage[] {
  const interest = new Map<string, number>()
  const open: { lot: OptionLot; leg: Leg }[] = []
  for (const lot of lots) {
    if (!isActive(lot, at)) continue
    for (const leg of lot.legs) {
      if (leg.side !== 'sell' || leg.type !== 'call') continue
      const old = interest.get(lot.underlying) ?? 0
      const units = leg.quantity * leg.multiplier
      interest.set(
        lot.underlying,
        Number.isSafeInteger(units) &&
          units > 0 &&
          !leg.assumedMultiplier &&
          exactCall(lot.underlying, lot.expiry, leg)
          ? old + units
          : Infinity,
      )
      if (lot.legs.length === 1) open.push({ lot, leg })
    }
  }
  return open.map(({ lot, leg }) => {
    const s = lot.underlying
    const positions = book.positions.filter((p) => p.symbol === s)
    const owned = positions[0]?.quantity ?? 0,
      reserved = positions[0]?.reserved ?? 0
    const required = interest.get(s) ?? 0
    const available = owned - reserved
    const issue =
      !isSymbol(s) ||
      indices.has(s) ||
      leg.assumedMultiplier ||
      !exactCall(s, lot.expiry, leg) ||
      !openDate(lot.expiry)
        ? 'Requires a matching standard 100-share equity call.'
        : lot.opened > at
          ? 'Opening time is ahead of the desk clock.'
          : positions.length > 1 ||
              !Number.isSafeInteger(owned) ||
              !Number.isSafeInteger(reserved) ||
              reserved < 0 ||
              available < 0 ||
              !Number.isSafeInteger(required)
            ? 'Cannot verify share coverage.'
            : available < required
              ? 'Needs ' +
                (required - available) +
                ' more unreserved share' +
                (required - available === 1 ? '' : 's') +
                '.'
              : ''
    return { lot, leg, owned, available, required, issue }
  })
}
export function dateChoices(dates: readonly string[], old: string, at: number, r: Rules) {
  if (!whole(r.minimum, 1, 1095) || !whole(r.maximum, 1, 1095)) return []
  return [...new Set(dates)]
    .filter((d) => {
      if (typeof d !== 'string' || !(expirationTime(d) > at) || d <= old || !openDate(d)) return false
      const days = daysToExpiry(d, at)
      return days >= Number(r.minimum) && days <= Number(r.maximum)
    })
    .sort()
}
export function windowIssue(lot: OptionLot, r: Rules, at: number) {
  if (!(at < expirationTime(lot.expiry))) return 'The held call has expired.'
  if (daysToExpiry(lot.expiry, at) > Number(r.days))
    return 'Outside the roll window. Start at ' + r.days + ' DTE or less.'
  if (sessionLabel(at) !== 'Regular hours')
    return 'Regular trading hours only, including scheduled early closes.'
  const et = wall.format(at * 1000)
  if (et < r.from || et >= r.until) return 'Outside the ' + r.from + '–' + r.until + ' ET window.'
  return ''
}

export interface Chains {
  symbol: string
  expiry: string
  target: string
  source: Source
  held: OptionContract[]
  next: OptionContract[]
}
export interface ChainTable {
  close: OptionContract | undefined
  calls: OptionContract[]
  ambiguous: number
  unsupported: number
  target: string
}
export function prepareTable(lot: OptionLot, source: Source, chains: Chains): ChainTable | null {
  if (
    chains.symbol !== lot.underlying ||
    chains.source !== source ||
    chains.expiry !== lot.expiry ||
    !(chains.target > lot.expiry) ||
    !Number.isFinite(expirationTime(chains.target)) ||
    !openDate(chains.target)
  )
    return null
  const a = seriesRows(chains.held, chains.symbol, chains.expiry)
  const b = seriesRows(chains.next, chains.symbol, chains.target)
  const close = a.rows.find((row) => row.call?.symbol === lot.legs[0].symbol)?.call
  const calls: OptionContract[] = []
  let unsupported = 0
  for (const { call } of b.rows) {
    if (!call) continue
    if (!exactCall(chains.symbol, chains.target, call)) unsupported++
    else calls.push(call)
  }
  return { close, calls, ambiguous: a.ambiguous + b.ambiguous, unsupported, target: chains.target }
}
export function targetIndex(calls: OptionContract[], spot: number, r: Rules) {
  if (!calls.length || !positive(spot)) return -1
  if (r.choose === 'strike') return calls.findIndex((c) => c.strike === Number(r.strike))
  const atm = closestStrike(calls, spot)
  if (r.choose === 'offset') {
    const i = atm + Number(r.offset)
    return Number.isSafeInteger(i) && i >= 0 && i < calls.length ? i : -1
  }
  const target = Number(r.delta) / 100
  if (target === 0.5) return atm
  let index = -1,
    distance = Infinity
  for (let i = 0; i < calls.length; i++) {
    const { delta, strike } = calls[i]
    if (
      delta == null ||
      !Number.isFinite(delta) ||
      delta < 0 ||
      delta > 1 ||
      (target < 0.5 ? strike <= spot || delta >= 0.5 : strike >= spot || delta <= 0.5)
    )
      continue
    const gap = Math.abs(target - delta)
    if (gap + 1e-12 < distance) {
      index = i
      distance = gap
    }
  }
  return index
}
const scaled = (v: number) => Math.round(v * 10000)
function precise(v: number | null) {
  return positive(v) && v <= MAX_ENTRY && Math.abs(v * 10000 - scaled(v)) < 1e-5
}
export function terms(a: OptionContract | undefined, b: OptionContract | undefined) {
  if (
    !a ||
    !b ||
    !precise(a.bid) ||
    !precise(a.ask) ||
    !precise(b.bid) ||
    !precise(b.ask) ||
    a.bid! > a.ask! ||
    b.bid! > b.ask!
  )
    return null
  const natural = scaled(b.bid!) - scaled(a.ask!)
  const best = scaled(b.ask!) - scaled(a.bid!)
  return { natural: natural / 10000, midpoint: (natural + best) / 20000 }
}
export function limitFor(r: Rules, price: NonNullable<ReturnType<typeof terms>>) {
  if (r.price === 'credit') return Number(r.amount)
  if (r.price === 'debit') return -Number(r.amount)
  if (r.price === 'midpoint') return price.midpoint
  return price.natural
}

export interface Inputs {
  source: Source
  lotId: string
  lots: OptionLot[]
  book: PaperBook
  rules: Rules
  quote?: Quote
  at: number
  chains: Chains | null
}
export type Offer = {
  key: string
  lot: OptionLot
  current: OptionContract
  next: OptionContract
  opening: Leg
  closeCost: number
  openCredit: number
  natural: number
  midpoint: number
  limit: number
  realized: number
  total: number
  shares: number
}
export type Evaluation = { issue: string; offer?: Offer }
const reject = (issue: string): Evaluation => ({ issue })
export function currentSides(c: OptionContract, at: number, source: Source) {
  return [c.askTime, c.bidTime].every(
    (t) =>
      positive(t) &&
      Number.isSafeInteger(t) &&
      t <= at &&
      at - t <= (source === 'demo' ? 0 : 15) &&
      sessionLabel(t) === 'Regular hours' &&
      tradingDay(t) === tradingDay(at),
  )
}
export function evaluate(input: Inputs): Evaluation {
  const { book, lots, lotId, rules: r, source, at, chains, quote } = input
  if (
    !Number.isSafeInteger(at) ||
    at <= 0 ||
    at > 1e11 ||
    book.source !== source ||
    !['aries', 'public', 'demo'].includes(source)
  )
    return reject('Check the paper source and clock.')
  const invalid = ruleIssue(r)
  if (invalid) return reject(invalid)
  if (lots.length >= maxLots)
    return reject('Option ledger full. Remove completed lots in Option lab before rolling.')
  if (parseLedger(lots).length !== lots.length) return reject('The option ledger could not be verified.')
  const row = coverage(book, lots, at).find((v) => v.lot.id === lotId)
  if (!row || row.issue) return reject(row?.issue || 'The selected call is no longer open.')
  const { lot, leg } = row
  if (!chains) return reject('Load the two chains to compare roll prices.')
  const table = prepareTable(lot, source, chains)
  if (!table || !dateChoices([table.target], lot.expiry, at, r).length)
    return reject('Choose a later expiration inside the target DTE range.')
  const win = windowIssue(lot, r, at)
  if (win) return reject(win)
  const stockIssue = quoteIssue(lot.underlying, quote, at, source)
  if (!quote || stockIssue) return reject(stockIssue ?? 'A current stock quote is required.')
  const spot = (quote.ask! + quote.bid!) / 2
  const next = table.calls[targetIndex(table.calls, spot, r)]
  if (!next)
    return reject('No standard call matches the strike rule. Adjust the rule or choose a listed strike.')
  const current = table.close
  if (!current || !exactCall(lot.underlying, lot.expiry, current))
    return reject('The held call is missing or ambiguous in the current chain.')
  const price = terms(current, next)
  if (!price) return reject('Both contracts need valid uncrossed bid and ask prices.')
  const opening = createLeg(next, 'sell', leg.quantity)
  if (!opening || !currentSides(current, at, source) || !currentSides(next, at, source))
    return reject('Quotes expired or unavailable. Refresh both chains.')
  if (opening.iv !== null && opening.iv > 1e3)
    return reject('The replacement volatility is outside the supported range.')
  const close = quoteSpread(
    [leg],
    new Map([[current.symbol, current]]),
    lot.underlying,
    lot.expiry,
    source,
    at,
    true,
  )
  const opened = quoteSpread(
    [opening],
    new Map([[next.symbol, next]]),
    lot.underlying,
    table.target,
    source,
    at,
  )
  if (!close || !opened)
    return reject('The contract terms or quote timestamps changed. Refresh both chains.')
  const limit = limitFor(r, price)
  if (price.natural < limit)
    return reject('The displayed bid and ask do not meet your price rule. No order is waiting.')
  const key = JSON.stringify([
    lot.id,
    source,
    lot.underlying,
    lot.expiry,
    table.target,
    fillTerms(close),
    fillTerms(opened),
    current.bid,
    next.ask,
    limit,
    r,
  ])
  const shares = leg.quantity * leg.multiplier
  return {
    issue: '',
    offer: {
      key,
      lot,
      current,
      next,
      opening,
      closeCost: close.net,
      openCredit: -opened.net,
      realized: lotPnl(lot, close.net),
      ...price,
      limit,
      total: (scaled(price.natural) * shares) / 10000,
      shares,
    },
  }
}
export interface Reviewed {
  lots: OptionLot[]
  book: PaperBook
  offer: Offer
}
export function roll(input: Inputs, review: Reviewed, newId: string) {
  if (
    !newId ||
    input.lots.some((l) => l.id === newId) ||
    review.lots !== input.lots ||
    review.book !== input.book
  )
    return null
  const { offer } = evaluate(input)
  if (!offer || offer.key !== review.offer.key) return null
  const next: OptionLot = {
    id: newId,
    underlying: offer.lot.underlying,
    expiry: offer.next.expiration,
    opened: input.at,
    legs: [offer.opening],
  }
  const all = [
    next,
    ...input.lots.map((l) =>
      l === offer.lot ? { ...l, exit: { at: input.at, net: offer.closeCost } } : l,
    ),
  ]
  return parseLedger(all).length === all.length ? all : null
}
