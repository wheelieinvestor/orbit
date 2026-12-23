import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import {
  calculate,
  ids,
  newStudy,
  selections,
  studies,
  type Indicator,
} from '../src/charts/indicators.ts'
import { searchStudies, studyFromSearch } from '../src/charts/studySearch.ts'
import { additionalStudies, type AdditionalId } from '../src/charts/studyExtensions.ts'
import { additionalTitles } from '../src/charts/studyExtensionTitles.ts'

const names = Object.keys(additionalStudies) as AdditionalId[]
const sample = (prices: number[], width = 1): Bar[] =>
  prices.map((close, i) => ({
    time: i + 1,
    open: close,
    high: close + width,
    low: close - width,
    close,
    volume: 100,
  }))
const series = (n: number, f: (i: number) => number) => sample(Array.from({ length: n }, (_, i) => f(i)))
function lines(id: Indicator, bars: Bar[], period?: number, factor?: number) {
  const def = newStudy(id)
  return calculate(bars, { id, period: period ?? def.period, factor: factor ?? def.factor }).lines.map(
    (l) => l.values,
  )
}
const seriesEnd = (id: Indicator, bars: Bar[], period?: number, factor?: number) =>
  lines(id, bars, period, factor)[0].at(-1)!
const trend = series(240, (i) => 10 + i)
const flat = sample(Array(240).fill(0.1), 0)
describe('additional studies and catalog names', () => {
  it('resolves every reference key and uses the selected regression preset without changing another instance', () => {
    expect(new Set(Object.values(additionalTitles))).toEqual(new Set(names))
    for (const [name, id] of Object.entries(additionalTitles)) {
      expect(ids).toContain(id)
      expect(searchStudies(name)).toContain(id)
      expect(selections([newStudy(id)])).toEqual([newStudy(id)])
    }
    expect(searchStudies('AccDist')).toContain('ad')
    expect(searchStudies('AccumulationDistribution')[0]).toBe('rangeCompression')
    expect(searchStudies('Accumulation / distribution')[0]).toBe('ad')
    const half = studyFromSearch('regChannel', 'linear-reg-ch 50')
    expect(half.factor).toBe(50)
    expect(newStudy('regChannel').factor).toBe(100)
    expect(selections([half])).toEqual([half])
    expect(selections([{ ...half, factor: 500.5 }])).toEqual([])
    expect(selections([{ ...half, factor: 0 }])).toEqual([])
  })
  it.each(names)(
    '%s preserves all prefixes, numeric safety and dimensions through invalid volume',
    (id) => {
      const bars = series(200, (i) => 110 + Math.cos(i / 3) * 8 + Math.sin(i / 10) * 4)
      bars[72].volume = null
      const output = lines(id, bars)
      for (const n of [0, 1, 3, 40, 68, 75, 112, 199]) {
        expect(lines(id, bars.slice(0, n))).toEqual(output.map((s) => s.slice(0, n)))
      }
      for (const line of [...lines(id, flat), ...output]) {
        expect(line.every((n) => Number.isFinite(n) || Number.isNaN(n))).toBe(true)
      }
      if (studies[id].period) {
        for (const period of [Infinity, 1, 50.5, 501, NaN])
          expect(lines(id, bars, period).flat().every(Number.isNaN)).toBe(true)
      }
      if (studies[id].volume) {
        const missing = bars.map((b) => ({ ...b, volume: null }))
        expect(lines(id, missing).flat().every(Number.isNaN)).toBe(true)
      }
    },
  )
})
describe('trailing least squares and momentum', () => {
  it('distinguishes peak residual, RMS error and population price spread', () => {
    const x = sample([11, 12, 14])
    const center = 83 / 6
    for (const [id, width] of [
      ['regChannel', 1 / 3],
      ['errorChannel', Math.sqrt(1 / 18)],
      ['devChannel', Math.sqrt(14 / 9)],
    ] as const) {
      const [upper, fit, lower] = lines(id, x, 3, id === 'regChannel' ? 100 : 1)
      expect(upper[1]).toBeNaN()
      expect(fit[2]).toBeCloseTo(center, 11)
      expect(upper[2]).toBeCloseTo(center + width, 11)
      expect(lower[2]).toBeCloseTo(center - width, 11)
    }
    expect(seriesEnd('regChannel', x, 3, 50)).toBeCloseTo(14, 12)
    expect(lines('regChannel', flat).map((s) => s.at(-1))).toEqual([0.1, 0.1, 0.1])
    expect(lines('regDirection', sample([10, 11, 12, 12, 12, 10]), 2)[0]).toEqual([
      NaN,
      NaN,
      1,
      1,
      1,
      -1,
    ])
  })
  it('contains prices between projected wick extremes and leaves a degenerate oscillator empty', () => {
    const x = sample([11, 12, 14])
    expect(lines('projectionBands', x, 3).map((s) => s.at(-1))).toEqual([15, 12.5])
    expect(seriesEnd('projectionOsc', x, 3)).toBeCloseTo(60)
    expect(seriesEnd('projectionOsc', flat)).toBeNaN()
    const wide = series(220, (i) => 1e9 + Math.cos(i / 3) * 0.0003)
    // Translation by a large level must preserve the small fitted width,
    // even when every price in the current window lies below that level.
    const shifted = sample(wide.map((bar) => bar.close - 1e9))
    const original = lines('regChannel', wide, 11)
    const centered = lines('regChannel', shifted, 11)
    expect(original[0].at(-1)!).toBeGreaterThan(original[1].at(-1)!)
    for (let j = 0; j < 3; j++)
      expect(Math.abs(original[j].at(-1)! - 1e9 - centered[j].at(-1)!)).toBeLessThan(2e-7)
    const [top, bottom] = lines('projectionBands', wide, 11)
    for (let i = 10; i < wide.length; i++) {
      expect(top[i]).toBeGreaterThanOrEqual(wide[i].high)
      expect(bottom[i]).toBeLessThanOrEqual(wide[i].low)
    }
  })
  it('applies two causal regressions and independently verifies both derivatives', () => {
    expect(lines('leavitt', trend, 9)[0].findIndex(Number.isFinite)).toBe(10)
    expect(seriesEnd('leavitt', trend, 9)).toBe(251)
    expect(seriesEnd('leavittSlope', trend, 9)).toBe(1)
    expect(seriesEnd('leavittAccel', trend, 9)).toBe(0)
    expect(
      seriesEnd(
        'leavittAccel',
        series(90, (i) => 50 + (i * i) / 100),
        9,
      ),
    ).toBeCloseTo(0.02, 10)
  })
  it('weights high and low deviations separately and then fits the RVI for Inertia', () => {
    const x = sample([10, 12, 10, 14])
    const [r] = lines('relativeVolatility', x, 2, 2)
    expect(r.slice(0, 3)).toEqual([NaN, NaN, 50])
    expect(r[3]).toBeCloseTo(90)
    const y = series(65, (i) => 120 + Math.sin(i / 3) * 7)
    const readings = lines('relativeVolatility', y, 10, 5)[0].slice(-3)
    const [a, b, c] = readings
    expect(seriesEnd('inertia', y, 3, 5)).toBeCloseTo((a + b + c) / 3 + (c - a) / 2, 11)
    expect(seriesEnd('inertia', flat)).toBe(50)
    expect(seriesEnd('relativeVolatility', trend)).toBe(100)
  })
})

