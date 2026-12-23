import type { Interval, OptionContract, Quote, Session } from '../../shared/model.ts'
import { indices } from '../../shared/symbols.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { aggregates, indexSeconds } from './bars.ts'
import {
  contracts,
  dates,
  fail,
  FeedError,
  list,
  number,
  object,
  option,
  price,
  seconds,
  type Row,
} from './shape.ts'
import type { RequestMarket } from './transport.ts'

const days = { '1m': 7, '5m': 18, '15m': 32, '1h': 45, '1d': 1826, '1w': 1826 }
const indexSearch: Record<string, string> = {
  NDX: 'Nasdaq',
  XND: 'Nasdaq',
  RUT: 'Russell 2000',
  VIX: 'Volatility',
  DJX: 'Dow Jones',
  XSP: 'S&P 500',
  OEX: 'S&P 100',
  XEO: 'S&P 100',
}
function stock(symbol: string, raw: Row, detail: boolean): Quote {
  const day = object(raw.day),
    trade = object(raw.lastTrade),
    top = detail ? raw : object(raw.lastQuote)
  const b = price(top.bidPrice),
    a = price(top.askPrice)
  const crossed = b && a && b > a
  const bid = crossed ? null : b,
    ask = crossed ? null : a
  const last = price(detail ? raw.lastPrice : trade.price)
  const observed = seconds(detail ? raw.quoteTimestamp : top.timestamp)
  return {
    symbol,
    last,
    bid,
    ask,
    bidTime: bid ? observed : null,
    askTime: ask ? observed : null,
    lastTime: last ? seconds(detail ? raw.tradeTimestamp : trade.timestamp) : null,
    bidSize: bid ? number(top.bidSize) : null,
    askSize: ask ? number(top.askSize) : null,
    open: price(detail ? raw.openPrice : day.open),
    high: price(detail ? raw.highPrice : day.high),
    low: price(detail ? raw.lowPrice : day.low),
    volume: number(detail ? raw.totalVolume : day.volume),
    previousClose: price(detail ? raw.closePrice : object(raw.prevDay).close),
  }
}
function optional(err: unknown) {
  if (!(
    err instanceof FeedError && ['denied', 'unsupported', 'unavailable', 'invalid'].includes(err.code)
  ))
    throw err
  return err
}
function native(date: string) {
  const [year, month, day] = date.split('-')
  return [month, day, year].join('/')
}

