import { expect, it } from 'vitest'
import {
  aggregateComplete,
  readBucket,
  sessionSegments,
  type Bucket,
} from '../src/charts/aggregation.ts'
import { barClock, matchedBar, overlap } from '../src/charts/chartSync.ts'
import { readSettings } from '../src/charts/settings.ts'
import { readFrame } from '../src/charts/chartSets.ts'

const stamp = (text: string) => Date.parse(text + 'Z') / 1000
const open = stamp('2026-12-17T14:30')
const spec: Bucket = { base: '1m', minutes: 3 }
const series = (time: number, n: number, step = 60) =>
  Array.from({ length: n }, (_, i) => ({
    time: time + i * step,
    open: 100 + i,
    high: 103 + i,
    low: 97 + i,
    close: 101 + i,
    volume: 10 + i,
  }))

it('combines OHLCV with aligned, closed buckets independent of lagging or missing source prints', () => {
  const raw = series(open, 10),
    copy = structuredClone(raw)
  expect(aggregateComplete(raw, spec, 'regular', open + 179)).toEqual([])
  expect(aggregateComplete(raw, spec, 'regular', open + 180)).toEqual([
    { time: open, open: 100, high: 105, low: 97, close: 103, volume: 33 },
  ])
  expect(aggregateComplete(raw.slice(0, 9), spec, 'regular')).toHaveLength(2)
  expect(aggregateComplete(raw, spec, 'regular')).toHaveLength(3)
  expect(aggregateComplete(raw.slice(1), spec, 'regular').map((x) => x.time)).toEqual([
    open + 180,
    open + 360,
  ])
  expect(
    aggregateComplete(
      raw.filter((_, i) => i !== 4),
      spec,
      'regular',
    ).map((x) => x.time),
  ).toEqual([open, open + 360])
  expect(aggregateComplete(raw, spec, 'regular', open + 25 * 60)).toHaveLength(3)
  expect(
    aggregateComplete([raw[0], { ...raw[1], volume: null }, raw[2]], spec, 'regular', open + 180)[0]
      .volume,
  ).toBeNull()
  expect(raw).toEqual(copy)
})
it('resets time aggregation on New York segment boundaries across daylight saving transitions and early closes', () => {
  const before = stamp('2026-03-06T14:30'),
    after = stamp('2026-03-09T13:30')
  const raw = [...series(before, 4), ...series(after, 4)]
  expect(aggregateComplete(raw, spec, 'regular').map((x) => x.time)).toEqual([before, after])
  expect(
    aggregateComplete(series(open - 60, 4), { base: '1m', minutes: 2 }, 'extended').map((x) => x.time),
  ).toEqual([open])
  const early = stamp('2026-11-27T18:00')
  expect(sessionSegments(early, 'extended').map((x) => (x.end - x.start) / 60)).toEqual([330, 210, 240])
  expect(aggregateComplete(series(early - 60, 5), { base: '1m', minutes: 2 }, 'regular')).toEqual([])
  expect(
    aggregateComplete(series(early - 60, 5), { base: '1m', minutes: 2 }, 'extended').map((x) => x.time),
  ).toEqual([early])
  const late = stamp('2026-12-18T00:00')
  expect(aggregateComplete(series(late, 7), spec, 'extended').map((x) => x.time)).toEqual([
    late,
    late + 180,
  ])
  expect(aggregateComplete(series(stamp('2026-12-25T14:30'), 8), spec, 'regular')).toEqual([])
})
it('accepts only integral multiples of a finer loaded interval in settings and favorites', () => {
  for (const value of [
    null,
    { base: '1h', minutes: 120 },
    { base: '1m', minutes: 1 },
    { base: '5m', minutes: 13 },
    { base: '15m', minutes: 10 },
    { base: '1m', minutes: 2.5 },
    { base: '1m', minutes: 241 },
  ]) {
    expect(readBucket(value)).toBeUndefined()
    expect(readSettings({ bucket: value }).bucket).toBeUndefined()
  }
  const paired = { base: '5m', minutes: 10 } as const
  expect(readBucket({ ...paired, token: 'ignored' })).toEqual(paired)
  expect(readFrame({ interval: '1m', bucket: paired })).toBeUndefined()
  expect(readFrame({ interval: '5m', bucket: paired })).toEqual({ interval: '5m', bucket: paired })
  expect(aggregateComplete(series(open, 5, 300), paired, 'regular').map((x) => x.time)).toEqual([
    open,
    open + 600,
  ])
  expect(barClock('5m', paired)).toEqual(10)
  expect(barClock('15m', paired)).toEqual(15)
  expect(barClock('1h')).toEqual(60)
})
it('projects only overlapping timestamps and never picks a prior close across a gap', () => {
  const raw = series(open, 6, 300)
  const event = { from: open + 240, to: open + 840, clock: 1 }
  expect(overlap(raw, 5, event)).toEqual({ from: 0, to: 2 })
  expect(overlap(raw, 5, { from: open + 300, to: open + 600, clock: 5 })).toEqual({ from: 1, to: 2 })
  expect(matchedBar(raw, 5, event)).toEqual(raw[0])
  expect(matchedBar(raw.slice(1), 5, { ...event, to: event.from })).toBeUndefined()
  expect(overlap(raw, 5, { from: open - 3600, to: open - 60, clock: 1 })).toBeNull()
  expect(overlap(raw, 5, { from: open + 600, to: open + 300, clock: 1 })).toBeNull()
})
it('links intraday sessions to daily UTC labels and Monday weekly bars without crossing dates', () => {
  const date = stamp('2026-12-17T00:00'),
    monday = stamp('2026-12-14T00:00')
  const at = stamp('2026-12-18T00:21')
  const event = { from: at, to: at, clock: 1 }
  expect(matchedBar(series(date, 2, 86400), 'day', event)?.time).toBe(date)
  expect(matchedBar(series(monday, 2, 604800), 'week', event)?.time).toBe(monday)
  expect(
    overlap([...series(open, 3), ...series(open + 86400, 3)], 1, { from: date, to: date, clock: 'day' }),
  ).toEqual({ from: 0, to: 2 })
  expect(overlap(series(open, 3), 1, { from: date + 86400, to: date + 86400, clock: 'day' })).toBeNull()
})
