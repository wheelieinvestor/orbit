import { describe, it, expect } from 'vitest'
import { demoChain } from '../src/fixtures/demo.ts'
import {
  scan,
  scanRows,
  distribution,
  payoffOdds,
  seriesStats,
  wing,
  type Filter,
} from '../src/options/analysis.ts'
import { createLeg } from '../src/options/chain.ts'

const base = demoChain('NVDA', '2026-12-18').find((c) => c.type === 'call' && c.strike === 185)!
const call = { ...base, bid: 1, ask: 1.2, delta: 0.3, iv: 0.4, volume: 200, openInterest: 100 }
const put = { ...call, type: 'put' as const, volume: 96, delta: -0.25, iv: 0.5, openInterest: 1 }
const filter: Filter = {
  type: 'both',
  money: 'any',
  unusual: false,
  limits: {},
  rank: 'volume',
  descending: true,
}
describe('options analysis', () => {
  it('screens both contract sides by moneyness, reported activity, price and absolute delta', () => {
    const rows = scanRows([{ strike: 185, call, put }], 184.7)
    expect(rows[0].spread).toBeCloseTo((100 * 0.2) / 1.1)
    expect(scan(rows, { ...filter, unusual: true }).map((r) => r.contract)).toEqual([call])
    expect(
      scan(rows, {
        ...filter,
        money: 'ITM',
        limits: { minDelta: 0.24, maxDelta: 0.26, minIv: 50, ratio: 90, maxPremium: 1.2 },
      }).map((r) => r.contract),
    ).toEqual([put])
    expect(scan(rows, { ...filter, limits: { spread: 18 } })).toEqual([])
    expect(scan(rows, { ...filter, limits: { fromStrike: 186 } })).toEqual([])
  })
  it('rejects crossed spreads, unknown denominator and missing values in numeric filters', () => {
    const rows = scanRows([{ strike: 185, call: { ...call, bid: 1.3, openInterest: 0 }, put }], null)
    expect(rows[0]).toMatchObject({ mid: null, spread: null, money: null, ratio: null, unusual: false })
    expect(scan(rows, { ...filter, limits: { ratio: 0 } })).toEqual([rows[1]])
    expect(scan(rows, { ...filter, rank: 'ratio', descending: false })).toEqual([rows[1], rows[0]])
  })
  it('interpolates 25 delta wings without extrapolating over missing quotes', () => {
    const a = { strike: 185, call, put }
    const b = { strike: 190, call: { ...call, strike: 190, delta: 0.2, iv: 0.42 } }
    const stats = seriesStats([a, b], 185.2)
    expect(stats.atm).toBe(185)
    expect(stats.iv).toBeCloseTo(0.45)
    expect(stats.skew).toBeCloseTo(9)
    expect(stats.putCall).toBeCloseTo(96 / 400)
    expect(wing([a, { strike: 187.5 }, b], 'call')).toBeNull()
    expect(wing([a], 'call')).toBeNull()
    expect(seriesStats([], null).putCall).toBeNull()
  })
  it('models a normalized distribution over both tails and rejects invalid input', () => {
    const model = distribution(100, 0.2, 1)!
    expect(model.below(model.at(1)) - model.below(model.at(-1))).toBeCloseTo(0.682689, 5)
    expect(model.median).toBeCloseTo(98.01987, 4)
    expect(model.below(Infinity)).toBe(1)
    expect(model.below(0)).toBe(0)
    expect(distribution(100, null, 1)).toBeNull()
    expect(distribution(100, 0.2, -1)).toBeNull()
    expect(distribution(100, Infinity, 1)).toBeNull()
  })
  it('measures expiration profit over exact breakeven intervals, including flat regions', () => {
    const model = distribution(185, 0.4, 1 / 12)!
    const long = createLeg(call, 'buy')!
    const odds = payoffOdds([long], model)!
    expect(odds.loss).toBeCloseTo(model.below(186.2))
    expect(odds.gain + odds.loss).toBeCloseTo(1)
    const spread = payoffOdds([long, { ...long, side: 'sell', strike: 190 }], model)!
    expect(spread.flat).toBeCloseTo(model.below(185))
    expect(spread.loss).toBe(0)
    const flat = payoffOdds([long, { ...long, side: 'sell' }], model)!
    expect(flat.flat).toBeCloseTo(1)
    expect(flat.mean).toBe(0)
    const straddle = payoffOdds([long, createLeg(put, 'buy')!], model)!
    expect(straddle.loss).toBeCloseTo(model.below(187.4) - model.below(182.6))
    expect(payoffOdds([], model)).toBeNull()
  })
})
