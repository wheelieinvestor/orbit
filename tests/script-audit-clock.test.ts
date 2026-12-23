import { describe, it, expect } from 'vitest'
import { completedStudyBars, consecutive, type Frame } from '../src/strategy/sessionClock.ts'
import { examples, study } from '../src/strategy/script.ts'
import { makeRule, observeStudy } from '../src/strategy/alertRules.ts'
import { formulaGroup } from '../src/strategy/formulas.ts'
import { scan } from '../src/strategy/scan.ts'
import { initial } from '../src/strategy/backtest.ts'
import { DEMO_TIME, demoBars } from '../src/fixtures/demo.ts'
import type { Interval } from '../shared/model.ts'

const ts = (date: string) => Date.parse(date) / 1000
const bar = (time: string, p = 10) => ({
  time: ts(time),
  open: p,
  high: p,
  low: p,
  close: p,
  volume: 100,
})
const points = ['2026-03-06T14:30Z', '2026-03-09T13:30Z', '2026-03-09T13:35Z', '2026-11-27T17:55Z'].map(
  (d) => bar(d),
)
const values = (expr: string, bars = points, frame: Frame = '5m') => [
  ...study('plot result=' + expr, bars, frame).plots[0].values,
]
describe('Trading calendar expressions', () => {
  it('separates Eastern time from UTC price labels and follows DST, first and last sessions', () => {
    expect(values('GetYYYYMMDD()')).toEqual([20260306, 20260309, 20260309, 20261127])
    expect(values('GetDayOfWeek(GetYYYYMMDD())')).toEqual([5, 1, 1, 5])
    expect(values('GetDayOfMonth(GetYYYYMMDD())')).toEqual([6, 9, 9, 27])
    expect(values('GetDayOfWeek(20260308)')).toEqual([7, 7, 7, 7])
    expect(values('GetMonth()')).toEqual([3, 3, 3, 11])
    expect(values('GetYear()')).toEqual([2026, 2026, 2026, 2026])
    expect(values('GetDay()', [bar('2024-12-31'), bar('2025-01-01')], '1d')).toEqual([366, 1])
    expect(values('GetYYYYMMDD()', [bar('2026-03-10T00:00Z')], '5m')).toEqual([20260309])
    expect(values('GetYYYYMMDD()', [bar('2026-03-10T00:00Z')], '1d')).toEqual([20260310])
    expect(values('DaysFromDate(20260309)').slice(0, 3)).toEqual([-3, 0, 0])
    expect(values('DaysTillDate(20260308)').slice(0, 3)).toEqual([2, -1, -1])
    expect(values('SecondsFromTime(0930)')).toEqual([0, 0, 300, 12300])
    expect(values('SecondsTillTime(1300)')).toEqual([12600, 12600, 12300, 300])
    expect(values('SecondsTillTime(1300)', points, '1d')).toEqual([0, 0, 0, 0])
    expect(values('SecondsFromTime(0930)', points, '1w')).toEqual([0, 0, 0, 0])
    expect(values('GetAggregationPeriod() / AggregationPeriod.MIN', points, 25)).toEqual([
      25, 25, 25, 25,
    ])
    expect(values('GetAggregationPeriod()==AggregationPeriod.FIVE_MIN')).toEqual([1, 1, 1, 1])
  })
  it('correctly handles holidays and shortened sessions without assuming prices exist', () => {
    expect(values('CountTradingDays(20261125,20261127)')[0]).toBe(2)
    expect(values('CountTradingDays(fromDate=20250108,toDate=20250110)')[0]).toBe(2)
    expect(values('CountTradingDays(20260306,20260306)')[0]).toBe(1)
    expect(values('CountTradingDays(20260308,20260308)')[0]).toBe(0)
    for (const expr of [
      'DaysFromDate(20260229)',
      'DaysTillDate(20261232)',
      'RegularTradingEnd(20261225)',
      'RegularTradingStart(20290102)',
      'CountTradingDays(20261301,20260301)',
      'CountTradingDays(20150101,20260301)',
      'CountTradingDays(20260309,20260301)',
    ])
      expect(values(expr)[0], expr).toBeNaN()
    expect(values('RegularTradingStart(GetYYYYMMDD())').slice(0, 2)).toEqual([
      points[0].time * 1000,
      points[1].time * 1000,
    ])
    expect(values('RegularTradingEnd(GetYYYYMMDD())').at(-1)).toBe(ts('2026-11-27T18:00Z') * 1000)
    expect(values('(RegularTradingEnd(GetYYYYMMDD())-GetTime())/60000')).toEqual([390, 390, 385, 5])
    expect([
      ...study('input start=0930;plot s=SecondsFromTime(start)', points, '5m').plots[0].values,
    ]).toEqual([0, 0, 300, 12300])
  })
  it.each([
    'GetYYYYMMDD(1)',
    'RegularTradingEnd()',
    'GetDayOfWeek()',
    'SecondsTillTime(2400)',
    'SecondsFromTime(1260)',
    'SecondsTillTime(-1)',
    'SecondsTillTime(15.5)',
    'SecondsFromTime(close)',
    'CountTradingDays(20250101)',
    'GetLastDay()',
    'AggregationPeriod.unknown',
    'GetAggregationPeriod(high)',
  ])('rejects %s on empty history', (expr) => {
    expect(() => study('plot x=' + expr, [])).toThrow()
  })
  it('sends the effective interval through saved chart formulas, custom quotes and scans', async () => {
    const code = 'plot timeFrame = GetAggregationPeriod() / AggregationPeriod.MIN;'
    const f = { name: 't', id: 'f', code, favorite: false }
    expect(formulaGroup(f, points, 'price', 120)?.lines[0].values[0]).toBe(120)
    const onRow: number[] = []
    await scan(
      ['SPY'],
      { code, settings: initial },
      new AbortController().signal,
      async () => points,
      (r) => onRow.push(r.plot!),
      false,
      0,
      '15m',
    )
    expect(onRow).toEqual([15])
  })
})
describe('Signal freshness', () => {
  it('recognizes completed bars at the response clock across intervals and shortened weeks', () => {
    const completed = (date: string, interval: Interval, at: string) =>
      completedStudyBars([bar(date)], interval, ts(at)).length
    expect(completed('2026-11-27T17:30Z', '1h', '2026-11-27T17:59:59Z')).toBe(0)
    expect(completed('2026-11-27T17:30Z', '1h', '2026-11-27T18:00Z')).toBe(1)
    expect(completed('2026-03-09T13:30Z', '5m', '2026-03-09T13:34Z')).toBe(0)
    expect(completed('2026-03-09T13:30Z', '5m', '2026-03-09T13:35Z')).toBe(1)
    expect(completed('2026-03-09T13:33Z', '5m', '2026-03-09T13:45Z')).toBe(0)
    expect(completed('2026-03-09T21:30Z', '5m', '2026-03-09T21:45Z')).toBe(0)
    expect(completed('2026-11-27', '1d', '2026-11-27T17:59:59Z')).toBe(0)
    expect(completed('2026-11-27', '1d', '2026-11-27T18:00Z')).toBe(1)
    expect(completed('2026-11-26', '1d', '2026-11-27T18:00Z')).toBe(0)
    expect(completed('2026-12-21', '1w', '2026-12-24T17:59:59Z')).toBe(0)
    expect(completed('2026-12-21', '1w', '2026-12-24T18:00Z')).toBe(1)
    expect(completed('2026-12-22', '1w', '2026-12-24T18:00Z')).toBe(0)
    expect(completedStudyBars(points, '5m', NaN)).toEqual([])
  })
  it('requires consecutive market bars and allows an overnight jump only from the actual close', () => {
    const next = (l: string, r: string, interval: Interval) => consecutive(ts(l), ts(r), interval)
    expect(next('2026-03-06T20:55Z', '2026-03-09T13:30Z', '5m')).toBe(true)
    expect(next('2026-03-06T20:50Z', '2026-03-09T13:30Z', '5m')).toBe(false)
    expect(next('2026-03-06T20:55Z', '2026-03-09T13:35Z', '5m')).toBe(false)
    expect(next('2026-03-09T13:31Z', '2026-03-09T13:36Z', '5m')).toBe(false)
    expect(next('2026-11-27T17:30Z', '2026-11-30T14:30Z', '1h')).toBe(true)
    expect(next('2026-11-25', '2026-11-27', '1d')).toBe(true)
    expect(next('2026-11-25', '2026-11-30', '1d')).toBe(false)
    expect(next('2026-11-23', '2026-11-30', '1w')).toBe(true)
    expect(next('2026-11-23', '2026-12-07', '1w')).toBe(false)
  })
  it('does not trigger on absent candles even if the last observed row is adjacent in the response', () => {
    const rule = makeRule(
      {
        code: 'plot p=close;',
        symbol: 'SPY',
        duration: 0,
        repeat: true,
        direction: 'either',
        threshold: 10,
        index: 0,
        interval: '5m',
      },
      [],
      0,
      'a',
    )
    const bars = [bar('2026-03-09T13:30Z', 9), bar('2026-03-09T13:40Z', 11), bar('2026-03-09T13:45Z', 9)]
    const baseline = observeStudy(rule, bars.slice(0, 1), 0).rule
    const gap = observeStudy(baseline, bars.slice(0, 2), 1)
    expect(gap.event).toBeUndefined()
    expect(observeStudy(gap.rule, bars, 2).event?.side).toBe('below')
  })
  it('uses the frozen demo clock, omits still-forming bars and keeps a just-completed minute', () => {
    for (const interval of ['1m', '5m', '15m', '1h', '1d', '1w'] as const) {
      const bars = demoBars('NVDA', interval, 'regular')
      const finished = completedStudyBars(bars, interval, DEMO_TIME)
      expect(finished.length, interval).toBeGreaterThan(2)
      expect(finished.at(-1)!.time, interval).toBeLessThan(DEMO_TIME)
      if (interval === '1m') expect(finished.at(-1)!.time).toBe(DEMO_TIME - 60)
      else expect(finished.length, interval).toBeLessThan(bars.length)
    }
  })
  it('runs every example without inventing values or looking ahead', () => {
    const bars = demoBars('AAPL', '5m', 'regular').slice(-180)
    for (const [name, code] of Object.entries(examples)) {
      const full = study(code, bars, '5m'),
        short = study(code, bars.slice(0, 104), '5m')
      for (const [i, plot] of full.plots.entries()) {
        expect(plot.values.some(Number.isFinite), name).toBe(true)
        expect(short.plots[i].values, name).toEqual(plot.values.slice(0, 104))
      }
    }
  })
})
