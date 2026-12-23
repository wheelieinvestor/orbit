import { issueFor, meets, type Rule, type Measure } from '../discovery/criteria.ts'
import type { OptionContract, Source, Quote, DataResponse } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { client, get, marketUrl } from '../lib/data.ts'
import { createLeg, positive, seriesRows } from '../options/chain.ts'
import { daysToExpiry, expirationTime, profile, type Right, type Direction } from '../options/payoff.ts'
import { scanRows } from '../options/analysis.ts'
import { strikeText } from '../options/display.ts'

export type HackerMode = 'Option Hacker' | 'Spread Hacker'
export const families = [
  'Vertical',
  'Butterfly',
  'Iron condor',
  'Calendar',
  'Diagonal',
  'Double diagonal',
] as const
export type Family = 'Single' | (typeof families)[number]
export type ScanFamily = Family | 'All'
export const deferred = (kind: ScanFamily) =>
  kind === 'Calendar' || kind === 'Diagonal' || kind === 'Double diagonal'
export const twoRights = (kind: ScanFamily) => kind === 'Iron condor' || kind === 'Double diagonal'
export const chainLimit = 50
export const rowLimit = 20000
export const scanDelay = 650
export interface ScanPlan {
  source: Source
  symbols: string[]
  family: ScanFamily
  steps: number
  body: number
  minDte: number
  maxDte: number
  date: string
  count: number
}
export interface ScanTransfer {
  source: Source
  symbol: string
  family: Family
  legs: {
    symbol: string
    expiration: string
    type: Right
    strike: number
    side: Direction
    quantity: number
    multiplier: number
  }[]
}

export interface Result {
  family: Family
  contracts: ScanTransfer['legs']
  id: string
  symbol: string
  expiry: string
  later: string | null
  dte: number
  right: Right | 'both'
  legs: string
  spot: number | null
  low: number
  high: number
  bid: number | null
  ask: number | null
  net: number
  premium: number
  volume: number | null
  oi: number | null
  ratio: number | null
  wide: number
  gamma: number | null
  theta: number | null
  vega: number | null
  delta: number | null
  iv: number | null
  gain: number | null
  loss: number | null
  even: number[]
  multiplier: number | null
  time: number | null
  money: 'ITM' | 'OTM' | 'ATM' | null
}
export const parseSymbols = (s: string) => [
  ...new Set(
    s
      .trim()
      .toUpperCase()
      .split(/[,\s]+/)
      .filter(Boolean),
  ),
]
const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^20\d\d-\d\d-\d\d$/.test(s) && Number.isFinite(expirationTime(s))
const bounded = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max
export function planIssue(p: ScanPlan) {
  if (p.family !== 'All' && p.family !== 'Single' && !families.includes(p.family))
    return 'Choose a supported spread.'
  if (!p.symbols.length) return 'Choose a watchlist or enter at least one ticker.'
  if (!p.symbols.every(isSymbol)) return 'Use tickers separated by commas or spaces.'
  if (p.symbols.length > 50 || new Set(p.symbols).size !== p.symbols.length)
    return 'Choose up to 50 unique tickers.'
  if (p.date && !isDate(p.date)) return 'Choose a valid expiration date.'
  if (!p.date && (!bounded(p.minDte, 0, 3650) || !bounded(p.maxDte, p.minDte, 3650)))
    return 'Enter whole days from 0 to 3,650 in increasing order.'
  if (!bounded(p.steps, 1, 10) || !bounded(p.body, 1, 20)) return 'Choose valid strike spacing.'
  if (
    !bounded(p.count, 1, 3) ||
    ((deferred(p.family) || p.family === 'All') && p.count !== 2) ||
    (!deferred(p.family) && p.family !== 'All' && p.date && p.count !== 1)
  )
    return 'Check the number of expirations.'
  if (p.symbols.length * p.count > chainLimit)
    return 'Use a smaller list or fewer dates. Each scan supports up to 50 chains.'
  return ''
}
export function chooseDates(all: string[], p: ScanPlan, at: number) {
  const sorted = [...new Set(all)].sort().filter((date) => expirationTime(date) > at)
  const dates = p.date
    ? sorted.slice(sorted.indexOf(p.date))
    : sorted.filter((date) => {
        const dte = daysToExpiry(date, at)
        return dte >= p.minDte && dte <= p.maxDte
      })
  if ((p.date && dates[0] !== p.date) || (deferred(p.family) && dates.length < 2)) return []
  return dates.slice(0, p.count)
}

