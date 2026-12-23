import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import {
  formatTime,
  movingAverage,
  prepareBars,
  sessionStarts,
  sessionVWAP,
} from '../src/charts/studies.ts'

function bar(time: number, close: number, volume: number | null = 1): Bar {
  return { time, open: close, high: close, low: close, close, volume }
}
const unix = (iso: string) => Date.parse(iso) / 1000

describe('Chart preparation', () => {
  it('sorts and applies corrections while discarding impossible bars and timestamps', () => {
    const raw = [
      bar(9, 20),
      bar(2, 4, -1),
      bar(9, 18),
      { ...bar(9, 5), high: 1 },
      bar(1, NaN),
      bar(1.5, 25),
      bar(1_800_000_000_000, 15),
    ]
    expect(prepareBars(raw)).toEqual([bar(2, 4, null), bar(9, 18)])
    expect(raw[1].volume).toBe(-1)
  })
  it('shows Eastern market time across DST and keeps date-only candles on their intended date', () => {
    expect(formatTime(unix('2026-03-06T14:30:00Z'), true)).toContain('09:30 ET')
    expect(formatTime(unix('2026-03-09T13:30:00Z'), true)).toContain('09:30 ET')
    expect(formatTime(unix('2026-03-09T00:00:00Z'), false)).toBe('Mar 9, 2026')
  })
})

describe('Chart studies', () => {
  it('waits for a complete sample, then seeds EMA with the simple mean', () => {
    const prices = [1, 2, 3, 8, 4].map((value, i) => bar(i, value))
    expect([...movingAverage(prices, 3, 'sma')]).toEqual([
      [2, 2],
      [3, 13 / 3],
      [4, 5],
    ])
    expect([...movingAverage(prices, 3, 'ema')]).toEqual([
      [2, 2],
      [3, 5],
      [4, 4.5],
    ])
    expect(movingAverage(prices, 6, 'sma').size).toBe(0)
    expect(() => movingAverage(prices, 0, 'ema')).toThrow(RangeError)
  })
  it('weights typical price, carries through zero volume, resets by ET date, and suppresses incomplete values', () => {
    const a = unix('2026-01-05T23:50:00Z')
    const b = unix('2026-01-06T00:01:00Z')
    const c = unix('2026-01-06T14:30:00Z')
    const bars = [
      bar(a, 2, 0),
      { ...bar(a + 1, 10), high: 16 },
      bar(b, 4, 3),
      bar(b + 1, 4, 0),
      bar(b + 2, 6, null),
      bar(b + 3, 20),
      bar(c, 45),
    ]
    expect([...sessionStarts(bars)]).toEqual([a, c])
    const gaps = new Set<number>()
    expect([...sessionVWAP(bars, gaps)]).toEqual([
      [a + 1, 12],
      [b, 6],
      [b + 1, 6],
      [c, 45],
    ])
    expect([...gaps]).toEqual([b + 1])
  })
})

import {
  defaults,
  readDrawings,
  readSettings,
  visibleDrawings,
  type Drawing,
} from '../src/charts/settings.ts'

describe('Persisted chart controls', () => {
  it('rejects invalid periods and styles without losing valid selections', () => {
    expect(
      readSettings({ style: 'volume', sma: true, smaPeriod: NaN, emaPeriod: 0, volume: 'yes' }),
    ).toEqual({ ...defaults, sma: true })
    expect(readSettings(null)).toEqual(defaults)
  })
  it('does not create phantom bars to display an annotation outside the active interval', () => {
    const price: Drawing = { type: 'price', price: 300 }
    const trend: Drawing = { type: 'trend', from: { time: 8, price: 303 }, to: { time: 10, price: 304 } }
    const drawings = readDrawings([
      price,
      trend,
      null,
      { type: 'trend' },
      { type: 'price', price: -1 },
      { type: 'trend', from: trend.to, to: trend.from },
    ])
    expect(drawings).toEqual([price, trend])
    expect(visibleDrawings(drawings, new Set([10]))).toEqual([price])
    expect(visibleDrawings(drawings, new Set([8, 10]))).toEqual(drawings)
  })
})
