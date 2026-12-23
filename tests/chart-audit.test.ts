import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { compareCloses } from '../src/charts/comparison.ts'
import {
  periodsFor,
  buildProfile,
  digitRuns,
  blockChoices,
  profileDigits,
} from '../src/charts/profile.ts'
import { seasonLines, seasonPlot, slotFor, slotLabel } from '../src/charts/seasonality.ts'
import { readDataBox, dataRows } from '../src/charts/dataBox.ts'
import { describeBars, addDescribedStudies } from '../src/charts/describe.ts'
import { newStudy, calculate } from '../src/charts/indicators.ts'
import { defaults } from '../src/charts/settings.ts'

const stamp = (date: string) => Date.parse(date) / 1000
const bar = (date: string | number, close = 100, high = close, low = close): Bar => ({
  time: typeof date === 'string' ? stamp(date) : date,
  open: close,
  high,
  low,
  close,
  volume: null,
})
const anchor = stamp('2026-10-02T13:30:00Z')
const b = (minute: number, low = 100, high = low) => bar(anchor + minute * 60, low, high, low)
describe('one shared zero for percentage price and comparison series', () => {
  const primary = [b(1, 4), b(2, 8), b(3, 12)]
  const other = [b(1, 18), b(2, 12), b(3, 24)]
  it('uses the selected close in each series even for earlier points', () => {
    const points = compareCloses(primary, other, primary[1].time)
    expect(points.get(primary[0].time)).toMatchObject({ scaled: 12, primary: -50, benchmark: 50 })
    expect(points.get(primary[1].time)).toMatchObject({ scaled: 8, primary: 0, benchmark: 0 })
    expect(points.get(primary[2].time)).toMatchObject({ scaled: 16, primary: 50, benchmark: 100 })
  })
  it('never substitutes the nearest bar across holidays, zero prices or future replay data', () => {
    const sparse = [other[0], other[2]]
    expect(compareCloses(primary, sparse, primary[1].time).size).toBe(0)
    expect(compareCloses(primary, [...other, b(2, 0)], primary[1].time).size).toBe(0)
    expect(compareCloses(primary.slice(0, 2), other, primary[2].time).size).toBe(0)
    expect(compareCloses(primary, sparse).get(primary[0].time)?.breakAfter).toBe(true)
  })
})

describe('time price profiles from reported ranges', () => {
  it('unions overlapping ranges within a time block and never fills an unobserved price gap', () => {
    const period = periodsFor([b(0, 1, 2), b(2, 1, 2), b(4, 4, 5), b(6, 4, 5)], 1, 5)[0]
    const p = buildProfile(period, 4, 70)!
    expect(period.groups.map((g) => g.bars.length)).toEqual([3, 1])
    expect(p.rows.map((r) => r.slots)).toEqual([[0], [0], [], [0, 1]])
    expect(p.total).toBe(4)
    expect(p.center).toBe(3)
    expect(p.inside).toBe(3)
  })
  it('limits each profile to the Eastern date or UTC month/year of the source bar', () => {
    const after = bar('2026-10-03T00:30:00Z')
    const start = bar('2026-10-03T13:30:00Z')
    expect(periodsFor([b(0), after, start], 1).map((p) => p.label)).toEqual(['2026-10-02', '2026-10-03'])
    const dates = ['2025-12-29', '2026-01-05', '2026-02-02'].map((s) => bar(s))
    expect(periodsFor(dates, 'day').map((p) => p.label)).toEqual(['2025-12', '2026-01', '2026-02'])
    expect(periodsFor(dates, 'week').map((p) => p.label)).toEqual(['2025', '2026'])
  })
  it('does not split a source bar, preserves missing time slots and cycles colors per ten digits', () => {
    expect(blockChoices(60)).toEqual([60])
    expect(blockChoices(2)).toEqual([2, 10, 30])
    expect(blockChoices('day')).toEqual([])
    const period = periodsFor([b(0), b(9), b(10)], 1, 1)[0]
    expect(digitRuns([0, 1, 2], period.groups, true)).toEqual([
      { color: 0, text: '1        0' },
      { color: 1, text: '1' },
    ])
    expect(digitRuns([0, 1, 2], period.groups, false)).toEqual([
      { color: 0, text: '10' },
      { color: 1, text: '1' },
    ])
    expect(periodsFor([b(0), b(60)], 60, 30)[0].groups).toHaveLength(2)
  })
  it('resolves center ties by proximity to the price midpoint, then lower price', () => {
    const period = periodsFor([b(0, 1, 5)], 1)[0]
    expect(buildProfile(period, 4, 50)).toMatchObject({ center: 1, first: 0, last: 2 })
    expect(buildProfile(period, 5, 100)).toMatchObject({ center: 2, first: 0, last: 4 })
  })
  it('handles a flat day, cents at exact boundaries, invalid data and rejected sizes', () => {
    const flat = periodsFor([b(0, 0.011), b(1, 0.011)], 1)[0]
    expect(buildProfile(flat, 48, 70)).toMatchObject({ center: 0, inside: 2, total: 2, width: 0 })
    const cents = periodsFor([b(0, 1.1), b(1, 1.11), b(2, 1.12)], 1)[0]
    expect(buildProfile(cents, 2, 70)?.rows.map((r) => r.slots)).toEqual([[0], [1, 2]])
    expect(profileDigits(0.0003)).toBe(5)
    expect(buildProfile(flat, 0, 70)).toBeNull()
    expect(buildProfile(flat, 24, 0)).toBeNull()
    expect(buildProfile(periodsFor([b(0, 2, 1)], 1)[0], 24, 70)).toBeNull()
    expect(buildProfile({ label: '', groups: [] }, 24, 70)).toBeNull()
  })
})

