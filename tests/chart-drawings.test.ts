import { expect, it } from 'vitest'
import {
  anchoredAverage,
  regressionBand,
  replaceHandle,
  placeDrawing,
  placementHint,
} from '../src/charts/drawingMath.ts'
import { readDrawingSets, remember, drawingSetKey } from '../src/charts/drawingSets.ts'
import { readDrawings, visibleDrawings, MAX_DRAWINGS, type Drawing } from '../src/charts/settings.ts'

const a = { time: 10, price: 102 },
  b = { time: 20, price: 101 },
  c = { time: 35, price: 107 }
const channel = { type: 'channel' as const, from: a, to: b, third: c }
const trend = { type: 'trend' as const, from: a, to: b }
const times = new Map([
  [10, true],
  [20, true],
  [35, true],
])
const bars = [101, 104, 103].map((close, i) => ({
  time: [10, 20, 35][i],
  open: close,
  high: close + 3,
  low: close - 3,
  close,
  volume: [10, 20, 30][i],
}))

it('places three-point channels on real bars and accepts a third value at either endpoint', () => {
  const one = placeDrawing({ type: 'channel' }, a, times)
  if (!('next' in one)) throw new Error()
  const two = placeDrawing(one.next, b, times)
  if (!('next' in two)) throw new Error()
  expect(placementHint(two.next)).toContain('width')
  expect(placeDrawing(two.next, c, times)).toEqual({ mark: channel })
  expect(placeDrawing(two.next, { ...b, price: 105 }, times)).toEqual({
    mark: { ...channel, third: { ...b, price: 105 } },
  })
  expect(placeDrawing({ type: 'trend', start: b }, a, times)).toEqual({ mark: trend })
  expect(placeDrawing({ type: 'note', label: 'Break' }, a, times)).toMatchObject({
    mark: { from: a, to: a, label: 'Break' },
  })
  expect(placeDrawing({ type: 'arrow', start: c }, a, times)).toMatchObject({ mark: { from: c, to: a } })
  expect(placeDrawing({ type: 'arrow', start: c }, a, new Map([[10, true]]))).toMatchObject({
    next: { start: a },
  })
  expect(placeDrawing({ type: 'channel', start: a }, b, new Map([[10, true]]))).toMatchObject({
    next: { start: a },
  })
})

it('re-anchors without moving locked marks or collapsing two distinct bars', () => {
  expect(replaceHandle(channel, 'third', a)).toMatchObject({ third: a })
  expect(replaceHandle(trend, 'from', b)).toBeUndefined()
  expect(replaceHandle(trend, 'from', c)).toEqual({ ...trend, from: b, to: c })
  expect(replaceHandle({ ...trend, locked: true }, 'from', c)).toBeUndefined()
  expect(replaceHandle({ ...trend, type: 'down' }, 'from', c)).toEqual({ type: 'down', from: c, to: c })
  expect(replaceHandle({ type: 'price', price: 100 }, 'from', c)).toEqual({ type: 'price', price: 107 })
})

it('limits stored marks to validated anchor, note, style, regression, visibility and lock fields', () => {
  const clean = {
    type: 'note',
    from: a,
    to: a,
    label: 'First level',
    stroke: { color: '#33aa77', pattern: 'Dotted', width: 2 },
    locked: true,
  }
  const payload = [
    {
      ...clean,
      from: { ...a, user: 'private' },
      label: '  First level ',
      token: 'unrelated',
      mode: 'mean',
      stroke: { ...clean.stroke, url: 'arbitrary' },
    },
    { ...clean, label: 'A'.repeat(65) },
    { ...clean, label: 'hello\u202e' },
    { ...clean, label: '' },
    { ...channel, third: { ...a, time: 0 } },
    { ...channel, third: null },
    { type: 'toString' },
    {
      ...trend,
      type: 'regression',
      mode: 'unknown',
      factor: Infinity,
      stroke: { color: 'url(unsafe)' },
    },
    { ...trend, type: 'regression', mode: 'raff', factor: 0.5, hidden: true },
    channel,
  ]
  const marks = readDrawings(payload)
  expect(marks).toEqual([
    clean,
    { ...trend, type: 'regression' },
    { ...trend, type: 'regression', mode: 'raff', factor: 0.5, hidden: true },
    channel,
  ])
  expect(visibleDrawings(marks, new Set([10, 20]))).toEqual(marks.slice(0, 2))
  expect(visibleDrawings(marks, new Set(times.keys()))).toContainEqual(channel)
  expect(readDrawings(Array(100).fill(trend))).toHaveLength(MAX_DRAWINGS)
})

