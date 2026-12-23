import { describe, it, expect } from 'vitest'
import { verifyMarketData } from '../src/lib/marketValidation.ts'
import { chartResponse } from '../src/lib/prepareBars.ts'
import type { Bar } from '../shared/model.ts'
describe('market observations entering shared views', () => {
  it('requires a collection for every market list, including empty results', () => {
    for (const kind of ['bars', 'expirations', 'chain', 'quotes'] as const) {
      expect(() => verifyMarketData(kind, { symbols: 'NVDA' }, [])).not.toThrow()
      expect(() => verifyMarketData(kind, { symbols: 'NVDA' }, {})).toThrow()
    }
  })
  it('keeps absent quotes and unknown sizes distinct from duplicated or unrelated tickers', () => {
    const q = { symbol: 'NVDA', last: 120, bid: null, ask: null, bidSize: null, volume: 0 }
    const read = (v: unknown[]) => verifyMarketData('quotes', { symbols: 'NVDA,QQQ' }, v)
    expect(() => read([q])).not.toThrow()
    for (const rows of [
      [null],
      [q, q],
      [{ ...q, symbol: 'SPY' }],
      [{ ...q, last: '120' }],
      [{ ...q, bidTime: 1e20 }],
      [{ ...q, closeDate: '2026-02-30' }],
    ])
      expect(() => read(rows)).toThrow(/quote list/)
  })
  it('keeps bad or duplicate dates out of expiration selectors', () => {
    const read = (v: unknown[]) => verifyMarketData('expirations', { symbol: 'NVDA' }, v)
    expect(() => read(['2026-12-18', '2026-12-24'])).not.toThrow()
    expect(() => read(['2026-02-29'])).toThrow()
    expect(() => read(['2026-12-18', '2026-12-18'])).toThrow()
  })
  it('checks a chain as a single expiration without suppressing ambiguous contracts', () => {
    const s = { symbol: 'NVDA', expiration: '2026-12-18' }
    const c = {
      symbol: 'NVDA261218P00185000',
      underlying: s.symbol,
      expiration: s.expiration,
      type: 'put',
      strike: 185,
      bid: 0,
      ask: null,
    }
    const read = (rows: unknown[]) => verifyMarketData('chain', s, rows)
    expect(() => read([c, { ...c }])).not.toThrow()
    for (const patch of [
      { underlying: 'SPY' },
      { expiration: '2026-12-24' },
      { type: 'stock' },
      { symbol: '' },
      { strike: 0 },
      { delta: '0.6' },
    ])
      expect(() => read([c, { ...c, ...patch }])).toThrow(/option chain/)
    expect(() => read([null])).toThrow(/option chain/)
  })
  it('isolates corrupted bars from chart consumers, keeps valid corrections, and preserves the raw observations for strict scans', () => {
    const c = { time: 100, open: 1, low: 1, high: 3, close: 2, volume: null }
    const raw = [{ ...c, time: 200 }, c, null, { ...c, close: 3 }, { ...c, time: 450, high: 1 }] as Bar[]
    const view = chartResponse({ data: raw, at: 500, source: 'demo' })
    expect(view.data).toEqual([
      { ...c, close: 3 },
      { ...c, time: 200 },
    ])
    expect(raw).toHaveLength(5)
    expect(raw[1].close).toBe(2)
    expect(chartResponse({ ...view, data: [] }).data).toEqual([])
    expect(() => chartResponse({ ...view, data: [null] as unknown as Bar[] })).toThrow(/Chart data/)
  })
})