type Asset = { c: OptionContract; side: Direction; qty: number }
function leg(c: OptionContract | undefined, side: Direction, qty = 1): Asset | null {
  return c ? { c, side, qty } : null
}
function contractSpec({ c, side, qty }: Asset): ScanTransfer['legs'][number] {
  return {
    symbol: c.symbol,
    expiration: c.expiration,
    type: c.type,
    strike: c.strike,
    side,
    quantity: qty,
    multiplier: c.multiplier!,
  }
}
export function transfer(row: Result, source: Source, reverse: boolean): ScanTransfer | null {
  if (
    !row.contracts.length ||
    !positive(row.multiplier) ||
    !row.contracts.every((leg) => leg.multiplier === row.multiplier)
  )
    return null
  return {
    source,
    symbol: row.symbol,
    family: row.family,
    legs: row.contracts.map((leg) => ({
      ...leg,
      side: reverse ? (leg.side === 'buy' ? 'sell' : 'buy') : leg.side,
    })),
  }
}
const minValue = (values: (number | null | undefined)[]) =>
  values.every((v): v is number => v != null && Number.isFinite(v) && v >= 0)
    ? Math.min(...values)
    : null
const clean = (n: number) => Math.round(n * 1e8) / 1e8
const root = (c: OptionContract) => c.symbol.slice(0, -15)
function spread(assets: Asset[], spot: number | null, dte: number, family: Family): Result | null {
  const c = assets[0].c
  if (
    !positive(c.multiplier) ||
    assets.some((x) => x.c.multiplier !== c.multiplier || root(x.c) !== root(c))
  )
    return null
  const later = assets.find((x) => x.c.expiration !== c.expiration)?.c.expiration ?? null
  const legs = []
  for (const { c, side, qty } of assets) {
    const item = createLeg(c, side, qty)
    if (!item) return null
    legs.push(item)
  }
  // Only one expiration can be evaluated exactly from strikes and premiums.
  const stats = later ? null : profile(legs)
  const net = clean(
    assets.reduce((n, { c, side, qty }) => n + qty * (side === 'buy' ? c.ask! : -c.bid!), 0),
  )
  if (
    net === 0 ||
    (stats && (stats.maxGain <= 1e-6 || stats.maxLoss <= 1e-6 || !Number.isFinite(stats.maxGain)))
  )
    return null
  const strikes = assets.map((x) => x.c.strike)
  const aggregate = (field: 'delta' | 'gamma' | 'theta' | 'vega') =>
    assets.every((x) => Number.isFinite(x.c[field]))
      ? clean(assets.reduce((sum, x) => sum + x.qty * (x.side === 'buy' ? 1 : -1) * x.c[field]!, 0))
      : null
  const wide = Math.max(...assets.map(({ c }) => (200 * (c.ask! - c.bid!)) / (c.ask! + c.bid!)))
  return {
    family,
    contracts: assets.map(contractSpec),
    id: assets.map((x) => x.side + x.c.symbol).join(':'),
    symbol: c.underlying,
    expiry: c.expiration,
    later,
    dte,
    right: assets.some((x) => x.c.type !== c.type) ? 'both' : c.type,
    legs: assets
      .map(
        (x) =>
          (x.side === 'buy' ? '+' : '−') +
          (x.qty > 1 ? x.qty + '×' : '') +
          strikeText(x.c.strike) +
          (x.c.type === 'call' ? 'C' : 'P') +
          (later ? (x.c.expiration === later ? '²' : '¹') : ''),
      )
      .join(' '),
    spot,
    low: Math.min(...strikes),
    high: Math.max(...strikes),
    bid: null,
    ask: null,
    net,
    premium: Math.abs(net),
    volume: minValue(assets.map((x) => x.c.volume)),
    oi: minValue(assets.map((x) => x.c.openInterest)),
    ratio: null,
    wide,
    delta: aggregate('delta'),
    gamma: aggregate('gamma'),
    theta: aggregate('theta'),
    vega: aggregate('vega'),
    iv: null,
    gain: stats ? clean(stats.maxGain) : null,
    loss: stats ? clean(stats.maxLoss) : null,
    even: stats?.zeros.map((z) => clean(z.start)) ?? [],
    multiplier: c.multiplier,
    time: minValue(legs.map((x) => x.quotedAt)),
    money: null,
  }
}