it('fits closes in chronological bar order, with explicitly selected distances and no price or time extrapolation', () => {
  const fit = regressionBand(bars, 35, 10)!
  expect(fit).toMatchObject({ first: 10, last: 35, count: 3, slope: 1 })
  expect(fit.initial).toBeCloseTo(101 + 2 / 3)
  expect(fit.final).toBeCloseTo(103 + 2 / 3)
  expect(fit.distance).toBeCloseTo(Math.sqrt(8 / 9))
  expect(regressionBand(bars, 10, 35, 'mean')!.distance).toBeCloseTo(8 / 9)
  expect(regressionBand(bars, 10, 35, 'standard')!.distance).toBeCloseTo(Math.sqrt(14 / 9))
  expect(regressionBand(bars, 10, 35, 'raff', 2)!.distance).toBeCloseTo(8 / 3)
  expect(regressionBand(bars, 10, 35, 'extremes')!.distance).toBeCloseTo(3 + 4 / 3)
  expect(regressionBand(bars, 10, 10)).toBeNull()
  expect(regressionBand(bars, 1, 20)).toBeNull()
  expect(regressionBand(bars, 10, 35, 'raff', 0)).toBeNull()
  expect(regressionBand(bars, 20, 35)).toMatchObject({ count: 2, slope: -1, distance: 0 })
})

it('weights anchored typical prices only on bars with valid positive volume', () => {
  expect(anchoredAverage(bars, 20)).toEqual([
    { time: 20, price: 104 },
    { time: 35, price: 103.4 },
  ])
  const missing = anchoredAverage([bars[0], { ...bars[1], volume: null }, bars[2]], 10)
  expect(missing).toEqual([{ time: 10, price: 101 }])
  expect(anchoredAverage([bars[0], { ...bars[1], volume: 0 }, bars[2]], 10)).toEqual([
    { time: 10, price: 101 },
    null,
    { time: 35, price: 102.5 },
  ])
  expect(anchoredAverage([{ ...bars[0], volume: 0 }], 10)).toEqual([null])
  expect(anchoredAverage([{ ...bars[0], high: 110 }], 10)).toEqual([{ time: 10, price: 103 }])
  expect(anchoredAverage(bars, 12)).toEqual([])
})
it('isolates named books by source and symbol, filters malformed sets and refuses duplicate identifiers or names', () => {
  const item = { id: 'aaaaaaaa', name: 'Swing', marks: [channel] }
  expect(
    readDrawingSets([
      null,
      item,
      { ...item, id: 'bbbbbbbb', name: 'SWING' },
      { ...item, name: 'Fast' },
      { ...item, id: 'cccccccc', name: 'Default' },
      { ...item, id: '<script>' },
    ]),
  ).toEqual([item])
  expect(drawingSetKey('aries', 'AMD')).not.toBe(drawingSetKey('demo', 'AMD'))
  expect(drawingSetKey('aries', 'AMD')).not.toBe(drawingSetKey('aries', 'NVDA'))
})
it('keeps bounded undo and redo, invalidates redo on a new edit and rejects malformed changes', () => {
  const empty = { current: [], back: [], ahead: [] }
  const entry = remember(empty, [trend])
  const added = remember(entry, [trend, channel])
  const undone = remember(added, 'undo')
  expect(undone.current).toEqual([trend])
  expect(remember(undone, 'redo')).toEqual(added)
  expect(remember(undone, []).ahead).toEqual([])
  expect(remember(added, [{ type: 'price', price: NaN }])).toBe(added)
  let state = added
  for (let i = 1; i <= 30; i++) state = remember(state, [{ type: 'price', price: i } as Drawing])
  expect(state.back).toHaveLength(20)
  expect(remember(empty, 'undo')).toBe(empty)
})
