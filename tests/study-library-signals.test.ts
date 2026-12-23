import { expect, it } from 'vitest'
import {
  calculate,
  ids,
  newStudy,
  selections,
  studies,
  type Indicator,
} from '../src/charts/indicators.ts'
import { macd, movingAverage, sessionStarts } from '../src/charts/studies.ts'
import { mean, weighted } from '../src/charts/indicatorMath.ts'
import { searchStudies } from '../src/charts/studySearch.ts'
import type { Bar } from '../shared/model.ts'

const prices = (values: number[]): Bar[] =>
  values.map((close, i) => ({
    open: close,
    close,
    high: close + 1,
    low: close - 1,
    volume: 100,
    time: 1704205800 + i * 60,
  }))
function sample(id: Indicator, bars: Bar[], period?: number, factor?: number) {
  const d = newStudy(id)
  return calculate(
    bars,
    { ...d, period: period ?? d.period, factor: factor ?? d.factor },
    sessionStarts(bars),
  ).lines.map((line) => line.values)
}
const priceWave = prices(
  Array.from({ length: 250 }, (_, i) => 150 + Math.sin(i * 0.35) * 3 + Math.cos(i * 0.11)),
)
const last = (id: Indicator, bars: Bar[], n?: number, m?: number) => sample(id, bars, n, m)[0].at(-1)!

it('keeps constant decimal prices neutral and responds immediately to change without restarting a recursive average', () => {
  const flat = prices(Array(190).fill(0.1))
  for (const method of ['sma', 'ema'] as const)
    expect([...movingAverage(flat, 6, method).values()].at(-1)).toBe(0.1)
  for (const id of ['stiffness', 'maDiff', 'hannDiff', 'macdHist', 'slope'] as const)
    expect(last(id, flat), id).toBe(0)
  for (const id of ['slowRsi', 'slowVsi'] as const) expect(last(id, flat), id).toBe(50)
  const x = [0.1, 0.1, 0.1, 0.4, 0.1, 0.1, 0.1, 0.4]
  const sma = mean(x, 3),
    ema = mean(x, 3, 0.5),
    wma = weighted(x, 3)
  expect(sma[3]).toBeCloseTo(0.2)
  expect(ema[3]).toBeCloseTo(0.25)
  expect(wma[3]).toBeCloseTo(0.25)
  expect(sma[6]).toBe(0.1)
  expect(ema[6]).toBeCloseTo(0.11875)
  expect(wma[6]).toBe(0.1)
  expect(sma[7]).toBeCloseTo(0.2)
  expect(ema[7]).toBeCloseTo(0.259375)
  expect(wma[7]).toBeCloseTo(0.25)
  expect(Array.from(movingAverage(prices(x), 3, 'ema').values())).toEqual(ema.slice(2))
  expect(mean([0.1, 0.1, NaN, 0.1, 0.1, 0.1], 3)).toEqual([NaN, NaN, NaN, NaN, NaN, 0.1])
})

it('requires two valid values, treats equality as a boundary and never duplicates a crossing', () => {
  const bars = prices([10, 10, 10, 12, 10, 12, 9, 10, 10])
  expect(sample('momentumCross', bars, 2)[0]).toEqual([NaN, NaN, NaN, 1, 0, 0, -1, 0, 1])
  expect(sample('rocCross', prices([0, 2, 1, 3, 2, 1]), 2)[0]).toEqual([NaN, NaN, NaN, NaN, 0, -1])
  const x = prices([10, 10, 10, 12, 12, 12, 7, 7, 7, 10])
  expect(sample('priceCross', x, 2)[0]).toEqual([NaN, NaN, 0, 1, 0, 0, -1, 0, 0, 1])
  expect(sample('maCross', x, 2, 3)[0]).toEqual([NaN, NaN, NaN, 1, 0, 0, -1, 0, 0, 1])
  const bb = sample('bandsCross', prices([10, 10, 12, 10, 8, 10]), 3, 1)[0]
  expect(bb).toEqual([NaN, NaN, NaN, -1, 0, 1])
  const m = prices([10, 11, 12, 13, 14, 13, 12, 14, 13])
  m[3].volume = null
  expect(sample('mfiCross', m, 2)[0].slice(3, 6)).toEqual([NaN, NaN, NaN])
})

it('uses the exact chart EMA, signal and histogram for all MACD variants, including post-warmup zero crosses', () => {
  const builtIn = macd(priceWave, 12, 26, 9)
  const [line, signal] = sample('macdLines', priceWave)
  const [hist] = sample('macdHist', priceWave),
    [cross] = sample('macdCross', priceWave)
  const points = priceWave.map((b) => builtIn.get(b.time))
  expect(line).toEqual(points.map((p) => p?.value ?? NaN))
  expect(signal).toEqual(points.map((p) => p?.signal ?? NaN))
  expect(hist).toEqual(points.map((p) => p?.diff ?? NaN))
  expect(cross.findIndex(Number.isFinite)).toBe(34)
  expect(cross.filter((v) => v === 1).length).toBeGreaterThan(4)
  expect(cross.filter((v) => v === -1).length).toBeGreaterThan(4)
  for (let i = 34; i < hist.length; i++) {
    expect(cross[i]).toBe(hist[i] > 0 && hist[i - 1] <= 0 ? 1 : hist[i] < 0 && hist[i - 1] >= 0 ? -1 : 0)
  }
})

