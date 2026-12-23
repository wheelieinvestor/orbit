import { describe, it, expect } from 'vitest'
import { calculate, newStudy } from '../src/charts/indicators.ts'
import { movingAverage, macd } from '../src/charts/studies.ts'
import { study } from '../src/strategy/script.ts'
import { windowed } from '../src/strategy/indicators.ts'

const candles = (xs: number[]) =>
  xs.map((close, i) => ({
    time: 1_760_000_000 + i * 60,
    open: close,
    high: close,
    low: close,
    close,
    volume: 100,
  }))
const solve = (code: string, prices: number[]) => [
  ...study('plot signal = ' + code, candles(prices)).plots[0].values,
]
describe('formula and chart consistency', () => {
  it.each([0.1, 0.007, 30.3, 109.99, 100001.01])(
    'does not trade a flat decimal price of %s against its own average',
    (price) => {
      const history = Array(96).fill(price)
      for (const fn of ['Average', 'ExpAverage', 'WildersAverage', 'WMA']) {
        for (const length of [1, 3, 14, 50]) {
          const expression = fn + '(close,' + length + ')'
          expect(solve(expression, history).slice(length - 1), expression).toEqual(
            Array(history.length - length + 1).fill(price),
          )
          expect(solve('close > ' + expression, history).slice(length - 1), expression).toEqual(
            Array(history.length - length + 1).fill(0),
          )
        }
      }
      expect(solve('LinDev(close,3)', history).slice(2)).toEqual(Array(94).fill(0))
      expect(solve('MACD(12,26,9).Diff', history).slice(33)).toEqual(Array(63).fill(0))
    },
  )
  it('clears incomplete windows at a gap and preserves a recursive average over a flat tail', () => {
    const x = Float64Array.from([8, 12, 16, 0.1, 0.1, 0.1, NaN, 0.1, 0.1, 0.1, 0.2, 0.1])
    for (const kind of ['sma', 'wma', 'ema', 'wildersaverage']) {
      const out = windowed(kind, x, 3)
      if (kind === 'ema' || kind === 'wildersaverage') expect(out[5]).toBeGreaterThan(0.1)
      else expect(out[5]).toBe(0.1)
      expect([...out.slice(6, 10)]).toEqual([NaN, NaN, NaN, 0.1])
    }
    expect(windowed('wma', x, 3)[10]).toBeCloseTo(0.15, 14)
    expect(windowed('sma', x, 3)[10]).toBeCloseTo(0.4 / 3, 14)
  })
  it('keeps chart and formula values aligned through long unchanged bars, small changes and jumps', () => {
    const prices = Array.from({ length: 480 }, (_, i) =>
      i < 100 || i > 335 ? 0.1 : Math.round((44 + Math.sin(i / 7) * 1.76 + i * 0.031) * 100) / 100,
    )
    const bars = candles(prices)
    function compare(code: string, values: number[]) {
      const actual = solve(code, prices)
      expect(actual).toHaveLength(values.length)
      for (const [i, x] of values.entries()) {
        if (Number.isNaN(x)) expect(actual[i]).toBeNaN()
        else expect(actual[i], code + ' at ' + i).toBeCloseTo(x, 8)
      }
    }
    for (const [kind, call] of [
      ['sma', 'Average'],
      ['ema', 'ExpAverage'],
    ] as const) {
      const points = movingAverage(bars, 14, kind)
      compare(
        call + '(close,14)',
        bars.map((b) => points.get(b.time) ?? NaN),
      )
    }
    const spread = macd(bars, 12, 26, 9)
    for (const [key, output] of [
      ['value', 'Value'],
      ['signal', 'Avg'],
      ['diff', 'Diff'],
    ] as const) {
      compare(
        'MACD(12,26,9).' + output,
        bars.map((b) => spread.get(b.time)?.[key] ?? NaN),
      )
    }
    for (const [id, expr] of [
      ['rsi', 'RSI(14)'],
      ['wma', 'WMA(close,14)'],
      ['rma', 'WildersAverage(close,14)'],
      ['hma', 'MovingAverage(AverageType.HULL,close,14)'],
    ] as const) {
      const indicator = calculate(bars, { ...newStudy(id), period: 14 })
      compare(expr, indicator.lines[0].values)
    }
  })
})
