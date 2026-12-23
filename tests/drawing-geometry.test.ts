import { expect, it } from 'vitest'
import { readDrawings, visibleDrawings, minimumBars, type Drawing } from '../src/charts/settings.ts'
import { replaceHandle, placeDrawing, placementHint } from '../src/charts/drawingMath.ts'
import { cycleGeometry, pitchfork, timeGuide } from '../src/charts/drawingGeometry.ts'
import {
  closestDrawing,
  drawingPlan,
  priorCrossings,
  sampleLine,
  type Watch,
} from '../src/charts/drawingAlerts.ts'
import { pictureShapes } from '../src/charts/picture.ts'
import { readTools } from '../src/charts/toolActions.ts'

const bars = [10, 15, 20, 40, 50, 54, 60, 90].map((time, i) => {
  const close = [100, 102, 108, 102, 107, 111, 110, 200][i]
  return { time, close, open: close, high: close, low: close, volume: 1 }
})
const times = new Map(bars.map((b) => [b.time, b]))
const from = { time: 10, price: 100 },
  to = { time: 20, price: 108 },
  third = { time: 50, price: 104 }
const fork: Drawing = { type: 'pitchfork', from, to, third }
const extension: Drawing = { type: 'timeExtension', from, to, third }
const ratios: Drawing = { type: 'timeRatios', from, to }
const cycles: Drawing = { type: 'cycles', from, to }
const coord = (n: number) => 2000 - 10 * n

it('accepts three ordered real bars and protects the active placement, lock and saved shape', () => {
  for (const drawing of [fork, extension]) {
    const { type } = drawing
    expect(minimumBars(type)).toBe(3)
    expect(placeDrawing({ type, start: to }, from, times)).toEqual({ next: { type, start: to } })
    const next = { type, start: from, second: to }
    expect(placeDrawing({ type, start: from }, to, times)).toEqual({ next })
    expect(placementHint(next)).toContain('later')
    expect(placeDrawing(next, to, times)).toEqual({ next })
    expect(placeDrawing(next, third, times)).toEqual({ mark: drawing })
    expect(
      replaceHandle({ ...drawing, locked: true }, 'third', { time: 54, price: 110 }),
    ).toBeUndefined()
    expect(replaceHandle(drawing, 'to', third)).toBeUndefined()
    expect(replaceHandle(drawing, 'third', { time: 54, price: 110 })).toMatchObject({
      third: { time: 54 },
    })
    expect(visibleDrawings([drawing], new Set([10, 20]))).toEqual([])
    expect(
      readDrawings([
        { ...drawing, third: null },
        { ...drawing, third: to },
        { ...drawing, third: { ...third, price: Infinity } },
      ]),
    ).toEqual([])
  }
  expect(replaceHandle(ratios, 'third', third)).toBeUndefined()
  const marks = [fork, { ...extension, elapsed: true }, ratios, { ...cycles, cycleLines: true }]
  expect(readDrawings(JSON.parse(JSON.stringify(marks)))).toEqual(marks)
  expect(
    readDrawings([
      { ...fork, cycleLines: true, elapsed: true, extend: true },
      { ...ratios, third, elapsed: 'time' },
    ]),
  ).toEqual([fork, ratios])
  expect(
    pictureShapes([
      { ...fork, label: 'Private' },
      { ...extension, hidden: true },
    ]),
  ).toEqual([fork])
  expect(readTools(marks.map((d) => d.type))).toEqual(marks.map((d) => d.type))
})

it('uses the midpoint of the last two pivots, with parallel rays through both and no phantom pre-pivot hits', () => {
  const plan = drawingPlan(fork, bars)!
  expect(plan.start).toBe(4)
  expect(plan.at(3).map((t) => t.price)).toEqual([106, 110, 102])
  expect(plan.at(5).map((t) => t.price)).toEqual([110, 114, 106])
  expect(plan.at(2)[1].price).toBe(to.price)
  expect(plan.at(4)[2].price).toBe(third.price)
  for (const [line, price] of [110, 114, 106].entries()) {
    expect(closestDrawing([fork], bars, 5, 30, coord(price), coord)).toEqual({ index: 0, line })
  }
  expect(closestDrawing([fork], bars, 1, 30, coord(106), coord)).toBeUndefined()
  expect(closestDrawing([fork], bars, 2.5, 30, coord(107), coord)).toMatchObject({ connector: true })
  expect(closestDrawing([{ ...fork, hidden: true }], bars, 5, 30, coord(110), coord)).toBeUndefined()
  expect(drawingPlan(fork, bars.slice(0, 4))).toBeNull()
  expect(pitchfork({ x: 1, y: 2 }, { x: 1, y: 3 }, { x: 3, y: 4 })).toBeNull()
  expect(pitchfork({ x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: 3 })?.rays).toHaveLength(1)
})

