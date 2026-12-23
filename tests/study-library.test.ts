import { expect, it } from 'vitest'
import {
  calculate,
  ids,
  newStudy,
  selections,
  studies,
  type Indicator,
} from '../src/charts/indicators.ts'
import { searchStudies, studyFavorites, studyShortcut } from '../src/charts/studySearch.ts'
import { sessionStarts } from '../src/charts/studies.ts'
import type { Bar } from '../shared/model.ts'

const prices = (values: number[]): Bar[] =>
  values.map((close, i) => ({
    open: close,
    close,
    high: close + 1,
    low: close - 1,
    volume: 100 + i,
    time: Date.UTC(2026, 6, 6 + Math.floor(i / 12), 14, i % 12) / 1000,
  }))
function result(
  id: Indicator,
  bars: Bar[],
  period?: number,
  starts?: ReadonlySet<number>,
  factor?: number,
) {
  const d = newStudy(id)
  return calculate(
    bars,
    { ...d, period: period ?? d.period, factor: factor ?? d.factor },
    starts,
  ).lines.map((l) => l.values)
}

it('derives the opening, current extremes, developing daily average and previous-range levels without future bars', () => {
  const bars = prices([10, 12, 9, 22, 13, 9, 2])
  bars[0].open = 9
  const starts = new Set([bars[0].time, bars[2].time, bars[4].time, bars[6].time])
  expect(result('dailyOpen', bars, 0, starts)[0]).toEqual([9, 9, 9, 9, 13, 13, 2])
  expect(result('dailyHighLow', bars, 0, starts)).toEqual([
    [11, 13, 10, 23, 14, 14, 3],
    [9, 9, 8, 8, 12, 8, 1],
  ])
  expect(result('dailySma', bars, 3, starts)[0]).toEqual([NaN, NaN, NaN, NaN, 47 / 3, 43 / 3, 11])
  const cam = result('camarilla', bars, 0, starts)
  expect(cam).toHaveLength(8)
  expect(cam[0][1]).toBeNaN()
  expect(cam[0][2]).toBeCloseTo(12 + 4.4 / 12)
  expect(cam[7][3]).toBeCloseTo(12 - 4.4 / 2)
  expect(cam[6][4]).toBeCloseTo(22 + (1.1 * 15) / 2)
  expect(result('camarilla', bars)[0][2]).toBeCloseTo(12 + 2.2 / 12)
  for (const id of ['dailyOpen', 'dailyHighLow', 'dailySma'] as const)
    expect(result(id, bars).flat().every(Number.isNaN)).toBe(true)
})

it('rolls trailing windows across even lengths, repeated ties and missing rank variance', () => {
  const x = prices([1, 1, 2, 4, 5, 1, 2])
  expect(result('medianAverage', x, 4)[0]).toEqual([NaN, NaN, NaN, 1.5, 3, 3, 3])
  expect(result('medianAverage', x, 3)[0]).toEqual([NaN, NaN, 1, 2, 4, 4, 2])
  expect(result('spearman', x, 3)[0][2]).toBeCloseTo(Math.sqrt(0.75) * 100)
  expect(result('spearman', prices([5, 4, 3, 2, 1]), 3)[0].at(-1)).toBe(-100)
  expect(result('triangular', prices([1, 2, 9, 4]), 4)[0][3]).toBeCloseTo((1 + 4 + 18 + 4) / 6)
  expect(result('triangular', prices([1, 2, 9]), 3)[0][2]).toBeCloseTo((1 + 4 + 9) / 4)
  const flat = prices(Array(80).fill(0.1))
  expect(result('sigma', flat, 20)[0].at(-1)).toBe(0)
  for (const id of ['spearman', 'correlationTrend', 'percentB', 'cci', 'rSquared'] as const)
    expect(result(id, flat, 20)[0].at(-1), id).toBeNaN()
})

it('matches the expected line projections, directional averages and causal displacements', () => {
  const x = prices(Array.from({ length: 90 }, (_, i) => i + 10))
  const end = (id: Indicator) => result(id, x, 4)[0].at(-1)!
  expect(end('forecast')).toBeCloseTo(100)
  expect(end('forecastOsc')).toBeCloseTo(0)
  expect(end('adxr')).toBeCloseTo(100)
  expect(end('dmiOsc')).toBeCloseTo(50)
  expect(end('aroonOsc')).toBe(100)
  expect(end('correlationTrend')).toBeCloseTo(1)
  expect(end('mass')).toBeCloseTo(25)
  expect(end('chaikinVol')).toBeCloseTo(0)
  expect(end('priceOsc')).toBeCloseTo(7)
  expect(end('smi')).toBeCloseTo(60)
  expect(end('dss')).toBeCloseTo(80)
  expect(end('slowStoch')).toBeCloseTo(80)
  expect(end('acceleration')).toBeCloseTo(0)
  expect(end('momPct')).toBeCloseTo(9900 / 95)
  expect(end('rmi')).toBeCloseTo(100)
  expect(result('emaRibbon', x, 5).map((line) => line.findIndex(Number.isFinite))).toEqual([
    4, 9, 14, 19, 24, 29, 34, 39,
  ])
  const [jaw, teeth, lips] = result('alligator', x)
  expect(jaw[19]).toBeNaN()
  expect([jaw[20], teeth[12], lips[7]]).toEqual([16, 13.5, 12])
  const [upper, mid, lower] = result('envelope', x, 3, undefined, 5)
  expect([upper[2], mid[2], lower[2]]).toEqual([11.55, 11, 10.45])
  const [top, center, bottom] = result('starc', x, 3)
  expect([top[14], center[14], bottom[14]]).toEqual([27, 23, 19])
})