describe('adaptive smoothing and price direction', () => {
  it('distinguishes range position, movement imbalance and true range scaling', () => {
    const x = sample([10, 12, 15, 17])
    expect(seriesEnd('adaptiveEma', x, 3, 3)).toBeCloseTo(37 / 3 + (6 / 7) * (17 - 37 / 3), 12)
    const [mean, mid] = lines('midRangeMa', x, 2, 2)
    expect(mean[2]).toBe(13.5)
    expect(mid[2]).toBe(12.25)
    expect(lines('variableMa', sample([10, 12, 14, 16, 14]), 2)[0]).toEqual([NaN, NaN, 13, 15, 15])
    const jump = sample([10, 11, 12, 20])
    expect(seriesEnd('trAdjEma', jump, 3, 0.5)).toBeCloseTo(17.75)
    expect(seriesEnd('trAdjEma', jump, 3, 20)).toBe(20)
    // Two complete three-point windows are needed for distance normalization.
    const move = sample([10, 11, 12, 13, 14, 21])
    expect(lines('linearAdjEma', move, 3, 1)[0]).toEqual([NaN, NaN, NaN, NaN, 13, 21])
    for (const id of ['adaptiveEma', 'variableMa', 'linearAdjEma', 'trAdjEma', 'scaledMa'] as const)
      expect(seriesEnd(id, flat)).toBe(0.1)
  })
  it('normalizes a constant two-bar move before Fisher scaling or smoothing', () => {
    expect(lines('scaledMa', trend, 2)[0].slice(0, 5)).toEqual([NaN, NaN, NaN, 12.5, 14])
    expect(seriesEnd('scaledOsc', trend, 2)).toBeCloseTo(Math.atanh(0.5), 12)
    expect(seriesEnd('scaledOsc', flat)).toBe(0)
    expect(seriesEnd('dynamicMomentum', flat)).toBe(50)
    expect(seriesEnd('dynamicMomentum', trend)).toBe(100)
    expect(
      seriesEnd(
        'dynamicMomentum',
        series(50, (i) => 100 - i),
      ),
    ).toBe(0)
  })
  it('uses signed Euclidean efficiency, RMS percentage bands and multiple RWI lengths', () => {
    expect(seriesEnd('polarEfficiency', trend)).toBeCloseTo(100)
    expect(
      seriesEnd(
        'polarEfficiency',
        series(100, (i) => 200 - i),
      ),
    ).toBeCloseTo(-100)
    expect(seriesEnd('polarEfficiency', flat)).toBe(0)
    const [avg, pos, neg] = lines('rocBands', sample([10, 20, 11, 16]), 2, 2)
    expect(avg[3]).toBeCloseTo(-5)
    expect(pos[3]).toBeCloseTo(Math.sqrt(250))
    expect(neg[3]).toBeCloseTo(-Math.sqrt(250))
    const [up, down] = lines('randomWalk', sample([10, 11, 12]), 3)
    expect(up[2]).toBeCloseTo(4 / (2 * Math.sqrt(3)))
    expect(down[2]).toBeCloseTo(1 / (2 * Math.sqrt(2)))
    expect(seriesEnd('randomWalk', flat)).toBeNaN()
  })
  it('uses the prior candle body, daily high-low tie rule and explicit limit move for Wilder swing studies', () => {
    const x = sample([11, 13, 11])
    x[0].open = 10
    x[1].open = 12
    x[1].low = 11
    const [s] = lines('swingIndex', x)
    expect(s[1]).toBeCloseTo(((50 * 2.75) / 3.25) * 0.3)
    expect(seriesEnd('swingTotal', x)).toBeCloseTo(s[1] + s[2])
    expect(seriesEnd('swingTotal', x, 0, 5)).toBeCloseTo(2 * (s[1] + s[2]))
    expect(seriesEnd('swingIndex', flat)).toBe(0)
  })
})
describe('filters and pressure', () => {
  it('compares non-overlapping rolling ranges with their own lag and leaves missing denominators blank', () => {
    const [range, atr, factor] = lines('rangeCompression', sample([10, 20, 15, 15]), 2, 60)
    expect(range[3]).toBeCloseTo(100 / 6)
    expect(atr[3]).toBeCloseTo((100 * 4.125) / 6.5)
    expect(factor[3]).toBe(60)
    expect(range[2]).toBeNaN()
    expect(seriesEnd('rangeCompression', flat)).toBeNaN()
  })
  it('distinguishes price-only and volume-dependent eligibility at exact thresholds', () => {
    const x = sample([21, 24])
    expect(seriesEnd('adxBreakoutFilter', x, 2)).toBe(1)
    x[0].low = 19.99
    expect(seriesEnd('adxBreakoutFilter', x, 2)).toBe(0)
    expect(seriesEnd('atrSmaFilter', x, 2)).toBe(0)
    x[1].volume = 1_000_000
    expect(seriesEnd('atrSmaFilter', x, 2)).toBe(1)
    x[1].volume = null
    expect(seriesEnd('atrSmaFilter', x, 2)).toBeNaN()
    expect(seriesEnd('adxBreakoutFilter', sample([21, 69]), 2)).toBe(1)
    expect(seriesEnd('adxBreakoutFilter', sample([21, 69.01]), 2)).toBe(0)
    expect(seriesEnd('adxBreakoutFilter', sample([21, 23.99]), 2)).toBe(0)
  })
  it('distinguishes SMA strength levels and latches the 4 percent state until an opposing move', () => {
    expect(seriesEnd('channelFilter', trend.slice(0, 49))).toBeNaN()
    expect(seriesEnd('channelFilter', trend.slice(0, 50))).toBe(2)
    expect(seriesEnd('channelFilter', trend)).toBe(3)
    expect(
      seriesEnd(
        'channelFilter',
        series(240, (i) => 500 - i),
      ),
    ).toBe(-3)
    expect(lines('fourPercent', sample([100, 101, 100, 104, 103, 100, 96, 97]))[0]).toEqual([
      NaN,
      0,
      0,
      1,
      1,
      1,
      -1,
      -1,
    ])
  })
  it('caps gap pressure, honors volume weighting and recovers only after missing volume rolls off', () => {
    const x = sample([10, 11, 7, 12, 13, 14])
    x[1].volume = 300
    x[3].volume = null
    const [v] = lines('moneyFlowOsc', x, 2)
    expect(v[2]).toBeCloseTo((300 * 0.5 - 100) / 400)
    expect(v.slice(3, 6)).toEqual([NaN, NaN, 0.5])
    expect(seriesEnd('moneyFlowOsc', flat)).toBe(0)
    expect(seriesEnd('moneyFlowOsc', sample([10, 25, 45]), 2)).toBe(1)
  })
  it('matches independently seeded Klinger force sums and a lagging signal, then restarts after unknown volume', () => {
    // An uninterrupted rising sequence has DM=2 and CM=2×(i+1).
    const forces = Array.from({ length: 55 }, (_, i) => 10000 * (1 - 2 / (i + 2)))
    const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0)
    const slow = sum(forces) / 55
    const fast = forces.slice(34).reduce((v, x) => v + ((x - v) * 2) / 35, sum(forces.slice(0, 34)) / 34)
    const x = trend.map((b) => ({ ...b }))
    x[70].volume = null
    const [osc, signal] = lines('klinger', x)
    expect(osc[54]).toBeNaN()
    expect(osc[55]).toBeCloseTo(fast - slow, 9)
    expect(signal[67]).toBeCloseTo(sum(osc.slice(55, 68)) / 13, 9)
    const [hist] = lines('klingerDiff', x)
    expect(hist).toEqual(osc.map((v, i) => v - signal[i]))
    expect(hist.slice(70, 137).every(Number.isNaN)).toBe(true)
    expect(hist[137]).toBeGreaterThan(-Infinity)
  })
  it('uses a preceding volume average, a cap, a volatility screen and three-bar smoothing for VFI', () => {
    expect(seriesEnd('volumeFlow', trend, 3)).toBeCloseTo(3)
    expect(seriesEnd('volumeFlow', trend, 3, 0.5)).toBeCloseTo(1.5)
    expect(seriesEnd('volumeFlow', flat, 3)).toBe(0)
    expect(
      seriesEnd(
        'volumeFlow',
        flat.map((b) => ({ ...b, volume: 0 })),
        3,
      ),
    ).toBeNaN()
    const x = trend.map((b) => ({ ...b }))
    x[75].volume = null
    const [v] = lines('volumeFlow', x, 3)
    expect(v.findIndex(Number.isFinite)).toBe(54)
    expect(v.slice(75, 130).every(Number.isNaN)).toBe(true)
    expect(v[130]).toBeCloseTo(3)
  })
})
