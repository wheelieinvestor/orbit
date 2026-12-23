import { expect, it } from 'vitest'
import { calculate, ids, newStudy, selections, type Indicator } from '../src/charts/indicators.ts'
import { readSettings, readDrawings, visibleDrawings } from '../src/charts/settings.ts'
import { fibLevels } from '../src/charts/annotations.ts'
import { replayReducer } from '../src/charts/replay.ts'
import type { Bar } from '../shared/model.ts'

const bars = (closes: number[]): Bar[] =>
  closes.map((close, i) => ({
    time: i + 1,
    open: close,
    close,
    high: close + 1,
    low: close - 1,
    volume: i + 1,
  }))
const results = (id: Indicator, prices: Bar[], period = 3) =>
  calculate(prices, { ...newStudy(id), period }).lines.map((l) => l.values)
it('calculates channel width from population volatility and Wilder true range across gaps', () => {
  const x = bars([1, 2, 3, 10])
  const [top, middle, bottom] = results('bb', x)
  expect(top[1]).toBeNaN()
  expect(middle[2]).toBe(2)
  expect(top[2]).toBeCloseTo(2 + 2 * Math.sqrt(2 / 3))
  expect(bottom[2]).toBeCloseTo(2 - 2 * Math.sqrt(2 / 3))
  expect(results('atr', x)[0].slice(2)).toEqual([2, 4])
  expect(results('dc', x).map((l) => l[3])).toEqual([11, 6, 1])
  expect(results('regression', x)[0][2]).toBeCloseTo(3)
  expect(results('wma', x)[0][2]).toBeCloseTo(14 / 6)
})
it('waits for full oscillators and distinguishes flat, rising and falling prices', () => {
  const up = bars([3, 4, 5, 6, 7, 8]),
    down = bars([8, 7, 6, 5, 4, 3])
  expect(results('rsi', up)[0][2]).toBeNaN()
  expect(results('rsi', up)[0][3]).toBe(100)
  expect(results('rsi', down)[0][3]).toBe(0)
  expect(results('rsi', bars([2, 2, 2, 2]))[0][3]).toBe(50)
  expect(results('stoch', up).map((x) => x[4])).toEqual([75, 75])
  expect(results('adx', up).map((x) => x[5])).toEqual([100, 50, 0])
  expect(results('adx', down).map((x) => x[5])).toEqual([100, 0, 50])
  expect(results('roc', up)[0][3]).toBe(100)
})
it('never replaces unknown volume with zero and reseeds complete windows', () => {
  const x = bars([1, 2, 3, 4, 5, 6, 7, 8])
  x[3].volume = null
  expect(results('vwma', x)[0][2]).toBeCloseTo(14 / 6)
  expect(results('vwma', x)[0][5]).toBeNaN()
  expect(results('vwma', x)[0][6]).toBeCloseTo((25 + 36 + 49) / 18)
  expect(results('obv', x)[0][7]).toBeNaN()
  expect(results('mfi', x)[0][7]).toBe(100)
  expect(results('rvol', x)[0][7]).toBeCloseTo(8 / 7)
})
it('never leaks future bars into any enabled study and never emits infinite values', () => {
  const x = bars(Array.from({ length: 165 }, (_, i) => 50 + Math.sin(i * 0.11) + i * 0.05))
  for (const id of ids) {
    const early = calculate(x.slice(0, 120), newStudy(id))
    const all = calculate(x, newStudy(id))
    expect(early.lines.length, id).toBeGreaterThan(0)
    all.lines.forEach((line, i) => {
      expect(line.values.slice(0, 120), id).toEqual(early.lines[i].values)
      expect(line.values.every((v) => Number.isFinite(v) || Number.isNaN(v))).toBe(true)
      expect(line.values.length).toBe(165)
    })
  }
})
it('validates persisted study selection and drawing anchor direction', () => {
  const selected = [newStudy('rsi'), newStudy('bb')]
  expect(readSettings({ indicators: selected, style: 'bars' })).toMatchObject({
    indicators: selected,
    style: 'bars',
  })
  expect(
    selections([
      ...selected,
      null,
      { id: '__proto__' },
      newStudy('rsi'),
      { id: 'kc', period: 15, factor: NaN },
    ]),
  ).toEqual(selected)
  const shape = { type: 'fib', from: { time: 5, price: 140 }, to: { time: 2, price: 100 } }
  const marks = readDrawings([shape, { ...shape, type: 'trend' }, { ...shape, type: 'toString' }])
  expect(marks).toEqual([shape])
  expect(visibleDrawings(marks, new Set([5]))).toEqual([])
  expect(fibLevels(140, 100, false).find((x) => x.level === 0.5)?.price).toBe(120)
  expect(fibLevels(100, 120, true).find((x) => x.level === 1.618)?.price).toBeCloseTo(132.36)
})
it('keeps playback, seek, step and wrap inside the chosen loop until unlocked', () => {
  const r = replayReducer(null, { type: 'start', scope: 'TEST', bars: bars([1, 2, 3, 4, 5]) })!
  const loop = replayReducer(r, { type: 'loop', from: 2, to: 4 })!
  expect(replayReducer(r, { type: 'loop', from: 3, to: 3 })).toBe(r)
  expect(replayReducer(loop, { type: 'step', by: -10 })?.count).toBe(2)
  expect(replayReducer(loop, { type: 'seek', count: 5 })?.count).toBe(4)
  let state = replayReducer(loop, { type: 'toggle' })!
  for (const count of [3, 4, 2, 3]) {
    state = replayReducer(state, { type: 'tick', snapshot: r.snapshot })!
    expect(state).toMatchObject({ count, running: true })
  }
  expect(replayReducer(state, { type: 'unloop' })).toMatchObject({
    loop: null,
    count: 3,
    running: false,
  })
})
