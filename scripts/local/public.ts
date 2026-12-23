import type { Bar, Interval, Quote, Session } from '../../shared/model.ts'
import { indices } from '../../shared/symbols.ts'
import {
  candle,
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
} from './shape.ts'
import type { RequestMarket } from './transport.ts'

const windows: Record<Interval, [string, string]> = {
  '1m': ['DAY', 'ONE_MINUTE'],
  '5m': ['WEEK', 'FIVE_MINUTES'],
  '15m': ['WEEK', 'FIFTEEN_MINUTES'],
  '1h': ['MONTH', 'ONE_HOUR'],
  '1d': ['YEAR', 'ONE_DAY'],
  '1w': ['FIVE_YEARS', 'ONE_WEEK'],
}
const instrument = (symbol: string) => ({ symbol, type: indices.has(symbol) ? 'INDEX' : 'EQUITY' })
const match = (value: unknown, symbol: string) =>
  value === symbol || value === symbol + '-' + instrument(symbol).type
const gateway = '/userapigateway/'
const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  hourCycle: 'h23',
})

export async function publicFeed(request: RequestMarket) {
  // Select the brokerage routing ID locally. Nothing else from this response leaves this function.
  const result = await request(gateway + 'trading/account')
  const account = list(result.accounts)
    .map(object)
    .find((a) => a.accountType === 'BROKERAGE')
  const id = account?.accountId
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) fail('account')
  const market = gateway + 'marketdata/' + id + '/'
  return {
    async quotes(symbols: string[]) {
      const output = new Map<string, Quote>()
      // Isolate unsupported indices or symbols without discarding an entire watchlist.
      const batches: string[][] = []
      for (const index of [false, true]) {
        const group = symbols.filter((s) => indices.has(s) === index)
        for (let i = 0; i < group.length; i += 50) batches.push(group.slice(i, i + 50))
      }
      let attempts = 0
      while (batches.length && attempts++ < 14) {
        const batch = batches.shift()!
        let res
        try {
          res = await request(market + 'quotes', { instruments: batch.map(instrument) })
        } catch (error) {
          if (!(error instanceof FeedError)) throw error
          if (error.code === 'denied' && output.size) continue
          if (error.code !== 'unsupported') throw error
          if (batch.length > 1) {
            const mid = Math.floor(batch.length / 2)
            batches.push(batch.slice(0, mid), batch.slice(mid))
          }
          continue
        }
        for (const q of list(res.quotes).map(object)) {
          const asset = object(q.instrument)
          const symbol = batch.find((s) => match(asset.symbol, s))
          if (!symbol || q.outcome !== 'SUCCESS' || instrument(symbol).type !== asset.type) continue
          const bid = price(q.bid),
            ask = price(q.ask),
            last = price(q.last)
          const crossed = bid && ask && bid > ask
          if (!last && (crossed || (!bid && !ask))) continue
          output.set(symbol, {
            symbol,
            last,
            lastTime: last ? seconds(q.lastTimestamp) : null,
            bid: crossed ? null : bid,
            ask: crossed ? null : ask,
            bidTime: !crossed && bid ? seconds(q.bidTimestamp) : null,
            askTime: !crossed && ask ? seconds(q.askTimestamp) : null,
            bidSize: !crossed && bid ? number(q.bidSize) : null,
            askSize: !crossed && ask ? number(q.askSize) : null,
            volume: number(q.volume),
            previousClose: price(q.previousClose),
          })
        }
      }
      if (!output.size) fail('unavailable')
      return [...output.values()]
    },
    async bars(symbol: string, interval: Interval, session: Session) {
      const [range, step] = windows[interval]
      const extended = session === 'extended'
      const period = extended ? 'DAY' : range
      const type = instrument(symbol).type
      const toggle =
        type === 'EQUITY' && ['DAY', 'WEEK'].includes(period)
          ? '?tradingSessionToggle=' + (extended ? 'REGULAR_AND_EXTENDED_HOURS' : 'REGULAR_HOURS')
          : ''
      const data = await request(
        gateway + ['historicdata', type, symbol, period, step].join('/') + toggle,
      )
      if (!match(data.symbol, symbol) || (data.period != null && data.period !== period)) fail('invalid')
      const series = new Map<number, Bar>()
      const segments = extended ? ['preMarket', 'afterMarket', 'regularMarket'] : ['regularMarket']
      for (const key of segments) {
        const section = object(data[key])
        if (section.bars == null) continue
        for (const row of list(section.bars).map(object)) {
          const bar = candle(seconds(row.timestamp), row)
          if (!bar) continue
          if (extended) {
            const hour = Number(clock.format(bar.time * 1000))
            if (hour < 4 || hour >= 20) continue
          }
          series.set(bar.time, bar)
        }
      }
      if (!series.size) fail('unavailable')
      return [...series.values()].sort((a, b) => a.time - b.time)
    },
    async expirations(symbol: string) {
      const data = await request(market + 'option-expirations', { instrument: instrument(symbol) })
      if (!match(data.baseSymbol, symbol)) fail('invalid')
      return dates(data.expirations)
    },
    async chain(symbol: string, expiration: string) {
      const data = await request(market + 'option-chain', {
        instrument: instrument(symbol),
        expirationDate: expiration,
      })
      if (!match(data.baseSymbol, symbol)) fail('invalid')
      return contracts([
        ...list(data.calls).map((row) => option('public', object(row), symbol, expiration, 'call')),
        ...list(data.puts).map((row) => option('public', object(row), symbol, expiration, 'put')),
      ])
    },
  }
}
