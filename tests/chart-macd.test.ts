import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { barColor, macdColors } from '../src/charts/macdPlot.ts'
import { replayBars, replayReducer } from '../src/charts/replay.ts'
import { defaults, readSettings } from '../src/charts/settings.ts'
import { macd } from '../src/charts/studies.ts'

const series = (closes: number[]): Bar[] =>
  closes.map((close, i) => ({
    time: (i + 1) * 60,
    open: close,
    high: close,
    low: close,
    close,
    volume: null,
  }))

describe('Lower MACD study', () => {
  it('seeds each EMA independently and waits for a full signal window', () => {
    const bars = series([1, 2, 3, 4, 8, 6])
    const points = macd(bars, 2, 3, 2)
    expect([...points.keys()]).toEqual([180, 240, 300, 360])
    expect(points.get(180)).toEqual({ value: 0.5, signal: null, diff: null })
    expect(points.get(240)).toEqual({ value: 0.5, signal: 0.5, diff: 0 })
    expect(points.get(300)?.value).toBeCloseTo(1)
    expect(points.get(300)?.signal).toBeCloseTo(5 / 6)
    expect(points.get(300)?.diff).toBeCloseTo(1 / 6)
    expect(points.get(360)?.value).toBeCloseTo(5 / 12)
    expect(points.get(360)?.signal).toBeCloseTo(5 / 9)
    expect(points.get(360)?.diff).toBeCloseTo(-5 / 36)
  })

  it('keeps a flat market on zero and never reveals replay values early', () => {
    const bars = series([...Array(34).fill(25), 5000])
    const replay = replayReducer(null, { type: 'start', scope: 'A', bars })!
    const step = (count: number) =>
      macd(replayBars(replayReducer(replay, { type: 'seek', count })!), 12, 26, 9)
    expect(step(25).size).toBe(0)
    expect(step(26).get(26 * 60)).toEqual({ value: 0, signal: null, diff: null })
    expect(step(33).get(33 * 60)?.diff).toBeNull()
    expect(step(34).get(34 * 60)).toEqual({ value: 0, signal: 0, diff: 0 })
    expect(step(35).get(35 * 60)?.diff).toBeGreaterThan(0)
    expect(step(34).has(35 * 60)).toBe(false)
  })

  it('distinguishes positive and negative momentum and fades shrinking magnitudes', () => {
    expect(barColor(2, 1)).toBe(macdColors.positive)
    expect(barColor(1, 2)).toBe(macdColors.fadingPositive)
    expect(barColor(-2, -1)).toBe(macdColors.negative)
    expect(barColor(-1, -2)).toBe(macdColors.fadingNegative)
    expect(barColor(-1, 2)).toBe(macdColors.negative)
    expect(barColor(1, -2)).toBe(macdColors.positive)
  })

  it('keeps legacy panes unchanged and rejects invalid persisted settings', () => {
    expect(readSettings({ style: 'area' })).toMatchObject({ style: 'area', macd: false })
    const settings = { macd: true, macdFast: 3, macdSlow: 8, macdSignal: 4 }
    expect(readSettings(settings)).toMatchObject(settings)
    for (const [macdFast, macdSlow, macdSignal] of [
      [5, 5, 3],
      [7, 3, 1],
      [1, 501, 5],
      [1, 2, 0],
      [1, 2, 2.5],
    ]) {
      expect(readSettings({ ...settings, macdFast, macdSlow, macdSignal })).toEqual({
        ...defaults,
        macd: true,
      })
      expect(() => macd([], macdFast, macdSlow, macdSignal)).toThrow(RangeError)
    }
  })
})