it('solves MACD and RSI prices from prior state and reproduces targets when inserted as the current close', () => {
  const before = priceWave.slice(0, 80)
  const current = before.concat(prices([1]))
  const replaced = (value: number) => before.concat([{ ...current.at(-1)!, close: value }])
  const pricesNeeded = sample('reverseMacd', current).map((v) => v.at(-1)!)
  const prior = sample('macdLines', before)[0].at(-1)!
  expect(last('macdLines', replaced(pricesNeeded[0]))).toBeCloseTo(prior, 10)
  expect(last('macdLines', replaced(pricesNeeded[1]))).toBeCloseTo(0, 10)
  expect(last('macdHist', replaced(pricesNeeded[2]))).toBeCloseTo(0, 10)
  expect(last('reverseMacd', replaced(300))).toBe(pricesNeeded[0])
  for (const level of [20, 50, 80]) {
    const price = last('reverseRsi', current, 14, level)
    expect(last('rsi', replaced(price))).toBeCloseTo(level, 9)
    expect(last('reverseRsi', replaced(300), 14, level)).toBe(price)
  }
  expect(last('reverseRsi', prices([5, 5, 5, 5, 5]), 3, 70)).toBeNaN()
  expect(last('reverseRsi', prices([5, 5, 5, 5, 5]), 3, 50)).toBe(5)
})

it('preserves paired lengths across import and rejects fractional, reversed or dangerous settings', () => {
  const pair = { ...newStudy('emaPair'), period: 50, factor: 200 }
  expect(selections([pair])).toEqual([pair])
  for (const factor of [NaN, 0, 49, 50, 50.5, 501]) expect(selections([{ ...pair, factor }])).toEqual([])
  for (const id of ['rsiCross', 'reverseRsi', 'adxCross'] as const) {
    expect(selections([{ ...newStudy(id), factor: 100 }])).toEqual([])
  }
  expect(selections([{ ...newStudy('rsiCross'), factor: 50 }])).toEqual([])
  expect(selections([{ ...newStudy('fullStoch'), factor: 1 }])).toHaveLength(1)
  expect(selections([{ ...newStudy('bb'), factor: 50 }])).toEqual([])
})

it('separates positive %R, Williams, full, fast and slow smoothing and keeps an undefined range empty', () => {
  const bars = prices([2, 3, 4, 5, 6, 7, 8])
  expect(last('percentR', bars, 3)).toBe(75)
  expect(last('williams', bars, 3)).toBe(-25)
  expect(sample('fullStoch', bars, 3, 1)).toEqual(sample('stoch', bars, 3))
  expect(sample('fullStoch', bars, 3, 3)).toEqual(sample('slowStoch', bars, 3))
  expect(last('stochDiff', bars, 3, 3)).toBe(0)
  const flat = prices(Array(80).fill(10)).map((b) => ({ ...b, high: 10, low: 10 }))
  expect(last('stochMacd', flat)).toBeNaN()
  expect(last('rangeVolume', flat)).toBeNaN()
  expect(last('gapMomentum', flat)).toBeNaN()
  for (const [key, id] of [
    ['MovAvgBands', 'averageBands'],
    ['MovingAvgCrossover', 'maCross'],
    ['ChaikinOsc', 'bodyChaikin'],
    ['FIR_Hann', 'hann'],
    ['StochasticFullDiff', 'stochDiff'],
    ['AccumDistPrVol', 'pressureVolume'],
    ['SlowVSI', 'slowVsi'],
  ])
    expect(searchStudies(key)).toContain(id)
})

it('tracks the last tied extreme, forward-only shifts, filtered candles and least-squares residual width', () => {
  const bars = prices([1, 8, 4, 4, 6, 1])
  bars[2].high = 9
  expect(sample('highestClose', bars, 3)[0]).toEqual([NaN, NaN, 4, 4, 4, 6])
  expect(sample('lowestClose', bars, 3)[0]).toEqual([NaN, NaN, 1, 4, 4, 1])
  expect(sample('displacedClose', bars, 2)[0]).toEqual([NaN, NaN, 1, 8, 4, 4])
  expect(sample('displacedSma', bars, 3, 2)[0][4]).toBeCloseTo(13 / 3)
  expect(sample('displacedEma', bars, 3, 2)[0][5]).toBeCloseTo((13 / 3 + 4) / 2)
  expect(sample('legacyEma', bars, 3)[0].slice(0, 3)).toEqual([1, 4.5, 4.25])
  expect(last('hann', prices([2, 10, 2]), 3)).toBeCloseTo(6)
  expect(last('hamming', prices([2, 10, 2]), 3)).toBeCloseTo(2 + 8 / (1 + 2 * Math.sin(Math.PI / 18)))
  expect(last('standardError', prices([1, 4, 1]), 3)).toBeCloseTo(Math.sqrt(2))
  expect(last('standardError', prices([1e9 + 1, 1e9 + 4, 1e9 + 1]), 3)).toBeCloseTo(Math.sqrt(2))
  expect(sample('errorBands', prices([1, 2, 3, 4, 5, 6]), 3).map((v) => v.at(-1))).toEqual([5, 5, 5])
  expect(last('priceAction', [{ ...bars[1], open: 7, low: 6 }])).toBe(1)
})