export interface Snapshot {
  date: string
  data: OptionContract[]
  at: number
}
export function combine(
  p: ScanPlan,
  symbol: string,
  spot: number | null,
  front: Snapshot,
  back?: Snapshot,
): { result: Result[]; ambiguous: number } {
  const { family, steps, body } = p
  // All runs the six templates against the same front and optional back
  // snapshots. Never make extra calls or multiply the ambiguity count.
  if (family === 'All') {
    const result: Result[] = []
    let ambiguous = 0
    for (const candidate of families) {
      if (deferred(candidate) && !back) continue
      const pass = combine(
        { ...p, family: candidate },
        symbol,
        spot,
        front,
        deferred(candidate) ? back : undefined,
      )
      ambiguous = Math.max(ambiguous, pass.ambiguous)
      result.push(...pass.result.slice(0, rowLimit + 1 - result.length))
      if (result.length > rowLimit) break
    }
    return { result, ambiguous }
  }
  const { rows, ambiguous } = seriesRows(front.data, symbol, front.date)
  const dte = daysToExpiry(front.date, front.at)
  const result: Result[] = []
  const usable = (c?: OptionContract) =>
    c && positive(c.bid) && positive(c.ask) && c.bid <= c.ask ? c : undefined
  if (family === 'Single') {
    for (const item of scanRows(rows, spot)) {
      const c = item.contract
      if (!usable(c) || item.spread === null) continue
      const ask = c.ask!
      const even = c.type === 'call' ? c.strike + ask : c.strike - ask
      result.push({
        family,
        contracts: positive(c.multiplier) ? [contractSpec({ c, side: 'buy', qty: 1 })] : [],
        id: c.symbol,
        symbol,
        expiry: c.expiration,
        later: null,
        dte,
        right: c.type,
        legs: strikeText(c.strike) + (c.type === 'call' ? 'C' : 'P'),
        spot,
        low: c.strike,
        high: c.strike,
        bid: c.bid,
        ask,
        net: ask,
        premium: ask,
        volume: c.volume,
        oi: c.openInterest,
        ratio: item.ratio,
        wide: item.spread,
        delta: c.delta,
        gamma: c.gamma,
        theta: c.theta,
        vega: c.vega,
        iv: c.iv,
        gain: null,
        loss: positive(c.multiplier) ? clean(c.multiplier * ask) : null,
        even: even >= 0 ? [clean(even)] : [],
        multiplier: c.multiplier,
        time: minValue([c.bidTime, c.askTime]),
        money: item.money,
      })
    }
    return { result, ambiguous }
  }
  const longer = deferred(family) && back ? seriesRows(back.data, symbol, back.date) : null
  const far = new Map(longer?.rows.map((r) => [r.strike, r]))
  const pair = (...legs: (Asset | null)[]) => {
    if (legs.some((l) => !l)) return
    const parts = legs as Asset[]
    for (const structure of [
      parts,
      parts.map((x) => ({ ...x, side: (x.side === 'buy' ? 'sell' : 'buy') as Direction })),
    ]) {
      const r = spread(structure, spot, dte, family)
      if (r) result.push(r)
    }
  }
  function contract(i: number, right: Right, later = false) {
    const row = rows[i]
    return usable((later ? far.get(row?.strike) : row)?.[right])
  }
  for (let i = 0; i < rows.length; i++) {
    if (twoRights(family)) {
      const next = family === 'Double diagonal'
      pair(
        leg(contract(i, 'put'), 'sell'),
        leg(contract(i + body, 'call'), 'sell'),
        leg(contract(i - steps, 'put', next), 'buy'),
        leg(contract(i + body + steps, 'call', next), 'buy'),
      )
      continue
    }
    for (const side of ['call', 'put'] as const) {
      const center = contract(i, side)
      if (!center) continue
      if (family === 'Vertical') {
        pair(leg(center, 'buy'), leg(contract(i + steps, side), 'sell'))
      } else if (family === 'Butterfly') {
        const left = contract(i - steps, side),
          right = contract(i + steps, side)
        if (left && right && clean(left.strike + right.strike) === clean(2 * center.strike))
          pair(leg(left, 'buy'), leg(center, 'sell', 2), leg(right, 'buy'))
      } else {
        const offset = family === 'Calendar' ? 0 : side === 'call' ? -steps : steps
        pair(leg(center, 'sell'), leg(contract(i + offset, side, true), 'buy'))
      }
    }
  }
  return { result, ambiguous: ambiguous + (longer?.ambiguous ?? 0) }
}

