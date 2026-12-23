import { describe, it, expect } from 'vitest'
import { pairSeries, pairFill, pairIssue, pairPnl } from '../src/desktop/pairs.ts'
import { demoQuote, DEMO_TIME } from '../src/fixtures/demo.ts'
import type { Bar } from '../shared/model.ts'

const bars = (values: number[]): Bar[] =>
  values.map((close, time) => ({
    time: time + 1,
    open: close,
    close,
    high: close,
    low: close,
    volume: 100,
  }))
const quotes = new Map(['NVDA', 'AAPL'].map((s) => [s, demoQuote(s)!]))
const order = { left: 'NVDA', right: 'AAPL', leftQty: 7, rightQty: 3, direction: 1 as const }
describe('pair history and isolated pair simulation', () => {
  it('aligns on bar time, skips duplicates and avoids false dispersion or correlation', () => {
    const x = bars([100, 110, 90, 120, 140, 135]),
      y = bars([50, 55, 45, 60, 70, 67.5])
    const stats = pairSeries([...x, x[3]].reverse(), y.slice(1), 120)!
    expect(stats.points.map((p) => p.time)).toEqual([2, 3, 5, 6])
    expect(stats.mean).toBe(2)
    expect(stats.z).toBeNull()
    expect(stats.correlation).toBeCloseTo(1)
    expect(pairSeries(x, bars([1, 1, 1, 1, 1, 1]), 4)?.correlation).toBeNull()
    expect(pairSeries(x, [], 4)).toBeNull()
  })
  it('uses opposing sides of both spreads, verifies quantities and rejects unrelated exits', () => {
    const a = pairFill(order, quotes, DEMO_TIME, 'demo')!
    const b = pairFill({ ...order, direction: -1 }, quotes, DEMO_TIME, 'demo')!
    expect(a.leftPrice).toBe(quotes.get('NVDA')!.ask)
    expect(a.rightPrice).toBe(quotes.get('AAPL')!.bid)
    expect(b.rightPrice).toBe(quotes.get('AAPL')!.ask)
    expect(pairPnl(a, b)).toBeLessThan(0)
    expect(pairPnl(a, { ...b, leftQty: 10 })).toBeNull()
    expect(pairPnl(a, a)).toBeNull()
    expect(pairPnl(a, { ...b, leftPrice: a.leftPrice + 1, rightPrice: a.rightPrice - 2 })).toBeCloseTo(
      13,
    )
  })
  it('requires two distinct non-index symbols and usable, current quotes for both', () => {
    for (const invalid of [
      { right: 'NVDA' },
      { right: 'SPX' },
      { leftQty: 0 },
      { rightQty: 1.25 },
      { left: 'BAD?' },
      { right: 'TSLA' },
    ]) {
      expect(pairIssue({ ...order, ...invalid }, quotes, DEMO_TIME, 'demo')).toBeTruthy()
    }
    expect(pairFill(order, quotes, DEMO_TIME + 1, 'demo')).toBeNull()
    expect(pairFill(order, quotes, DEMO_TIME + 20, 'aries')).toBeNull()
    const crossed = new Map(quotes)
    crossed.set('AAPL', { ...quotes.get('AAPL')!, ask: 1 })
    expect(pairFill(order, crossed, DEMO_TIME, 'demo')).toBeNull()
  })
})
