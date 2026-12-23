import { describe, expect, it } from 'vitest'
import {
  daysToExpiry,
  expirationTime,
  expiryPnl,
  modelValue,
  profile,
  scenarioPnl,
  scenarioGreeks,
  type Leg,
  type Right,
  type Scenario,
} from '../src/options/payoff.ts'
import { plotData } from '../src/options/geometry.ts'

function make(type: Right, strike: number, quantity: number, price: number): Leg {
  return {
    type,
    strike,
    price,
    quantity: Math.abs(quantity),
    side: quantity > 0 ? 'buy' : 'sell',
    multiplier: 100,
    assumedMultiplier: false,
    iv: 0.2,
    quotedAt: null,
    symbol: type + '-' + strike,
  }
}

const base: Scenario = { years: 1, ivShift: 0, flatIv: null, rate: 0.05, yieldRate: 0 }

describe('expiry payoff geometry', () => {
  it('detects the cost, break-even and unbounded upside of a call', () => {
    const single = [make('call', 100, 1, 2.5)]
    expect(profile(single)).toEqual({
      outlay: 250,
      maxGain: Infinity,
      maxLoss: 250,
      zeros: [{ start: 102.5, end: 102.5 }],
    })
    expect(expiryPnl(single, 120)).toBe(1750)
    expect(profile([make('call', 100, -3, 2.5)])).toEqual({
      outlay: -750,
      maxGain: 750,
      maxLoss: Infinity,
      zeros: [{ start: 102.5, end: 102.5 }],
    })
  })
  it('limits a put at zero and includes nonstandard sizes', () => {
    const leg = { ...make('put', 100, -2, 1.5), multiplier: 20 }
    expect(profile([leg])).toEqual({
      outlay: -60,
      maxGain: 60,
      maxLoss: 3940,
      zeros: [{ start: 98.5, end: 98.5 }],
    })
    expect(profile([make('put', 1, -1, 2)]).zeros).toEqual([])
  })
  it('handles a call debit spread and put credit spread', () => {
    const calls = [make('call', 90, 1, 7), make('call', 100, -1, 3)]
    expect(profile(calls)).toEqual({
      outlay: 400,
      maxGain: 600,
      maxLoss: 400,
      zeros: [{ start: 94, end: 94 }],
    })
    const puts = [make('put', 90, 1, 3), make('put', 100, -1, 7)]
    expect(profile(puts)).toEqual({
      outlay: -400,
      maxGain: 400,
      maxLoss: 600,
      zeros: [{ start: 96, end: 96 }],
    })
  })
  it('handles asymmetric wings and both crossing points for a short condor', () => {
    const condor = [
      make('put', 85, 1, 1),
      make('put', 95, -1, 3),
      make('call', 105, -1, 3),
      make('call', 110, 1, 1),
    ]
    expect(profile(condor)).toEqual({
      outlay: -400,
      maxGain: 400,
      maxLoss: 600,
      zeros: [
        { start: 91, end: 91 },
        { start: 109, end: 109 },
      ],
    })
  })
  it('uses unequal quantities for tail exposure and finds a zero precisely at a strike', () => {
    const ratio = [make('call', 100, 1, 10), make('call', 105, -2, 2.5)]
    expect(profile(ratio)).toEqual({
      outlay: 500,
      maxGain: 0,
      maxLoss: Infinity,
      zeros: [{ start: 105, end: 105 }],
    })
  })
  it('reports complete zero-payoff intervals without redundant crossing points', () => {
    const flat = [make('call', 100, 1, 4), make('call', 110, -1, 4)]
    expect(profile(flat).zeros).toEqual([{ start: 0, end: 100 }])
    const right = [make('put', 100, 1, 4), make('put', 110, -1, 4)]
    expect(profile(right).zeros).toEqual([{ start: 110, end: Infinity }])
    expect(profile([make('call', 100, 1, 2), make('call', 100, -1, 2)]).zeros).toEqual([
      { start: 0, end: Infinity },
    ])
  })
  it('solves every break-even on a multi-wing payoff and encloses exact vertices in plot samples', () => {
    const strikes = [80, 90, 100, 110, 120]
    const legs = strikes.map((s, i) => make('call', s, [1, -2, 2, -2, 1][i], i === 0 ? 6 : 1))
    const summary = profile(legs)
    expect(summary.zeros.map((x) => x.start)).toEqual([85, 95, 105, 115])
    const data = plotData(legs, 101, summary, base, 1)
    for (const strike of strikes) expect(data.samples.some((sample) => sample.x === strike)).toBe(true)
    for (const root of summary.zeros)
      expect(data.samples.find((q) => q.x === root.start)?.expiry).toBeCloseTo(0)
    expect(data.from).toBeGreaterThanOrEqual(0)
    expect(data.to).toBeGreaterThan(120)
  })
})

