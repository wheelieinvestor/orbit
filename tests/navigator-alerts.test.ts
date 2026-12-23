import { expect, it } from 'vitest'
import { demoQuote } from '../src/fixtures/demo.ts'
import { blank, parseJournal, recordDrawing } from '../src/journal/state.ts'
import {
  closestDrawing,
  drawingPlan,
  priorCrossings,
  chartTrade,
  sampleLine,
  crossing,
  type ChartSample,
  type Watch,
} from '../src/charts/drawingAlerts.ts'
import { readDrawings, type Drawing } from '../src/charts/settings.ts'
import { pictureShapes } from '../src/charts/picture.ts'
import { replaceHandle } from '../src/charts/drawingMath.ts'

const now = Date.parse('2026-12-17T20:42:30Z') / 1000
const bar = (close: number, time: number) => ({
  time,
  open: close,
  close,
  high: close + 1,
  low: close - 1,
  volume: 100,
})
const bars = [100, 104, 101, 106, 102, 108].map((c, i) => bar(c, now - 330 + i * 60))
const from = { time: bars[0].time, price: 100 },
  to = { time: bars[2].time, price: 102 },
  third = { time: bars[3].time, price: 105 }
const line: Drawing = { type: 'trend', from, to, extend: true }
const rule: Watch = {
  id: 'rule',
  drawingId: 'drawing',
  scope: 'scope',
  symbol: 'NVDA',
  target: 'Trend line',
  line: 0,
  note: 'Breakout',
  direction: 'either',
  sound: false,
  expires: now + 200,
}
const plan = drawingPlan(line, bars)!

it('hit-tests the nearest visible line, respects endpoints and prefers the uppermost duplicate', () => {
  const fib: Drawing = { type: 'fib', from, to }
  const coord = (price: number) => 100 * (price - 100)
  expect(closestDrawing([fib], bars, 4, 15, 99, coord)).toEqual({ index: 0, line: 3 })
  expect(closestDrawing([fib, fib], bars, 4, 15, 99, coord)).toEqual({ index: 1, line: 3 })
  expect(closestDrawing([{ ...fib, hidden: true }], bars, 4, 15, 99, coord)).toBeUndefined()
  expect(closestDrawing([{ type: 'trend', from, to }], bars, 4, 15, 400, coord)).toBeUndefined()
  expect(closestDrawing([line], bars, 4.5, 15, 450, coord)).toEqual({ index: 0, line: 0 })
  expect(closestDrawing([line], bars, 4.5, 15, 50, coord)).toBeUndefined()
})
const tick = (last: number, by: number, slot = 5) => ({
  last,
  time: now + by,
  bar: slot,
  barTime: now - 30 + 60 * (slot - 5),
  expires: now + 300,
})

it('moves by candle index across gaps, and follows the selected channel line in either anchor order', () => {
  const gaps = [...bars.slice(0, 5), bar(125, now + 86400 * 2)]
  expect(drawingPlan(line, gaps)?.at(5)[0].price).toBe(105)
  for (const [a, b] of [
    [from, to],
    [to, from],
  ]) {
    const channel: Drawing = { type: 'channel', from: a, to: b, third, extend: true }
    expect(
      drawingPlan(channel, bars)
        ?.at(5)
        .map((t) => t.price),
    ).toEqual([105, 106, 107])
  }
  expect(drawingPlan({ type: 'ray', from: to, to: from }, bars)).toBeNull()
  expect(drawingPlan({ ...line, hidden: true }, bars)).toBeNull()
  expect(drawingPlan(line, bars.slice(1))).toBeNull()
  expect(drawingPlan({ type: 'vertical', from, to: from }, bars)).toBeNull()
  expect(drawingPlan({ type: 'trend', from, to }, bars)?.end).toBe(2)
  expect(drawingPlan({ type: 'horizontal', from, to: from }, bars)?.at(5)[0].price).toBe(100)
})

it('matches drawn Fibonacci and regression lines and never tests an unfinished close', () => {
  expect(drawingPlan({ type: 'fib', from, to }, bars)?.at(5)[3]).toEqual({
    label: 'Fibonacci retracement · 50%',
    price: 101,
  })
  expect(drawingPlan({ type: 'extension', from, to }, bars)?.at(5)[4].price).toBe(104)
  const regression = drawingPlan({ type: 'regression', from, to, extend: true }, bars)!
  const [fit, upper, lower] = regression.at(5)
  expect(fit.price).toBeCloseTo(103.666667)
  expect(upper.price - fit.price).toBeCloseTo(fit.price - lower.price)
  expect(priorCrossings(plan, bars, 0, 'either')).toMatchObject({
    count: 2,
    observations: 2,
    latest: { direction: 'below', price: 102, level: 104 },
  })
  expect(priorCrossings(plan, bars, 0, 'above')).toMatchObject({ count: 1, latest: { price: 106 } })
  expect(priorCrossings(plan, bars.slice(0, 4), 0, 'either').observations).toBe(0)
})