it('uses the prior close in true range, the true midpoint for APTR and a reversible ATR trail', () => {
  const x = prices([10, 11, 13, 11, 8, 11])
  const r = result('tr', x)[0]
  expect(r).toEqual([2, 2, 3, 3, 4, 4])
  expect(result('aptr', x, 2)[0][2]).toBeCloseTo(((20 + 200 / 11) / 2 + 300 / 12.5) / 2)
  expect(result('atrTrail', x, 2, undefined, 1)[0]).toEqual([NaN, 9, 10.5, 10.5, 11.375, 11.375])
  expect(result('atrTrail', prices([10, 11, 13, 11, 8, 12]), 2, undefined, 1)[0].at(-1)).toBeCloseTo(
    7.8125,
  )
  expect(result('mcginley', prices([1, 1, 0, 1, 2, 3]), 3)[0]).toEqual([NaN, NaN, NaN, NaN, NaN, 2])
})

it('seeds both zone oscillator averages on the same comparison and distinguishes equal closes', () => {
  const x = prices([1, 2, 3, 3])
  x[0].volume = 1e6
  const v = result('vzo', x, 2)[0],
    p = result('pzo', x, 2)[0]
  expect(v).toEqual([NaN, NaN, 100, 100])
  expect(p[2]).toBe(100)
  expect(p[3]).toBeCloseTo((100 * 2.5) / 8.5)
  const y = prices([1, 2, 3, 2, 1, 1])
  ;[10, 11, 9, 8, 12, 20].forEach((v, i) => {
    y[i].volume = v
  })
  expect(result('priceVolumeRank', y)[0]).toEqual([NaN, 1, 2, 3, 4, NaN])
  expect(result('vroc', y, 2)[0][2]).toBe(-10)
  expect(result('volumeAvg', y, 2)[1][3]).toBe(8.5)
  expect(result('facilitation', y)[0][0]).toBe(20)
  expect(result('relativeVolumeSd', y, 2)[0][2]).toBe(-1)
})

it('never backfills missing volume and recovers rolling VW MACD only after both windows reseed', () => {
  const x = prices(Array.from({ length: 80 }, (_, i) => 10 + i))
  x.forEach((b) => {
    b.volume = 100
  })
  x[0].volume = null
  expect(result('obv', x)[0].every(Number.isNaN)).toBe(true)
  x[0].volume = 100
  x[36].volume = null
  const [line, signal, diff] = result('vwMacd', x)
  expect(line[25]).toBe(7)
  expect(signal[33]).toBe(7)
  expect(diff[33]).toBe(0)
  expect(line[61]).toBeNaN()
  expect(line[62]).toBe(7)
  expect(signal[69]).toBeNaN()
  expect(diff[70]).toBe(0)
  for (const id of ids.filter((id) => studies[id].volume)) {
    const empty = x.map((b) => ({ ...b, volume: null }))
    expect(result(id, empty, undefined, sessionStarts(empty)).flat().every(Number.isNaN), id).toBe(true)
  }
})

it('preserves every line and default selection on replay across session boundaries and zero or missing volume', () => {
  const x = prices(
    Array.from({ length: 224 }, (_, i) => 120 + Math.cos(i / 2) + Math.sin(i / 7) * 4 + i / 10),
  )
  x.forEach((b, i) => {
    b.open += Math.sin(i)
    b.volume = i === 103 ? null : i % 37 === 0 ? 0 : 1000 + (i % 71)
  })
  const first = x.slice(0, 145)
  const starts = sessionStarts(x),
    earlyStarts = sessionStarts(first)
  for (const id of ids) {
    const selected = newStudy(id)
    expect(selections([selected]), id).toEqual([selected])
    const full = calculate(x, selected, starts)
    expect(
      full.lines.map((l) => l.values.slice(0, first.length)),
      id,
    ).toEqual(result(id, first, undefined, earlyStarts))
    expect(new Set(full.lines.map((l) => l.label)).size, id).toBe(full.lines.length)
    for (const line of full.lines) {
      expect(line.values.length, id).toBe(x.length)
      expect(
        line.values.every((v) => Number.isFinite(v) || Number.isNaN(v)),
        id,
      ).toBe(true)
    }
  }
})

it('resolves common catalog spelling, capitalization, punctuation, aliases, categories and imported favorite IDs', () => {
  for (const [term, id] of [
    ['MovAvgExpRibbon', 'emaRibbon'],
    ['AccelerationDecelerationOsc', 'acceleration'],
    ['HistoricalVolatility', 'realized'],
    ['StochasticSlow', 'slowStoch'],
    ['VolumeWeightedMACD', 'vwMacd'],
    ['DMI_Oscillator', 'dmiOsc'],
    ['LBR_ThreeTenOscillator', 'threeTen'],
    ['Hull Moving Average', 'hma'],
    ['MACD volume', 'vwMacd'],
    ['WilliamsPercentR', 'williams'],
    ['R²', 'rSquared'],
    ['DIPlus', 'adx'],
    ['Momentum', 'qstick'],
    ['VWAP σ', 'vwapBands'],
    ['ADXR', 'adxr'],
  ])
    expect(searchStudies(term), term).toContain(id)
  expect(searchStudies('no such moving average')).toEqual([])
  expect(studyShortcut('MovAvgExponential')).toContain('Exponential MA')
  expect(studyShortcut('Anchored VWAP')).toContain('Draw')
  expect(studyShortcut('VolumeWeightedMACD')).toBe('')
  expect(studyFavorites(['rsi', null, '__proto__', 'rsi', 42, 'bogus'])).toEqual(['rsi'])
  expect(studyFavorites({ rsi: true })).toEqual([])
})