export interface Progress {
  checked: number
  total: number
  chains: number
  active: string
  skipped: string[]
  ambiguous: number
}
export type Outcome = Progress & {
  state: 'complete' | 'cancelled' | 'hidden' | 'limited' | 'failed' | 'capped' | 'denied'
  start: number
  end: number
  rows: Result[]
}
function delay(ms: number, signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, ms)
    signal.addEventListener('abort', cancel, { once: true })
  })
}
const validClock = (t: unknown): t is number =>
  typeof t === 'number' && Number.isSafeInteger(t) && t > 0 && t < 4102444800
function validOption(c: OptionContract, symbol: string, expiry: string, asOf: number) {
  if (
    !c ||
    c.underlying !== symbol ||
    c.expiration !== expiry ||
    !positive(c.strike) ||
    typeof c.symbol !== 'string' ||
    !['call', 'put'].includes(c.type)
  )
    return false
  const parts = /^([A-Z][A-Z0-9.-]{0,14})(\d{6})([CP])(\d{8})$/.exec(c.symbol)
  if (
    !parts ||
    parts[2] !== expiry.slice(2).replaceAll('-', '') ||
    parts[3] !== (c.type === 'call' ? 'C' : 'P') ||
    Number(parts[4]) / 1000 !== c.strike
  )
    return false
  // The adapter admits only these alternate weekly roots.
  const weekly: Record<string, string> = {
    SPX: 'SPXW',
    XSP: 'XSPW',
    NDX: 'NDXP',
    RUT: 'RUTW',
    VIX: 'VIXW',
  }
  return (
    (parts[1] === symbol || parts[1] === weekly[symbol]) &&
    [c.bid, c.ask, c.iv].every((v) => v === null || (Number.isFinite(v) && v >= 0)) &&
    [c.volume, c.openInterest, c.multiplier].every(
      (v) => v === null || (Number.isSafeInteger(v) && v >= 0),
    ) &&
    [c.bidTime, c.askTime].every((v) => v == null || (validClock(v) && v <= asOf + 60)) &&
    [c.gamma, c.theta, c.vega].every((v) => v == null || Number.isFinite(v)) &&
    (c.delta === null || (Number.isFinite(c.delta) && Math.abs(c.delta) <= 1))
  )
}
function response<T>(r: DataResponse<T[]>, source: Source, limit: number) {
  if (!r || r.source !== source || !validClock(r.at) || !Array.isArray(r.data) || r.data.length > limit)
    throw Error('Bad scan response')
  return r
}
export async function collect(
  p: ScanPlan,
  signal: AbortSignal,
  publish: (s: Progress) => void,
): Promise<Outcome> {
  const status: Progress = {
    checked: 0,
    total: p.symbols.length,
    chains: 0,
    active: '',
    skipped: [],
    ambiguous: 0,
  }
  const snapshot: Result[] = []
  let start = 0,
    end = 0
  const result = (state: Outcome['state']): Outcome => {
    const outcome = { ...status, state, start, end }
    if (state !== 'complete' && state !== 'capped') return { ...outcome, rows: [] }
    // A long pass can cross the scheduled close after an earlier ticker's
    // last chain. Recheck every front expiry against the final collection
    // clock, including a pass that hit the row cap.
    const expiries = new Map<string, number>()
    const skipped = new Set(status.skipped)
    const rows = snapshot.filter((row) => {
      const expiry = expiries.get(row.expiry) ?? expirationTime(row.expiry)
      expiries.set(row.expiry, expiry)
      if (expiry > end) return true
      skipped.add(row.symbol)
      return false
    })
    for (const row of rows) skipped.delete(row.symbol)
    return { ...outcome, rows, skipped: p.symbols.filter((symbol) => skipped.has(symbol)) }
  }
  const progress = (symbol: string) => {
    status.active = symbol
    publish({ ...status, skipped: [...status.skipped] })
  }
  let sent = false
  const read = async <T>(resource: string, params: Record<string, string>, max: number) => {
    signal.throwIfAborted()
    const url = marketUrl(p.source, resource, params)
    const key = ['market', p.source, url]
    // Expiration listings and immutable demo observations can be shared. Prices
    // in a connected scan always come from its own explicit pass.
    const cached = client.getQueryState<DataResponse<T[]>>(key)
    const age = cached ? Date.now() - cached.dataUpdatedAt : Infinity
    if (
      cached?.status === 'success' &&
      cached.data &&
      age >= 0 &&
      (p.source === 'demo' || (resource === 'expirations' && age < 300000))
    )
      return response(cached.data, p.source, max)
    if (sent && p.source !== 'demo') await delay(scanDelay, signal)
    signal.throwIfAborted()
    sent = true
    const raw = await get<DataResponse<T[]>>(url, signal)
    signal.throwIfAborted()
    return response(raw, p.source, max)
  }
  try {
    if (planIssue(p)) throw Error('Invalid plan')
    progress('Quotes')
    const prices = await read<Quote>('quotes', { symbols: p.symbols.join(',') }, p.symbols.length)
    start = end = prices.at
    const spots = new Map<string, number | null>()
    for (const q of prices.data) {
      if (
        !q ||
        !p.symbols.includes(q.symbol) ||
        spots.has(q.symbol) ||
        (q.last !== null && (!Number.isFinite(q.last) || q.last < 0))
      )
        throw Error('Wrong quote')
      spots.set(q.symbol, positive(q.last) ? q.last : null)
    }
    for (const symbol of p.symbols) {
      signal.throwIfAborted()
      progress(symbol)
      const list = await read<string>('expirations', { symbol }, 1000)
      if (!list.data.every(isDate)) throw Error('Wrong expiration')
      end = Math.max(end, list.at)
      const dates = chooseDates(list.data, p, end)
      const chains: Snapshot[] = []
      for (const date of dates) {
        const chain = await read<OptionContract>('chain', { symbol, expiration: date }, 4000)
        if (!chain.data.every((c) => validOption(c, symbol, date, chain.at)))
          throw Error('Wrong contract')
        end = Math.max(end, chain.at)
        chains.push({ date, data: chain.data, at: chain.at })
        status.chains++
      }
      const before = snapshot.length
      for (const front of deferred(p.family) || p.family === 'All' ? chains.slice(0, 1) : chains) {
        if (expirationTime(front.date) <= end) continue
        const { result: rows, ambiguous } = combine(
          p,
          symbol,
          spots.get(symbol) ?? null,
          front,
          chains[1],
        )
        status.ambiguous += ambiguous
        const remaining = rowLimit - snapshot.length
        snapshot.push(...rows.slice(0, remaining))
        if (rows.length > remaining) return result('capped')
      }
      if (before === snapshot.length) status.skipped.push(symbol)
      status.checked++
      progress(symbol)
    }
    return result('complete')
  } catch (error) {
    if (signal.aborted) return result(signal.reason === 'hidden' ? 'hidden' : 'cancelled')
    const message = error instanceof Error ? error.message : ''
    if (/429|rate.?limit|throttl|too many requests|cooldown|budget|quota/i.test(message))
      return result('limited')
    if (/401|403|unauthori|not authorized|permission|sign in|session/i.test(message))
      return result('denied')
    return result('failed')
  }
}