it('starts historical checks at the third anchor, ignores the last candle and rebaselines changed pivots', () => {
  const plan = drawingPlan(fork, bars)!
  expect(priorCrossings(plan, bars, 0, 'either')).toMatchObject({ count: 2, observations: 2 })
  const rule: Watch = {
    id: 'one',
    drawingId: 'fork',
    scope: 'demo',
    symbol: 'NVDA',
    target: plan.at(7)[1].label,
    line: 1,
    direction: 'either',
    note: '',
    sound: false,
    expires: 120,
  }
  const tick = (last: number, t: number) => ({ last, time: t, bar: 7, barTime: 90, expires: 120 })
  const initial = sampleLine(rule, plan, tick(117, 90), 90).watch!
  expect(sampleLine(initial, plan, tick(119, 91), 91).event).toMatchObject({
    threshold: 118,
    direction: 'above',
  })
  const moved = drawingPlan({ ...fork, third: { ...third, price: 105 } }, bars)!
  expect(sampleLine(initial, moved, tick(120, 91), 91).event).toBeUndefined()
  expect(sampleLine(initial, null, tick(119, 91), 91).watch).toBeUndefined()
})

it('projects the interval from the correct anchor, handles reversed ratios and never fabricates calendar timestamps', () => {
  const guide = timeGuide(extension, bars)!
  expect(guide.levels.find((t) => t.ratio === 1)?.bar).toBe(6)
  expect(guide.levels.find((t) => t.ratio === 0.5)?.bar).toBe(5)
  expect(guide.levels.at(-1)?.bar).toBeGreaterThan(7)
  const elapsed = timeGuide({ ...extension, elapsed: true }, bars)!
  expect(elapsed.levels.map((t) => t.bar)).toEqual([4, 5, 6, 7])
  expect(elapsed.levels.find((t) => t.ratio === 1)?.bar).toBe(6)
  const reversed = timeGuide({ ...ratios, from: to, to: from, elapsed: true }, bars)!
  expect(reversed.levels.map((t) => t.bar)).toEqual([2, 1, 0])
  expect(
    timeGuide(
      extension,
      bars.filter((b) => b.time !== third.time),
    ),
  ).toBeNull()
  expect(closestDrawing([extension], bars, 6, 40, 200, coord)).toEqual({ index: 0, line: 0 })
  expect(closestDrawing([ratios], bars, 1, 40, 200, coord)).toEqual({ index: 0, line: 0 })
  for (const mark of [extension, ratios, cycles]) expect(drawingPlan(mark, bars)).toBeNull()
})

it('matches visible arc and vertical boundaries across resize, omitting hidden and compressed repetitions', () => {
  const guide = timeGuide(cycles, bars)!
  for (const height of [80, 400]) {
    const arc = cycleGeometry(guide, 10, height, false)!
    expect(arc.distance(-10, height - 6 - arc.rise)).toBe(0)
    expect(closestDrawing([cycles], bars, 3, 10, height - 6 - arc.rise, coord, height)).toEqual({
      index: 0,
      line: 0,
    })
    expect(closestDrawing([cycles], bars, 4, 10, 10, coord, height)).toBeUndefined()
    expect(closestDrawing([{ ...cycles, cycleLines: true }], bars, 4, 10, 10, coord, height)).toEqual({
      index: 0,
      line: 0,
    })
    expect(
      closestDrawing([{ ...cycles, hidden: true }], bars, 2, 10, height - 6, coord, height),
    ).toBeUndefined()
    expect(closestDrawing([cycles], bars, 18, 0.5, 20, coord, height)).toBeUndefined()
  }
  expect(cycleGeometry(guide, 0, 300, true)).toBeNull()
})