describe('modeled risk', () => {
  it('matches standard European call/put reference values, uses correct signed totals, and honors put-call parity', () => {
    const call = modelValue('call', 100, 100, 1, 0.2, 0.05)
    const put = modelValue('put', 100, 100, 1, 0.2, 0.05)
    expect(call).toBeCloseTo(10.45058, 4)
    expect(put).toBeCloseTo(5.57353, 4)
    expect(call - put).toBeCloseTo(100 - 100 * Math.exp(-0.05), 9)
    expect(scenarioPnl([make('put', 100, -2, 1)], 100, base)).toBeCloseTo(-200 * (put - 1), 8)
    const spread =
      modelValue('call', 95, 90, 0.48, 0.28, 0.05, 0.04) -
      modelValue('put', 95, 90, 0.48, 0.28, 0.05, 0.04)
    expect(spread).toBeCloseTo(95 * Math.exp(-0.04 * 0.48) - 90 * Math.exp(-0.05 * 0.48), 9)
  })
  it('handles zero spot, zero time, low IV, dividends and missing values explicitly', () => {
    expect(modelValue('put', 0, 100, 1, 0.2, 0.05)).toBeCloseTo(100 * Math.exp(-0.05))
    expect(modelValue('call', 90, 100, 1, 0, 0.05)).toBe(0)
    expect(modelValue('put', 90, 100, 0, 0.2, 0.05)).toBe(10)
    const legs = [{ ...make('put', 100, 1, 2), iv: null }]
    expect(scenarioPnl(legs, 110, base)).toBeNull()
    expect(scenarioPnl(legs, 110, { ...base, years: 0 })).toBe(-200)
    expect(scenarioPnl(legs, 110, { ...base, flatIv: 0.25 })).toBeCloseTo(
      (modelValue('put', 110, 100, 1, 0.25, 0.05) - 2) * 100,
    )
    const low = scenarioPnl([make('put', 100, 1, 1)], 110, { ...base, ivShift: -0.5 })
    expect(low).toBe(-100)
  })
  it('keeps USD valuations finite across a representative price range and very short maturities', () => {
    for (const volatility of [0, 0.05, 0.45, 3])
      for (const years of [1 / 31536000, 0.03, 1.5]) {
        for (const type of ['call', 'put'] as const)
          for (const spot of [0, 0.001, 50, 100, 400, 60000]) {
            const v = modelValue(type, spot, 100, years, volatility, 0.04, 0.03)
            expect(Number.isFinite(v)).toBe(true)
            expect(v).toBeGreaterThanOrEqual(0)
            expect(v).toBeLessThanOrEqual(type === 'call' ? spot : 100)
          }
      }
  })
})

describe('New York model clock', () => {
  it('sets the assumed close in standard and daylight time', () => {
    expect(expirationTime('2026-12-18')).toBe(Date.parse('2026-12-18T21:00:00Z') / 1000)
    expect(expirationTime('2026-07-17')).toBe(Date.parse('2026-07-17T20:00:00Z') / 1000)
    expect(expirationTime('2026-12-24')).toBe(Date.parse('2026-12-24T18:00:00Z') / 1000)
    expect(expirationTime('2028-07-03')).toBe(Date.parse('2028-07-03T17:00:00Z') / 1000)
    expect(expirationTime('2026-02-30')).toBeNaN()
    expect(expirationTime('')).toBeNaN()
  })
  it('uses Eastern calendar days on both sides of UTC midnight', () => {
    expect(daysToExpiry('2026-12-18', Date.parse('2026-12-18T03:00:00Z') / 1000)).toBe(1)
    expect(daysToExpiry('2026-12-18', Date.parse('2026-12-18T14:00:00Z') / 1000)).toBe(0)
  })
})

describe('modeled sensitivities', () => {
  it('scales Delta, Gamma, daily Theta and percentage-point Vega to a standard contract', () => {
    const call = scenarioGreeks([make('call', 100, 1, 2)], 100, base)!
    expect(call.delta).toBeCloseTo(63.6831, 3)
    expect(call.gamma).toBeCloseTo(1.8762, 3)
    expect(call.vega).toBeCloseTo(37.524, 3)
    expect(call.theta).toBeCloseTo(-1.7573, 3)
    const opposite = scenarioGreeks([make('call', 100, -2, 2)], 100, base)!
    expect(opposite.theta).toBeCloseTo(-2 * call.theta, 8)
    const synthetic = scenarioGreeks([make('call', 100, 1, 2), make('put', 100, -1, 2)], 100, base)!
    expect(synthetic.gamma).toBeCloseTo(0, 8)
    expect(synthetic.vega).toBeCloseTo(0, 8)
    expect(synthetic.delta).toBeCloseTo(100, 8)
  })
  it('does not claim smooth sensitivities for expired or zero-volatility legs', () => {
    const legs = [make('put', 100, 1, 2)]
    expect(scenarioGreeks(legs, 100, { ...base, years: 0 })).toBeNull()
    expect(scenarioGreeks(legs, 100, { ...base, ivShift: -0.2 })).toBeNull()
    expect(scenarioGreeks(legs, 0, base)).toBeNull()
  })
})