it('keeps candle body pressure distinct from close-location flow and resumes only complete rolling measurements', () => {
  const bars = prices([10, 11, 11, 10, 12, 11, 12, 13, 15, 16, 17, 16, 17, 18])
  bars.forEach((b) => {
    b.open = b.close - 1
  })
  expect(sample('pressureVolume', bars)[0].slice(0, 3)).toEqual([50, 100, 150])
  expect(last('ad', bars)).toBe(0)
  expect(last('bodyChaikin', bars)).toBeCloseTo(175)
  expect(last('chaikin', bars)).toBe(0)
  expect(sample('moneyFlow', bars)[0].slice(0, 4)).toEqual([0, 1100, 1100, 100])
  expect(sample('tradeVolume', bars)[0].slice(0, 4)).toEqual([0, 100, 200, 100])
  expect(sample('rangeVolume', bars)[0][4]).toBe(100 / 3)
  expect(sample('slowVsi', prices([1, 2, 3, 4, 5]), 2, 2)[0].at(-1)).toBe(100)
  expect(sample('slowRsi', prices([5, 4, 3, 2, 1]), 2, 2)[0].at(-1)).toBe(0)
  const v = prices(Array.from({ length: 55 }, (_, i) => 100 + i))
  expect(last('vpn', v, 10)).toBe(100)
  v[40].volume = null
  expect(sample('vpn', v, 10)[0].slice(40, 52).every(Number.isNaN)).toBe(true)
  expect(last('vpn', v, 10)).toBe(100)
  bars[7].volume = null
  for (const id of ['pressureVolume', 'modifiedObv', 'moneyFlow', 'tradeVolume', 'bodyChaikin'] as const)
    expect(last(id, bars), id).toBeNaN()
})

it('checks filter, volatility and oscillator responses against simple price paths', () => {
  const linear = prices(Array.from({ length: 90 }, (_, i) => 10 + i))
  expect(sample('ultimateSmoother', linear)[0]).toEqual(linear.map((b) => b.close))
  expect(sample('ultimateBands', linear).map((v) => v.at(-1))).toEqual([99, 99, 99])
  expect(sample('ultimateChannels', linear).map((v) => v.at(-1))).toEqual([101, 99, 97])
  expect(sample('averageBands', linear, 2, 4).map((v) => v.at(-1))).toEqual([98.5, 97.5, 96.5, 98.5])
  expect(sample('averageWidth', linear, 2, 4).map((v) => v.at(-1))).toEqual([2, 2])
  expect(last('maDiff', linear, 2, 4)).toBeCloseTo(100 / 97.5)
  expect(last('returnDeviation', prices([100, 150, 75]), 2, 4)).toBe(100)
  expect(last('modifiedTr', prices([10, 11, 8]))).toBe(4)
  expect(last('hiLoActivator', linear, 5)).toBe(96)
  expect(last('hlVolatility', linear, 4)).toBeCloseTo(500 / 97.5)
  expect(last('sentiment', linear, 5, 10)).toBeCloseTo(100)
  expect(last('ergodic', linear)).toBeCloseTo(0)
  expect(last('stiffness', prices(Array.from({ length: 170 }, (_, i) => 100 + i)))).toBe(100)
  const gap = prices([100, 101, 102, 102, 99])
  gap[1].open = 101
  gap[2].open = 102
  gap[3].open = 101
  gap[4].open = 98
  expect(last('gapMomentum', gap, 4, 1)).toBeCloseTo(2 / 5)
})

it('checks every event for directional values and replay safety before and after gaps', () => {
  const bars = priceWave.map((b, i) => ({ ...b, volume: i === 80 ? null : b.volume }))
  for (const id of ids.filter((id) => studies[id].event)) {
    const line = sample(id, bars)[0]
    expect(
      line.every((x) => Number.isNaN(x) || x === 0 || x === 1 || x === -1),
      id,
    ).toBe(true)
    expect(line[0], id).toBeNaN()
    for (const stop of [5, 26, 38, 81, 98, 210])
      expect(line.slice(0, stop), id).toEqual(sample(id, bars.slice(0, stop))[0])
  }
})