describe('calendar and observation aligned seasons', () => {
  const samples = [
    bar('2024-02-28', 100),
    bar('2024-02-29', 150),
    bar('2024-03-01', 200),
    bar('2025-02-28', 50),
    bar('2025-03-01', 75),
  ]
  const years = seasonLines(samples, false)
  it('keeps leap day separate and uses only observed calendar values in an average', () => {
    const plot = seasonPlot(years, [], true, 'calendar', false)!
    expect(plot.mean).toEqual([
      { slot: 58, value: 0, observations: 2 },
      { slot: 59, value: 50, observations: 1 },
      { slot: 60, value: 75, observations: 2 },
    ])
    expect(slotLabel(59, false, 'calendar')).toBe('Feb 29')
    expect(slotLabel(60, false, 'calendar')).toBe('Mar 1')
  })
  it('aligns by actual bar number, reports observed dates, and allows raw prices and excluding the latest year', () => {
    const plot = seasonPlot(years, [], false, 'ordinal', true)!
    expect(plot.series[1].points[1]).toMatchObject({
      slot: 1,
      value: 75,
      source: { time: stamp('2025-03-01') },
    })
    expect(plot.mean[1]).toEqual({ slot: 1, value: 150, observations: 1 })
    expect(seasonPlot(years, [2024], true, 'ordinal', true)?.mean).toHaveLength(0)
    expect(seasonPlot(years, [2024, 2025], false, 'ordinal', false)).toBeNull()
  })
  it('uses ISO week years at December and January boundaries including week 53', () => {
    expect(slotFor(stamp('2025-12-29'), true)).toEqual({ slot: 0, year: 2026 })
    expect(slotFor(stamp('2021-01-01'), true)).toEqual({ slot: 52, year: 2020 })
    expect(slotLabel(52, true, 'calendar')).toBe('Week 53')
  })
  it('discloses a missing percentage basis, plots exact zero prices and imposes no minimum years', () => {
    const early = seasonLines([bar('2026-07-02', 0), bar('2026-07-06', 5)], false)
    expect(seasonPlot(early, [], true, 'calendar', false)).toBeNull()
    expect(seasonPlot(early, [], false, 'ordinal', false)).toMatchObject({
      low: 0,
      high: 5,
      slots: [0, 1],
    })
    expect(seasonPlot(early, [], false, 'calendar', true)?.mean).toHaveLength(0)
  })
})

describe('bar inspection and technical highlights', () => {
  it('reads only valid Data Box coordinates and modes, with no payload persistence', () => {
    expect(readDataBox({ mode: 'Floating', x: 1, y: 0, close: 111 })).toEqual({
      mode: 'Floating',
      x: 1,
      y: 0,
    })
    expect(readDataBox({ mode: 'full', x: -1, y: Infinity })).toEqual(readDataBox(null))
  })
  it('displays raw closes, missing volume and unavailable study warmup without fake zeros', () => {
    const bars = [b(1, 3, 6), b(2, 6, 8)]
    const averages = {
      ema: new Map(),
      sma: new Map(),
      vwap: new Map(),
      macd: new Map(),
      tracks: [],
      breakAfter: new Set<number>(),
      indicators: [calculate(bars, newStudy('rsi'))],
    }
    const info = Object.fromEntries(dataRows(bars, 1, defaults, averages, 3, true))
    expect(info).toMatchObject({
      Open: '6.00',
      High: '8.00',
      Low: '6.00',
      Close: '6.00',
      Volume: '—',
      Change: '3.00 · 100.00%',
      'From 0% bar': '100.00%',
      'RSI 14': '—',
      Signal: '—',
    })
    expect(Object.fromEntries(dataRows(bars, 0, defaults, averages, null, false)).Change).toBe('—')
  })
  it('identifies an actual breakout versus preceding highs, never one still in the future or one that only touches', () => {
    const history = Array.from({ length: 20 }, (_, i) => b(i, 98, 100))
    expect(describeBars(history, []).events).toEqual([])
    const up = describeBars([...history, b(20, 104, 105)], [])
    expect(up.events.map((x) => x.kind)).toEqual(['breakout', 'range', 'rsi'])
    expect(up.series.map((s) => s.id)).not.toContain('rvol')
    expect(describeBars([...history, b(20, 100)], []).events.map((e) => e.kind)).toEqual(['rsi'])
    const down = describeBars([...history, b(20, 95)], [])
    expect(down.events.map((x) => x.kind)).toContain('breakdown')
  })
  it('never fabricates relative volume on a gap or drops a user-selected period', () => {
    const history = Array.from({ length: 20 }, (_, i) => ({ ...b(i), volume: i === 19 ? 10 : 1 }))
    const selection = { ...newStudy('rvol'), period: 5 }
    expect(describeBars(history, [selection]).events.map((e) => e.kind)).toEqual(['volume'])
    expect(describeBars([...history.slice(0, 18), b(18), history[19]], [selection]).events).toEqual([])
    const active = [{ ...selection, hidden: true as const }]
    expect(addDescribedStudies(active, ['rvol', 'dc', 'rvol'])).toEqual([selection, newStudy('dc')])
    expect(active[0].hidden).toBe(true)
    expect(addDescribedStudies([newStudy('atr'), newStudy('rsi'), newStudy('rvol')], ['adx'])).toBeNull()
  })
})
