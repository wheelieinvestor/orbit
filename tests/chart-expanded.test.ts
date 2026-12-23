import { expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { volumeProfile } from '../src/charts/volumeProfile.ts'
import { calculate, newStudy, ids, type Indicator } from '../src/charts/indicators.ts'
import { readSettings } from '../src/charts/settings.ts'

const prices = (values: number[]): Bar[] =>
  values.map((close, i) => ({
    close,
    open: close,
    high: close + 1,
    low: close - 1,
    time: i + 1,
    volume: 100,
  }))
const sample = (id: Indicator, bars: Bar[], period?: number, starts?: Set<number>) => {
  const selection = newStudy(id)
  return calculate(bars, { ...selection, period: period ?? selection.period }, starts).lines.map(
    (l) => l.values,
  )
}
it('derives volume rows from exact candle overlaps and locates a contiguous 70% value area', () => {
  const bars = prices([10, 11, 12, 13])
  bars[1].volume = 200
  const profile = volumeProfile(bars, 5)!
  expect(profile.bins).toEqual([50, 150, 150, 100, 50])
  expect(profile.total).toBe(500)
  expect(profile.poc).toBe(1)
  expect([profile.left, profile.right]).toEqual([1, 3])
  expect(volumeProfile(bars.slice(0, 1), 2)?.bins).toEqual([50, 50])
  bars[2].volume = null
  expect(volumeProfile(bars, 5)).toBeNull()
  expect(volumeProfile([{ ...bars[0], high: 10, low: 10 }], 36)?.bins).toEqual([100])
  expect(volumeProfile([{ ...bars[0], volume: 0 }], 36)).toBeNull()
  expect(readSettings({ profile: true, profileRows: 101 })).toMatchObject({
    profile: true,
    profileRows: 36,
  })
})
it('uses only previous-session pivots and fully observed weighted VWAP bands', () => {
  const bars = prices([10, 14, 18, 19, 20, 30])
  bars[1].volume = 300
  bars[3].volume = null
  const starts = new Set([1, 3, 6])
  const [p, r, s] = sample('pivots', bars, undefined, starts)
  expect(p[1]).toBeNaN()
  expect(p[2]).toBeCloseTo((9 + 15 + 14) / 3)
  expect([r[4], s[4]]).toEqual([2 * p[2] - 9, 2 * p[2] - 15])
  expect(sample('pivots', bars)[0][1]).toBe(10)
  const [hi, m, lo] = sample('vwapBands', bars, undefined, starts)
  expect(m).toEqual([10, 13, 18, NaN, NaN, 30])
  expect(hi[1]).toBeCloseTo(13 + 2 * Math.sqrt(3))
  expect(lo[1]).toBeCloseTo(13 - 2 * Math.sqrt(3))
  expect(sample('vwapBands', bars)[0].every(Number.isNaN)).toBe(true)
})
it('shifts Ichimoku cloud by 26 historical bars, clamps SAR and resets on reversal', () => {
  const x = prices(Array.from({ length: 80 }, (_, i) => i + 10))
  const [fast, base, a, b] = sample('ichimoku', x)
  expect(fast[8]).toBe(14)
  expect(base[25]).toBe(22.5)
  expect(a[50]).toBeNaN()
  expect(a[51]).toBe((31 + 22.5) / 2)
  expect(b[76]).toBeNaN()
  expect(b[77]).toBe(35.5)
  expect(sample('sar', prices([10, 12, 14, 8]))[0]).toEqual([NaN, 9, 9, 15])
})
it('computes direction, regression and volatility with known units', () => {
  const x = prices([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21])
  const value = (id: Indicator) => sample(id, x, 3)[0].at(-1)!
  expect(value('slope')).toBeCloseTo(1)
  expect(value('rSquared')).toBeCloseTo(1)
  expect(value('tsi')).toBeCloseTo(100)
  expect(value('aroon')).toBe(100)
  expect(value('cmo')).toBeCloseTo(100)
  expect(value('ultimate')).toBeCloseTo(50)
  expect(value('efficiency')).toBeCloseTo(1)
  expect(value('ulcer')).toBeCloseTo(0)
  expect(value('donWidth')).toBeCloseTo(20)
  expect(value('squeeze')).toBeCloseTo(Math.sqrt(2 / 3) - 1.5)
  expect(sample('realized', prices([2, 4, 8, 16, 32]), 3)[0][4]).toBeCloseTo(0)
})
it('distinguishes volume increase from decrease and propagates missing input', () => {
  const bars = prices([10, 11, 12, 14])
  bars[1].volume = 200
  const [p, n] = sample('pvi', bars)
  expect(p).toEqual([1000, 1100, 1100, 1100])
  expect(n[2]).toBeCloseTo((1000 * 12) / 11)
  expect(sample('pvt', bars)[0][1]).toBeCloseTo(20)
  expect(sample('force', bars, 2)[0][2]).toBeCloseTo(150)
  bars[1].volume = null
  expect(sample('pvt', bars)[0][3]).toBeNaN()
  expect(sample('pvi', bars)[0][3]).toBeNaN()
})
it('renders a result from every study on populated sessions and avoids infinities on flat bars', () => {
  const x = prices(Array.from({ length: 180 }, (_, i) => 100 + Math.sin(i) + 0.05 * i))
  x.forEach((b, i) => (b.volume = 10 + i))
  const flat = prices(Array(130).fill(10)).map((b) => ({ ...b, low: 10, high: 10, volume: 0 }))
  const starts = new Set([1, 60, 120])
  for (const id of ids) {
    const all = sample(id, x, undefined, starts)
    expect(
      all.some((line) => line.some(Number.isFinite)),
      id,
    ).toBe(true)
    for (const values of sample(id, flat, undefined, starts))
      expect(
        values.every((n) => Number.isFinite(n) || Number.isNaN(n)),
        id,
      ).toBe(true)
  }
})