export const derivativeFields = {
  premium: { label: 'Premium / unit ($)' },
  volume: { label: 'Volume', whole: true },
  oi: { label: 'Open interest', whole: true },
  wide: { label: 'Spread (%)' },
  delta: { label: 'Signed delta', signed: true },
  gamma: { label: 'Gamma', signed: true },
  theta: { label: 'Theta', signed: true },
  vega: { label: 'Vega', signed: true },
  spot: { label: 'Underlying ($)' },
  dte: { label: 'Days to expiry', whole: true },
  low: { label: 'Lowest strike ($)' },
  high: { label: 'Highest strike ($)' },
  loss: { label: 'Max loss ($)' },
  gain: { label: 'Max gain ($)' },
  returnRisk: { label: 'Max gain / risk (%)' },
  width: { label: 'Strike width ($)' },
  bid: { label: 'Bid ($)' },
  ask: { label: 'Ask ($)' },
  ratio: { label: 'Vol / OI' },
  iv: { label: 'IV (%)' },
} as const satisfies Record<string, Measure>
export type DerivativeField = keyof typeof derivativeFields
export function availableMetrics(family: ScanFamily) {
  const items = Object.entries(derivativeFields).filter(([key]) => {
    if (['bid', 'ask', 'ratio', 'iv'].includes(key)) return family === 'Single'
    if (['gain', 'returnRisk'].includes(key)) return family !== 'Single' && !deferred(family)
    if (key === 'loss') return !deferred(family)
    if (key === 'width' || key === 'high') return family !== 'Single'
    return true
  })
  return Object.fromEntries(items) as Partial<typeof derivativeFields>
}
export function derivativeMetric(r: Result, field: DerivativeField) {
  if (field === 'width') return clean(r.high - r.low)
  if (field === 'returnRisk')
    return r.gain !== null && positive(r.loss) ? clean((100 * r.gain) / r.loss) : null
  if (field === 'iv') return r.iv !== null ? clean(r.iv * 100) : null
  return r[field] ?? null
}
export interface Search {
  rules?: Rule<DerivativeField>[]
  side: 'all' | 'call' | 'put'
  cash: 'all' | 'debit' | 'credit'
  money: 'all' | 'ITM' | 'OTM' | 'ATM'
  text: string
  limits: Partial<Record<keyof typeof fields, string>>
}
export const fields = {
  minStrike: 'Min strike',
  maxStrike: 'Max strike',
  minPremium: 'Min premium',
  maxPremium: 'Max premium',
  volume: 'Min volume',
  oi: 'Min OI',
  wide: 'Max spread %',
  minDelta: 'Min |Δ|',
  maxDelta: 'Max |Δ|',
  iv: 'Min IV %',
  ratio: 'Min vol/OI',
  maxLoss: 'Max risk $',
  minGain: 'Min gain $',
}
export const emptySearch: Search = { side: 'all', cash: 'all', money: 'all', text: '', limits: {} }
export type SortField =
  | 'symbol'
  | 'expiry'
  | 'low'
  | 'spot'
  | 'bid'
  | 'ask'
  | 'premium'
  | 'volume'
  | 'oi'
  | 'ratio'
  | 'wide'
  | 'delta'
  | 'gamma'
  | 'theta'
  | 'vega'
  | 'iv'
  | 'gain'
  | 'loss'
  | 'time'
