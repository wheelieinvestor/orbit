import { describe, it, expect, vi } from 'vitest'
import { publicFeed } from '../scripts/local/public.ts'
import { ariesFeed } from '../scripts/local/aries.ts'
import { aggregates, indexSeconds, previousSession } from '../scripts/local/bars.ts'
import { Pace, transport, type RequestMarket } from '../scripts/local/transport.ts'
import { FeedError, option, seconds } from '../scripts/local/shape.ts'

describe('market reads on a personal connection', () => {
  it('blocks all other broker paths before authentication', async () => {
    const send = vi.fn<typeof fetch>()
    const pace = new Pace()
    const signal = new AbortController().signal
    const pub = transport({ source: 'public', secret: 'unused' }, pace, signal, send)
    const aries = transport(
      { source: 'aries', clientId: 'ARI-PERSONAL-TK.test-only', secret: 'unused' },
      pace,
      signal,
      send,
    )
    for (const path of [
      '/userapigateway/trading/sample/order',
      '/v2/users/me/accounts',
      '/v1/oauth2/token',
      '//example.invalid/v1/stocks/aggs',
      '/v1/stocks/../orders',
      '/v1/orders',
      '/userapigateway/marketdata/example/quotes/../orders',
    ]) {
      for (const read of [pub, aries]) {
        await expect(read(path)).rejects.toThrow('input')
        await expect(read(path, {})).rejects.toThrow('input')
      }
    }
    await expect(aries('/v1/stocks/aggs', {})).rejects.toThrow('input')
    await expect(pub('/userapigateway/trading/account', {})).rejects.toThrow('input')
    expect(send).not.toHaveBeenCalled()
  })
  it('rejects accounts without an eligible brokerage ID and does not send a second request', async () => {
    for (const item of [
      { accountType: 'OTHER', accountId: 'one' },
      { accountType: 'BROKERAGE', accountId: '../two' },
    ]) {
      const read = vi.fn(async () => ({ accounts: [item] }))
      await expect(publicFeed(read)).rejects.toThrow('account')
      expect(read).toHaveBeenCalledOnce()
    }
  })
  it('keeps valid symbols when a quote batch contains an unsupported ticker and never trusts list order', async () => {
    const api = await publicFeed(async (path, body) => {
      if (path.endsWith('/account'))
        return { accounts: [{ accountType: 'BROKERAGE', accountId: 'example' }] }
      const rows = body?.instruments as { symbol: string; type: string }[]
      if (rows.some((r) => r.symbol === 'BAD')) throw new FeedError('unsupported')
      return {
        quotes: [...rows.reverse(), { symbol: 'EXTRA', type: 'EQUITY' }].map((instrument) => ({
          instrument,
          outcome: 'SUCCESS',
          last: '99',
          bid: 104,
          ask: 95,
          bidTimestamp: 'invalid',
          volume: -1,
        })),
      }
    })
    const result = await api.quotes(['NVDA', 'BAD', 'SPY', 'SPX'])
    expect(result.map((r) => r.symbol).sort()).toEqual(['NVDA', 'SPX', 'SPY'])
    expect(result[0]).toMatchObject({ last: 99, bid: null, ask: null, bidTime: null, volume: null })
  })
  it('merges Public trading sessions, uses regular prices for overlaps and refuses a mismatched chart', async () => {
    const bar = (hhmm: string, close: string) => ({
      timestamp: '2026-03-09T' + hhmm + ':00Z',
      open: '10',
      high: '14',
      low: '9',
      close,
      volume: 2,
    })
    const api = await publicFeed(async (path) => {
      if (path.endsWith('/account'))
        return { accounts: [{ accountType: 'BROKERAGE', accountId: 'example' }] }
      expect(path).toContain('/DAY/FIVE_MINUTES?tradingSessionToggle=REGULAR_AND_EXTENDED_HOURS')
      return {
        symbol: 'NVDA',
        period: 'DAY',
        preMarket: { bars: [bar('07:55', '10'), bar('13:25', '10'), bar('13:30', '11')] },
        regularMarket: { bars: [bar('13:30', '12'), bar('13:35', '15')] },
        afterMarket: { bars: [bar('20:05', '13')] },
      }
    })
    expect((await api.bars('NVDA', '5m', 'extended')).map((b) => b.close)).toEqual([10, 12, 13])
    await expect(api.bars('SPY', '5m', 'extended')).rejects.toThrow('invalid')
  })
  it('keeps real observation times and falls back to permitted Aries details without fabricating a quote clock', async () => {
    const feed = ariesFeed(async (path) => {
      if (path.includes('snapshot')) throw new FeedError('denied')
      return {
        data: [
          {
            symbol: 'SPY',
            lastPrice: 100,
            bidPrice: 99,
            askPrice: 101,
            tradeTimestamp: 1712345678900000000,
            quoteTimestamp: 'invalid',
            totalVolume: 34,
          },
          { symbol: 'EXTRA', lastPrice: 99 },
        ],
      }
    })
    const rows = await feed.quotes(['SPY'])
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      symbol: 'SPY',
      last: 100,
      lastTime: 1712345678,
      bid: 99,
      bidTime: null,
      askTime: null,
    })
    expect(seconds(Date.now() + 90000)).toBeNull()
    expect(indexSeconds('3/9/2026', '09:30:00 AM', -4)).toBe(Date.parse('2026-03-09T13:30Z') / 1000)
  })
  it('aggregates Aries candles at the Eastern market open over DST and excludes invalid or pre-market rows', () => {
    const rows = [
      '2026-03-06T14:30Z',
      '2026-03-06T15:00Z',
      '2026-03-09T13:00Z',
      '2026-03-09T13:30Z',
      '2026-03-09T14:00Z',
    ].map((d, i) => ({ t: Date.parse(d), o: 10 + i, l: 10 + i, h: 12 + i, c: 11 + i, v: 100 }))
    const bars = aggregates({ ticker: 'SPY', results: rows.reverse() }, 'SPY', '1h', 'regular')
    expect(bars).toEqual([
      {
        time: Date.parse('2026-03-06T14:30Z') / 1000,
        open: 10,
        low: 10,
        high: 13,
        close: 12,
        volume: 200,
      },
      {
        time: Date.parse('2026-03-09T13:30Z') / 1000,
        open: 13,
        low: 13,
        high: 16,
        close: 15,
        volume: 200,
      },
    ])
    expect(() => previousSession('SPY', [])).toThrow('unavailable')
  })
  it('only follows validated Aries pagination cursors and matches the contract, expiry and strike', async () => {
    const page = 'https://api.aries.com/v1/options/snapshot/chain/SPY?next=test'
    const expiry = '2030-01-18'
    const row = {
      details: {
        ticker: 'O:SPY300118C00100000',
        expirationDate: expiry,
        strikePrice: 100,
        contractType: 'call',
        sharesPerContract: 100,
      },
      lastQuote: { bid: 1, ask: 2 },
    }
    const read = vi
      .fn<RequestMarket>()
      .mockResolvedValueOnce({ results: [row], nextUrl: page })
      .mockResolvedValueOnce({ results: [row] })
    const data = await ariesFeed(read).chain('SPY', expiry)
    expect(read.mock.calls[1][0]).toMatch(/^\/v1\/options\/snapshot\/chain\/SPY\?.*next=test$/)
    expect(data).toHaveLength(1)
    expect(data[0]).toMatchObject({ symbol: 'SPY300118C00100000', multiplier: 100, strike: 100, ask: 2 })
    expect(option('aries', row, 'MSFT', expiry)).toBeUndefined()
    expect(option('aries', row, 'SPY', '2030-01-19')).toBeUndefined()
    expect(
      option('aries', { details: { ...row.details, strikePrice: 101 } }, 'SPY', expiry),
    ).toBeUndefined()
    for (const nextUrl of [
      page.replace('api.aries.com', 'example.invalid'),
      page.replace('SPY', 'OTHER'),
      page + '&next=x',
      page + '&expirationDate=2030-01-19',
    ]) {
      const call = vi.fn(async () => ({ results: [], nextUrl }))
      await expect(ariesFeed(call).chain('SPY', expiry)).rejects.toThrow('invalid')
      expect(call).toHaveBeenCalledOnce()
    }
  })
})
