import { describe, expect, it } from 'vitest'
import { DEMO_TIME, demoChain } from '../src/fixtures/demo.ts'
import { decodeDraft, seriesRows } from '../src/options/chain.ts'
import { decodeSimulation, optionKey, loadSimulation, saveDraft } from '../src/options/draft.ts'
import {
  mixedLabel,
  mixedExample,
  parseShares,
  spotBasis,
  validShares,
  supportsShares,
} from '../src/options/mixedRisk.ts'
import {
  expiryPnl,
  scenarioPnl,
  profile,
  scenarioGreeks,
  type Leg,
  type Scenario,
} from '../src/options/payoff.ts'
import { plotData } from '../src/options/geometry.ts'
import { distribution, payoffOdds } from '../src/options/analysis.ts'
import { sliceTargets } from '../src/options/sliceTargets.ts'

const model: Scenario = { years: 0.25, ivShift: 0, flatIv: null, rate: 0.04, yieldRate: 0.01 }
const shares = { quantity: 100, basis: 100 }
const call: Leg = {
  type: 'call',
  side: 'sell',
  strike: 110,
  price: 3,
  quantity: 1,
  multiplier: 100,
  assumedMultiplier: false,
  symbol: 'XYZ-110C',
  iv: 0.24,
  quotedAt: null,
}
const put: Leg = { ...call, type: 'put', side: 'buy', strike: 95, price: 2, symbol: 'XYZ-95P' }
const date = '2026-12-18'
const row = seriesRows(demoChain('NVDA', date), 'NVDA', date).rows.find((item) => item.strike === 185)!
const key = optionKey('demo', 'XYZ', date)
const empty = { legs: [], shares: null }