export function ariesFeed(request: RequestMarket) {
  const identifiers = new Map<string, string>([
    ['SPX', 'SPX.IND_CBOM'],
    ['DJI', 'DJI.IND_DJI'],
    ['COMP', 'COMP.IND_CBOM'],
  ])
  const denied = new Set<string>()
  async function get(path: string, params: Record<string, string> = {}) {
    if (denied.has(path)) fail('denied')
    try {
      const data = await request(
        '/v1/' + path + (Object.keys(params).length ? '?' + new URLSearchParams(params) : ''),
      )
      if (data.status != null && data.status !== 'OK' && data.status !== 'DELAYED') fail('unavailable')
      return data
    } catch (err) {
      if (err instanceof FeedError && err.code === 'denied' && denied.size < 32) denied.add(path)
      throw err
    }
  }
  async function resolve(symbol: string) {
    if (identifiers.has(symbol)) return identifiers.get(symbol)
    const indexName = indexSearch[symbol]
    if (!indexName) return
    const res = await get('indices/search', { indexName })
    const matches = new Set<string>()
    for (const row of list(res.indices).map(object)) {
      if (
        row.symbol === symbol &&
        row.currency === 'USD' &&
        typeof row.indexGroup === 'string' &&
        /^IND_[A-Z0-9]{2,12}$/.test(row.indexGroup)
      )
        matches.add(symbol + '.' + row.indexGroup)
    }
    if (matches.size === 1) identifiers.set(symbol, [...matches][0])
    return identifiers.get(symbol)
  }

  async function stocks(symbols: string[], quotes: Map<string, Quote>) {
    try {
      const res = await get('stocks/snapshot', { tickers: symbols.join(','), includeOtc: 'false' })
      for (const entry of list(res.tickers).map(object)) {
        if (typeof entry.ticker !== 'string' || !symbols.includes(entry.ticker)) continue
        const q = stock(entry.ticker, entry, false)
        if (q.last || q.ask || q.bid) quotes.set(q.symbol, q)
      }
    } catch (err) {
      optional(err)
    }
    const missing = symbols.filter(
      (s) => !quotes.get(s)?.last || !(quotes.get(s)?.bid || quotes.get(s)?.ask),
    )
    if (!missing.length) return
    const more = await get('marketdata/equities/details', { symbols: missing.join(',') })
    for (const raw of list(more.data).map(object)) {
      if (typeof raw.symbol !== 'string' || !missing.includes(raw.symbol)) continue
      const q = stock(raw.symbol, raw, true)
      const existing = quotes.get(raw.symbol)
      if (!q.last && !q.bid && !q.ask) continue
      if (existing?.last) {
        q.last = existing.last
        q.lastTime = existing.lastTime
      }
      if (existing?.bid || existing?.ask) {
        const { bid, bidSize, bidTime, ask, askTime, askSize } = existing
        Object.assign(q, { bid, bidSize, bidTime, ask, askTime, askSize })
      }
      quotes.set(q.symbol, q)
    }
  }

  async function benchmarks(symbols: string[], quotes: Map<string, Quote>) {
    const ids = (await Promise.all(symbols.map(resolve))).filter(Boolean)
    if (!ids.length) return
    const data = await get('indices/realtime/values', {
      identifiers: ids.join(','),
      identifierType: 'Symbol',
    })
    for (const entry of list(data.items).map(object)) {
      const index = object(entry.index),
        value = object(entry.value),
        symbol = index.symbol
      const last = price(value.last)
      if (
        typeof symbol !== 'string' ||
        !symbols.includes(symbol) ||
        index.currency !== 'USD' ||
        !last ||
        entry.identifier !== symbol + '.' + index.indexGroup ||
        entry.identifier !== identifiers.get(symbol)
      )
        continue
      quotes.set(symbol, {
        symbol,
        last,
        previousClose: price(value.previousClose),
        open: price(value.open),
        high: price(value.high),
        low: price(value.low),
        volume: number(value.volume),
        lastTime: indexSeconds(value.date, value.time, value.utcOffset),
        bid: null,
        bidSize: null,
        bidTime: null,
        ask: null,
        askSize: null,
        askTime: null,
      })
    }
  }
  return {
    async quotes(symbols: string[]) {
      const quotes = new Map<string, Quote>()
      const regular = symbols.filter((s) => !indices.has(s)),
        indexes = symbols.filter((s) => indices.has(s))
      let problem: FeedError | undefined
      if (regular.length)
        try {
          await stocks(regular, quotes)
        } catch (err) {
          problem = optional(err)
        }
      if (indexes.length)
        try {
          await benchmarks(indexes, quotes)
        } catch (err) {
          const cause = optional(err)
          problem ??= cause
        }
      if (!quotes.size) throw problem ?? new FeedError('unavailable')
      return [...quotes.values()]
    },
    async bars(symbol: string, interval: Interval, session: Session) {
      const index = indices.has(symbol)
      const to = tradingDay(Date.now() / 1000)
      const from = new Date(Date.parse(to) - Math.min(days[interval], index ? 365 : 1826) * 86400000)
        .toISOString()
        .slice(0, 10)
      const daily = interval === '1d' || interval === '1w'
      const period = daily || interval === '1h' ? '30' : String(parseInt(interval))
      if (index) {
        const identifier = await resolve(symbol)
        if (!identifier) fail('unsupported')
        const data = await get('indices/chart-bars', {
          identifier,
          identifierType: 'Symbol',
          precision: 'Minutes',
          period,
          includeExtended: 'false',
          startTime: native(from) + ' 09:30 am',
          endTime: native(to) + ' 04:00 pm',
        })
        return aggregates(data, symbol, interval, session, identifier)
      }
      const data = await get('stocks/aggs', {
        ticker: symbol,
        from,
        to,
        adjusted: 'true',
        sort: 'desc',
        limit: '50000',
        multiplier: daily ? '1' : period,
        timespan: daily ? 'day' : 'minute',
      })
      return aggregates(data, symbol, interval, session)
    },
    async expirations(symbol: string) {
      const res = await get('options/' + symbol + '/expiry-dates')
      if (res.symbol !== symbol) fail('invalid')
      return dates(res.expiryDates)
    },
    async chain(symbol: string, expiration: string) {
      const route = 'options/snapshot/chain/' + symbol
      const output: (OptionContract | undefined)[] = []
      const cursors = new Set<string>()
      let next = ''
      for (let page = 0; page < 16; page++) {
        const data = await get(route, {
          expirationDate: expiration,
          limit: '250',
          sort: 'ticker',
          order: 'asc',
          ...(next ? { next } : {}),
        })
        const rows = list(data.results)
        if (rows.length > 250) fail('invalid')
        for (const row of rows) output.push(option('aries', object(row), symbol, expiration))
        if (data.nextUrl == null || data.nextUrl === '') return contracts(output)
        // A provider response can supply an opaque cursor, never a new request destination.
        if (
          typeof data.nextUrl !== 'string' ||
          data.nextUrl.length > 4096 ||
          !URL.canParse(data.nextUrl)
        )
          fail('invalid')
        const url = new URL(data.nextUrl)
        next = url.searchParams.get('next') ?? ''
        if (
          url.origin !== 'https://api.aries.com' ||
          url.username ||
          url.password ||
          url.hash ||
          url.pathname !== '/v1/' + route ||
          url.searchParams.getAll('expirationDate').some((d) => d !== expiration) ||
          url.searchParams.getAll('next').length !== 1 ||
          !/^[A-Za-z0-9._+/=~-]{1,3072}$/.test(next) ||
          cursors.has(next)
        )
          fail('invalid')
        cursors.add(next)
      }
      fail('invalid')
    },
  }
}
