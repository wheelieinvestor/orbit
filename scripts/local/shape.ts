import type { Bar, Interval, OptionContract, Quote, Session, Source } from '../../shared/model.ts'
import { intervals, isSymbol, supportsExtended } from '../../shared/symbols.ts'

export type Feed = Exclude<Source, 'demo'>
export type Credentials =
  { source: 'public'; secret: string } | { source: 'aries'; clientId: string; secret: string }
export type Read =
  | { name: 'quotes'; symbols: string[] }
  | { name: 'bars'; symbol: string; interval: Interval; session: Session }
  | { name: 'chain'; symbol: string; expiration: string }
  | { name: 'close' | 'expirations'; symbol: string }

export type MarketData = Bar[] | Quote[] | Quote | OptionContract[] | string[]
export type Row = Record<string, unknown>
export type Problem =
  | 'input'
  | 'credentials'
  | 'expired'
  | 'account'
  | 'denied'
  | 'unavailable'
  | 'rate'
  | 'timeout'
  | 'unsupported'
  | 'invalid'
export class FeedError extends Error {
  code: Problem
  constructor(code: Problem) {
    super(code)
    this.code = code
  }
}
export function fail(code: Problem): never {
  throw new FeedError(code)
}
export function record(v: unknown): v is Row {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}
export function object(v: unknown): Row {
  return record(v) ? v : {}
}
export function list(v: unknown): unknown[] {
  if (!Array.isArray(v)) fail('invalid')
  return v
}
export function date(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^20\d\d-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().startsWith(value)
  )
}
export function credentials(body: unknown): Credentials {
  if (!record(body) || typeof body.secret !== 'string' || !/^[!-~]{1,4096}$/.test(body.secret))
    fail('input')
  if (body.source === 'public' && Object.keys(body).length === 2)
    return { source: 'public', secret: body.secret }
  if (
    body.source === 'aries' &&
    Object.keys(body).length === 3 &&
    typeof body.clientId === 'string' &&
    /^ARI-PERSONAL-TK\.[A-Za-z0-9._~+/=-]{1,500}$/.test(body.clientId)
  ) {
    return { source: 'aries', clientId: body.clientId, secret: body.secret }
  }
  fail('input')
}

// The browser can choose a market read, never an HTTP method, provider URL or account.
export function parseRead(input: unknown, source: Feed): Read {
  if (!record(input) || Object.keys(input).length !== 1 || typeof input.path !== 'string') fail('input')
  const [name, search, extra] = input.path.split('?')
  if (!search || extra !== undefined) fail('input')
  const params = new URLSearchParams(search)
  const exact = (...keys: string[]) =>
    params.size === keys.length + 1 && keys.every((k) => params.getAll(k).length === 1)
  if (params.get('source') !== source || params.getAll('source').length !== 1) fail('input')
  if (name === 'quotes' && exact('symbols')) {
    const symbols = (params.get('symbols') ?? '').split(',')
    if (symbols.length <= 100 && symbols.every(isSymbol)) return { name, symbols: [...new Set(symbols)] }
  }
  const symbol = params.get('symbol')
  if (!isSymbol(symbol)) fail('input')
  if ((name === 'close' || name === 'expirations') && exact('symbol')) return { name, symbol }
  const expiration = params.get('expiration')
  if (name === 'chain' && exact('symbol', 'expiration') && date(expiration))
    return { name, symbol, expiration }
  const interval = params.get('interval') as Interval
  const session = params.get('session')
  if (
    name === 'bars' &&
    exact('symbol', 'interval', 'session') &&
    intervals.includes(interval) &&
    (session === 'regular' || (session === 'extended' && supportsExtended(symbol, interval)))
  ) {
    return { name, symbol, interval, session }
  }
  fail('unsupported')
}

export function number(v: unknown, min = 0): number | null {
  const n = typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v
  return typeof n === 'number' &&
    Number.isFinite(n) &&
    n >= min &&
    Math.abs(n) <= Number.MAX_SAFE_INTEGER
    ? n
    : null
}
export const price = (v: unknown) => number(v) || null
export function seconds(value: unknown) {
  const n =
    typeof value === 'string' && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value)
      ? Date.parse(value) / 1000
      : typeof value === 'number'
        ? value / (value >= 1e17 ? 1e9 : value >= 1e14 ? 1e6 : value >= 1e11 ? 1e3 : 1)
        : NaN
  return n > 631152000 && n <= Date.now() / 1000 + 5 ? Math.floor(n) : null
}