describe('same-expiry positions with a stock leg', () => {
  it('a covered call caps above its strike and risks the net cost at zero', () => {
    expect(profile([call], shares)).toEqual({
      outlay: 9700,
      maxGain: 1300,
      maxLoss: 9700,
      zeros: [{ start: 97, end: 97 }],
    })
    for (const x of [0, 95, 100, 110, 125, 1100])
      expect(expiryPnl([call], x, shares)).toBe(100 * (Math.min(x, 110) - 97))
    expect(mixedLabel([call], shares)).toBe('Covered call')
  })
  it('a protective put fixes the downside and preserves higher stock gains', () => {
    expect(profile([put], shares)).toEqual({
      outlay: 10200,
      maxGain: Infinity,
      maxLoss: 700,
      zeros: [{ start: 102, end: 102 }],
    })
    for (const x of [0, 50, 95, 110, 900])
      expect(expiryPnl([put], x, shares)).toBe(100 * (Math.max(x, 95) - 102))
    expect(mixedLabel([put], shares)).toBe('Protective put')
  })
  it('a collar combines both intrinsic payoffs without double-counting shares', () => {
    expect(profile([call, put], shares)).toEqual({
      outlay: 9900,
      maxGain: 1100,
      maxLoss: 400,
      zeros: [{ start: 99, end: 99 }],
    })
    expect(mixedLabel([call, put], shares)).toBe('Shares + options')
    expect(scenarioPnl([call, put], 104, { ...model, years: 0 }, shares)).toBe(500)
  })
  it('partial hedges retain the correct infinite tail, including shorts', () => {
    const partial = { quantity: 50, basis: 100 }
    expect(profile([call], partial)).toEqual({
      outlay: 4700,
      maxGain: 800,
      maxLoss: Infinity,
      zeros: [
        { start: 94, end: 94 },
        { start: 126, end: 126 },
      ],
    })
    expect(mixedLabel([call], partial)).toBe('Shares + options')
    expect(profile([call], { ...shares, quantity: 101 }).maxGain).toBe(Infinity)
    expect(profile([call], { ...shares, quantity: 99 }).maxLoss).toBe(Infinity)
    const short = { ...shares, quantity: -100 }
    expect(profile([put], short).maxLoss).toBe(Infinity)
    expect(profile([{ ...call, side: 'buy' }], short)).toEqual({
      outlay: -9700,
      maxGain: 9700,
      maxLoss: 1300,
      zeros: [{ start: 97, end: 97 }],
    })
  })
  it('keeps nonstandard multipliers explicit and recalculates coverage after quantity changes', () => {
    const small = { ...call, multiplier: 50 }
    expect(profile([small], shares).maxGain).toBe(Infinity)
    const sized = { ...small, quantity: 2 }
    expect(profile([sized], shares)).toEqual(profile([call], shares))
    expect(mixedLabel([sized], shares)).toBe('Shares + options')
    expect(mixedLabel([{ ...call, assumedMultiplier: true }], shares)).toBe('Shares + options')
    expect(profile([{ ...call, quantity: 2 }], shares).maxLoss).toBe(Infinity)
  })
  it('tracks signed delta, entry, and the model shift through every plotted point', () => {
    for (const quantity of [-50, 25, 100]) {
      const hedge = { ...shares, quantity, basis: 106 }
      const base = scenarioGreeks([put], 98, model)!
      const risk = scenarioGreeks([put], 98, model, hedge)!
      expect(risk).toEqual({ ...base, delta: base.delta + quantity })
      const plot = plotData([put], 98, profile([put], hedge), model, 1, hedge)
      expect(plot.samples.some((s) => s.x === 106)).toBe(true)
      for (const { x, expiry, modeled } of plot.samples) {
        expect(expiry).toBeCloseTo(expiryPnl([put], x) + quantity * (x - 106), 8)
        expect(modeled).toBeCloseTo(scenarioPnl([put], x, model)! + quantity * (x - 106), 8)
      }
    }
    const unknown = { ...call, iv: null }
    expect(scenarioPnl([unknown], 110, model, shares)).toBeNull()
    expect(scenarioGreeks([unknown], 110, model, shares)).toBeNull()
    expect(scenarioGreeks([call], 110, { ...model, years: 0 }, shares)).toBeNull()
    expect(scenarioPnl([unknown], 110, { ...model, years: 0 }, shares)).toBe(1300)
  })
  it('integrates gains, losses and zero-width versus flat tails correctly', () => {
    const distributionModel = distribution(103, 0.2, 0.5)!
    const option = payoffOdds([call], distributionModel)!
    const cover = payoffOdds([call], distributionModel, shares)!
    expect(cover.loss).toBeCloseTo(distributionModel.below(97), 8)
    expect(cover.gain).toBeCloseTo(1 - distributionModel.below(97), 8)
    expect(cover.mean - option.mean).toBeCloseTo(300, 8)
    const flat = { ...shares, basis: 113 }
    const result = payoffOdds([call], distributionModel, flat)!
    expect(result.flat).toBeCloseTo(1 - distributionModel.below(110), 8)
    expect(result.gain).toBe(0)
    expect(result.flat + result.loss).toBeCloseTo(1, 10)
    expect(profile([call], flat).zeros).toEqual([{ start: 110, end: Infinity }])
  })
})

