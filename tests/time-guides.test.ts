import { expect, test } from 'vitest'
import { defaultAppearance, readAppearance, rightEdge } from '../src/charts/appearance.ts'
import { timeGuides, barDay } from '../src/charts/timeGuides.ts'
const enabled = { rollover: true, markYears: true, expirationFriday: true, shadeExtended: true }
const bars = (...labels: string[]) =>
  labels.map((s) => ({ open: 2, high: 4, low: 1, close: 3, volume: 20, time: Date.parse(s) / 1000 }))
test('session guides use New York time, daylight changes and shortened days', () => {
  const input = bars(
    '2026-03-06T14:29Z',
    '2026-03-06T14:30Z',
    '2026-03-07T00:35Z',
    '2026-03-09T13:29Z',
    '2026-03-09T13:30Z',
    '2026-03-09T19:59Z',
    '2026-03-09T20:00Z',
    '2026-11-27T17:59Z',
    '2026-11-27T18:00Z',
    '2026-11-27T21:59Z',
    '2026-11-27T22:00Z',
  )
  expect(barDay(input[2].time, true)).toBe('2026-03-06')
  expect(timeGuides(input, 'intraday', defaultAppearance)).toBeNull()
  expect(timeGuides(input, 'intraday', enabled)).toEqual({
    boundaries: [
      { at: 2.5, kind: 'session' },
      { at: 6.5, kind: 'session' },
    ],
    extended: [
      { start: -0.5, end: 0.5 },
      { start: 1.5, end: 3.5 },
      { start: 5.5, end: 6.5 },
      { start: 7.5, end: 9.5 },
    ],
  })
})
test('daily and weekly guides never invent a traded third Friday in a holiday gap', () => {
  const d = bars(
    '2025-12-31',
    '2026-01-02',
    '2026-01-09',
    '2026-01-16',
    '2026-01-23',
    '2026-06-18',
    '2026-06-22',
  )
  const year = { at: 0.5, kind: 'year' }
  expect(timeGuides(d, 'daily', enabled)).toEqual({
    extended: [],
    boundaries: [year, { at: 3, kind: 'friday' }],
  })
  expect(timeGuides(d, 'weekly', enabled)).toEqual({ extended: [], boundaries: [year] })
  expect(
    timeGuides(bars('2026-01-16T11:00Z', '2026-01-16T12:00Z'), 'intraday', enabled)?.boundaries,
  ).toEqual([{ at: 0, kind: 'friday' }])
})
test('separate expansion and margin limits preserve a price while zooming', () => {
  const prefs = readAppearance({ ...enabled, expansion: 1000, upperMargin: 31, lowerMargin: 30 })
  expect(prefs).toMatchObject({ ...enabled, expansion: 1000, upperMargin: null, lowerMargin: 30 })
  for (const span of [3, 30, 300, 1000, 2500])
    expect(rightEdge(100, 1000, span) - span).toBeLessThanOrEqual(98.5)
  expect(readAppearance({ expansion: 1001, rollover: 'true', markYears: 1 })).toEqual(defaultAppearance)
})