it('preserves the binding through anchor edits, strips duplicate IDs and excludes them from pictures', () => {
  const drawingId = '01234567-0123-0123-0123-123456789abc'
  const [first, other, invalid] = readDrawings([
    { ...line, drawingId },
    { ...line, drawingId },
    { type: 'price', price: 100, extend: true, drawingId: 'invalid' },
  ])
  expect(first.drawingId).toBe(drawingId)
  expect(first.extend).toBe(true)
  expect(other.drawingId).toBeUndefined()
  expect(invalid).toEqual({ type: 'price', price: 100 })
  expect(replaceHandle(first, 'to', third)).toMatchObject({ drawingId, extend: true, to: third })
  expect(pictureShapes([first])[0].drawingId).toBeUndefined()
})

it('accepts only valid current trade and candle pairs within their actual ET trading segment', () => {
  const quote = { ...demoQuote('NVDA')!, lastTime: now }
  const context: ChartSample = {
    symbol: 'NVDA',
    session: 'regular',
    clock: 1,
    bars,
    barsAsOf: now,
    quote,
    now,
  }
  expect(chartTrade(context)).toMatchObject({
    last: quote.last,
    time: now,
    bar: 5,
    expires: Date.parse('2026-12-17T21:00Z') / 1000,
  })
  for (const patch of [
    { bars: [] },
    { symbol: 'XYZ' },
    { quote: null },
    { barsAsOf: now - 31 },
    { barsAsOf: now + 1 },
    { barsAsOf: NaN },
    { quote: { ...quote, lastTime: now + 1 } },
    { quote: { ...quote, lastTime: now - 16 } },
    { quote: { ...quote, closeDate: '2026-12-17' } },
    { bars: [bar(90, now - 60)] },
    { bars: [bar(90, now + 60)] },
  ])
    expect(chartTrade({ ...context, ...patch })).toBeNull()
  for (const [clock, date] of [
    ['day', '2026-12-17'],
    ['week', '2026-12-14'],
  ] as const) {
    const stamp = Date.parse(date + 'T00:00Z') / 1000
    expect(chartTrade({ ...context, clock, bars: [bar(100, stamp)] })).not.toBeNull()
    expect(chartTrade({ ...context, clock, bars: [bar(100, stamp - 86400)] })).toBeNull()
  }
  for (const date of [
    '2026-12-24T18:01Z',
    '2026-12-25T17:00Z',
    '2026-12-20T15:00Z',
    '2026-12-17T14:29Z',
    '2029-01-03T15:00Z',
  ]) {
    const t = Date.parse(date) / 1000
    expect(
      chartTrade({
        ...context,
        bars: [bar(100, t)],
        quote: { ...quote, lastTime: t },
        now: t,
        barsAsOf: t,
      }),
    ).toBeNull()
  }
})

it('requires consecutive observations with a fresh baseline after every gap, correction or anchor edit', () => {
  const initial = sampleLine(rule, plan, tick(104, 0), now).watch!
  const hidden = sampleLine(initial, plan, null, now + 4).watch!
  expect(sampleLine(hidden, plan, tick(111, 3), now + 5).watch?.last).toBeUndefined()
  expect(sampleLine(hidden, plan, tick(103, 6), now + 6).event).toBeUndefined()
  expect(sampleLine(initial, plan, tick(104, 0), now).watch).toBe(initial)
  for (const stale of [null, tick(105, 0), tick(105, -2)]) {
    const paused = sampleLine(initial, plan, stale, now).watch!
    expect(paused.last).toBeUndefined()
    expect(sampleLine(paused, plan, tick(111, 1), now + 1).event).toBeUndefined()
  }
  expect(sampleLine(initial, plan, tick(111, 16), now + 16).event).toBeUndefined()
  const edited = drawingPlan({ ...line, to: { ...to, price: 101 } }, bars)!
  const changed = sampleLine(initial, edited, tick(104, 1), now + 1)
  expect(changed.event).toBeUndefined()
  expect(changed.watch?.last?.level).toBeCloseTo(102.5)
  const hit = sampleLine(changed.watch!, edited, tick(102, 2), now + 2)
  expect(hit.event).toMatchObject({ direction: 'below', threshold: 102.5, price: 102 })
  expect(hit.watch).toBeUndefined()
  expect(sampleLine(initial, plan, tick(111, 1), rule.expires).reason).toBe('Expired')
  expect(sampleLine(initial, null, tick(111, 1), now + 1).reason).toBe('Drawing unavailable')
})

it('compares each trade with its own sloping level and journals the observed crossing only once', () => {
  const initial = sampleLine(rule, plan, tick(105.5, 0), now).watch!
  const event = sampleLine(initial, plan, tick(105.5, 1, 6), now + 1).event!
  expect(event).toMatchObject({
    price: 105.5,
    threshold: 106,
    direction: 'below',
    drawing: 'Trend line',
    drawingNote: 'Breakout',
  })
  expect(crossing(0, 1, 'above')).toBeNull()
  expect(crossing(-1, 0, 'above')).toBe('above')
  expect(crossing(1, -1, 'above')).toBeNull()
  const state = recordDrawing(blank(), event).state
  expect(parseJournal(state).entries).toEqual([event])
  expect(recordDrawing(state, event).state).toBe(state)
  expect(state.alerts).toHaveLength(0)
  expect(recordDrawing(blank(), { ...event, direction: 'above' }).state.entries).toHaveLength(0)
  expect(
    recordDrawing(blank(), { ...event, drawingNote: 'a\u0000bad' }).state.entries[0].drawingNote,
  ).toBeUndefined()
})