describe('share input, preset and document boundaries', () => {
  it('accepts bounded whole long or short shares and four-decimal positive basis', () => {
    expect(parseShares('short', '999999', '0.0001')).toEqual({ quantity: -999999, basis: 0.0001 })
    expect(parseShares('long', '15', '123.4567')).toEqual({ quantity: 15, basis: 123.4567 })
    expect(spotBasis(123.45678)).toBe('123.4568')
    expect(spotBasis(1_000_000)).toBe('')
    expect(spotBasis(null)).toBe('')
    expect(spotBasis(0.00001)).toBe('')
  })
  it('rejects unchecked representations, infinities, zero, or unbounded quantities', () => {
    for (const raw of ['', '0', '-10', '1e4', '1.2', '+1', '1000000', '0x5', '1 2', '27 '])
      expect(parseShares('long', raw, '23')).toBeNull()
    for (const raw of ['', '0', '-1', '1e4', '999999.01', '0.00009', '1,000', 'NaN', 'Infinity'])
      expect(parseShares('short', '12', raw)).toBeNull()
    for (const raw of [
      { quantity: 1.5, basis: 3 },
      { quantity: 2, basis: Infinity },
      { quantity: 0, basis: 100 },
      { basis: '100', quantity: 1 },
      false,
      null,
    ])
      expect(validShares(raw)).toBe(false)
  })
  it('constructs only standard share examples on matching underlyings at available prices', () => {
    expect(mixedExample(row, 'NVDA', 184.72, 'Covered call', DEMO_TIME)).toMatchObject({
      legs: [{ price: row.call!.bid, side: 'sell', type: 'call' }],
      shares: { quantity: 100, basis: 184.72 },
    })
    expect(mixedExample(row, 'NVDA', 184.72, 'Protective put', DEMO_TIME)).toMatchObject({
      legs: [{ price: row.put!.ask, side: 'buy', type: 'put' }],
    })
    for (const patch of [
      { multiplier: null },
      { multiplier: 50 },
      { ask: 0.01 },
      { bid: 0 },
      { bidTime: DEMO_TIME + 8 },
      { underlying: 'CAT' },
    ]) {
      expect(
        mixedExample(
          { ...row, call: { ...row.call!, ...patch } },
          'NVDA',
          184.72,
          'Covered call',
          DEMO_TIME,
        ),
      ).toBeNull()
    }
    expect(mixedExample(row, 'NVDA', null, 'Covered call', DEMO_TIME)).toBeNull()
    expect(supportsShares('SPX')).toBe(false)
    expect(supportsShares('VIX')).toBe(false)
    expect(supportsShares('SPY')).toBe(true)
  })
  it('older option-only readers cannot strip a mixed simulation into paperable legs', () => {
    const mixed = JSON.stringify({ key, contracts: [call], shares })
    expect(decodeDraft(mixed, key)).toEqual([])
    expect(decodeSimulation(mixed, key, 'XYZ')).toEqual({ legs: [call], shares })
    expect(decodeSimulation(mixed, key, 'SPX')).toEqual(empty)
    expect(decodeSimulation(mixed, optionKey('demo', 'CAT', date), 'CAT')).toEqual(empty)
    expect(decodeSimulation(JSON.stringify({ key, legs: [put] }), key, 'XYZ')).toEqual({
      legs: [put],
      shares: null,
    })
    for (const saved of [
      { key, contracts: [put] },
      { key, contracts: [], shares },
      { key, contracts: [call, call], shares },
      { key, legs: [put], shares },
      { key, contracts: [call], shares: { quantity: 0, basis: 3 } },
    ])
      expect(decodeSimulation(JSON.stringify(saved), key, 'XYZ')).toEqual(empty)
    expect(decodeSimulation('{', key, 'XYZ')).toEqual(empty)
  })
  it('clears stock on an option-only replacement or clear, without crossing source or gadget scope', () => {
    saveDraft(key, [call], shares)
    expect(loadSimulation(key, 'XYZ')).toEqual({ legs: [call], shares })
    expect(loadSimulation(optionKey('gadget.demo', 'XYZ', date), 'XYZ')).toEqual(empty)
    expect(loadSimulation(optionKey('aries', 'XYZ', date), 'XYZ')).toEqual(empty)
    saveDraft(key, [put])
    expect(loadSimulation(key, 'XYZ')).toEqual({ legs: [put], shares: null })
    saveDraft(key, [call], shares)
    saveDraft(key, [])
    expect(loadSimulation(key, 'XYZ')).toEqual(empty)
  })
  it('includes exact finite zero boundaries and custom values even when price is zero', () => {
    const rows = sliceTargets(100, 'breaks', '', [
      { start: 0, end: 100 },
      { start: 112, end: Infinity },
    ])
    expect(rows.rows.map((row) => row.target)).toEqual([0, 100, 112])
    expect(rows.rows[1].label).toBe('Spot · B/E')
    expect(rows.note).toContain('finite endpoints')
    expect(sliceTargets(100, 'breaks', '', []).note).toContain('No breakeven')
    expect(sliceTargets(100, 'custom', '0', []).rows.map((row) => row.target)).toEqual([0, 100])
    expect(sliceTargets(100, 'custom', '1e5', []).rows).toEqual([{ label: 'Spot', target: 100 }])
  })
})