export type Sort = { field: SortField; desc: boolean }
export const defaultOrder: Sort = { field: 'volume', desc: true }
export function filterIssue(l: Search['limits']) {
  for (const [k, v] of Object.entries(l)) {
    if (!v) continue
    if (!/^(?:\d+\.?\d*|\.\d+)$/.test(v) || !Number.isFinite(+v) || +v > Number.MAX_SAFE_INTEGER)
      return 'Use nonnegative numbers for filters.'
    if ((k === 'volume' || k === 'oi') && !Number.isInteger(+v))
      return 'Use whole contracts for volume and open interest.'
  }
  for (const [a, b] of [
    [l.minStrike, l.maxStrike],
    [l.minPremium, l.maxPremium],
    [l.minDelta, l.maxDelta],
  ])
    if (a && b && +a > +b) return 'A minimum exceeds its maximum.'
  return ''
}
export function derivativeIssue(q: Search, family: ScanFamily) {
  const rules = q.rules ?? []
  const choices = availableMetrics(family)
  if (rules.some((r) => !Object.hasOwn(choices, r.field)))
    return 'Choose a measurement supported by this spread.'
  return filterIssue(q.limits) || issueFor(derivativeFields, rules, family === 'Single' ? 25 : 8)
}
export function matches(rows: Result[], q: Search, sort: Sort, pins: ReadonlySet<string>) {
  if (filterIssue(q.limits) || issueFor(derivativeFields, q.rules ?? [], 25)) return []
  const l = q.limits
  const min = (v: number | null, target?: string) => !target || (v !== null && v >= +target)
  const max = (v: number | null, target?: string) => !target || (v !== null && v <= +target)
  const text = q.text.trim().toUpperCase()
  return rows
    .filter((r) => {
      const delta = r.delta === null ? null : Math.abs(r.delta)
      return (
        (!text || r.symbol.includes(text)) &&
        (q.side === 'all' || q.side === r.right) &&
        (q.cash === 'all' || (q.cash === 'debit' ? r.net > 0 : r.net < 0)) &&
        (q.money === 'all' || q.money === r.money) &&
        min(r.low, l.minStrike) &&
        max(r.high, l.maxStrike) &&
        min(r.premium, l.minPremium) &&
        max(r.premium, l.maxPremium) &&
        min(r.volume, l.volume) &&
        min(r.oi, l.oi) &&
        max(r.wide, l.wide) &&
        min(delta, l.minDelta) &&
        max(delta, l.maxDelta) &&
        min(r.iv === null ? null : r.iv * 100, l.iv) &&
        min(r.ratio, l.ratio) &&
        max(r.loss, l.maxLoss) &&
        min(r.gain, l.minGain) &&
        meets(q.rules ?? [], (k) => derivativeMetric(r, k))
      )
    })
    .sort((a, b) => {
      const pinned = Number(pins.has(b.id)) - Number(pins.has(a.id))
      if (pinned) return pinned
      const x = a[sort.field],
        y = b[sort.field]
      if (x === y) return a.id.localeCompare(b.id)
      if (x === null || y === null) return x === null ? 1 : -1
      return (x < y ? -1 : 1) * (sort.desc ? -1 : 1)
    })
}