export function candle(time: number | null, row: Row): Bar | undefined {
  const open = price(row.open ?? row.o),
    high = price(row.high ?? row.h)
  const low = price(row.low ?? row.l),
    close = price(row.close ?? row.c)
  if (
    time &&
    open &&
    high &&
    low &&
    close &&
    high >= Math.max(open, close) &&
    low <= Math.min(open, close)
  )
    return { time, open, high, low, close, volume: number(row.volume ?? row.v) }
}

export function dates(raw: unknown): string[] {
  const values = list(raw)
  const valid = [...new Set(values.filter(date))].sort()
  if (values.length && !valid.length) fail('invalid')
  return valid
}

const weeklyRoots: Record<string, string> = {
  SPX: 'SPXW',
  NDX: 'NDXP',
  RUT: 'RUTW',
  XSP: 'XSPW',
  VIX: 'VIXW',
}
export function option(
  source: Feed,
  raw: Row,
  underlying: string,
  expiration: string,
  side?: 'call' | 'put',
): OptionContract | undefined {
  const pub = source === 'public'
  const info = object(pub ? raw.optionDetails : raw.details)
  const asset = object(raw.instrument)
  if (pub && (raw.outcome !== 'SUCCESS' || asset.type !== 'OPTION')) return
  const ticker = pub ? asset.symbol : info.ticker
  const type = side ?? info.contractType
  const root = object(raw.underlyingAsset).ticker
  if (
    (root != null && root !== underlying) ||
    (type !== 'call' && type !== 'put') ||
    typeof ticker !== 'string'
  )
    return
  const match = /^(?:O:)?([A-Z][A-Z0-9.-]{0,9}) {0,5}(\d{6})([CP])(\d{8})(?:-OPTION)?$/.exec(ticker)
  if (
    !match ||
    (match[1] !== underlying && match[1] !== weeklyRoots[underlying]) ||
    match[2] !== expiration.slice(2).replaceAll('-', '') ||
    match[3] !== (type === 'put' ? 'P' : 'C')
  )
    return
  const strike = Number(match[4]) / 1000
  if (
    !strike ||
    (!pub && (info.expirationDate !== expiration || info.strikePrice == null)) ||
    (info.strikePrice != null && price(info.strikePrice) !== strike)
  )
    return
  const greeks = object(pub ? info.greeks : raw.greeks)
  const book = pub ? raw : object(raw.lastQuote)
  const trade = object(raw.lastTrade)
  const lot = price(pub ? info.multiplier : info.sharesPerContract)
  const delta = number(greeks.delta, -1)
  const bid = number(book.bid),
    ask = number(book.ask)
  if (bid !== null && ask !== null && bid > ask) return
  return {
    symbol: match.slice(1).join(''),
    underlying,
    expiration,
    type,
    strike,
    bid,
    ask,
    last: number(pub ? raw.last : trade.price),
    lastTime: seconds(pub ? raw.lastTimestamp : trade.sipTimestamp),
    bidTime: seconds(pub ? raw.bidTimestamp : book.lastUpdated),
    askTime: seconds(pub ? raw.askTimestamp : book.lastUpdated),
    volume: number(pub ? raw.volume : object(raw.day).volume),
    openInterest: number(raw.openInterest),
    multiplier: Number.isSafeInteger(lot) ? lot : null,
    iv: number(pub ? greeks.impliedVolatility : raw.impliedVolatility),
    delta: delta !== null && delta <= 1 ? delta : null,
    gamma: number(greeks.gamma, -Infinity),
    theta: number(greeks.theta, -Infinity),
    vega: number(greeks.vega, -Infinity),
  }
}

export function contracts(items: (OptionContract | undefined)[]) {
  const byId = new Map<string, OptionContract>()
  for (const item of items) if (item) byId.set(item.symbol, item)
  if (items.length && !byId.size) fail('invalid')
  return [...byId.values()].sort((a, b) => a.strike - b.strike || a.symbol.localeCompare(b.symbol))
}
