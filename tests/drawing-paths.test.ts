import { describe, expect, it } from 'vitest'
import {
  drawingPaths,
  pathDistance,
  preparePath,
  regressionCaption,
  fibonacciIntervals,
  clipSegment,
  spiralArcs,
} from '../src/charts/drawingPaths.ts'
import { applyProjection, projectionDraft } from '../src/charts/ProjectionEditor.tsx'
import { projectionNames, readCurves, type Projection } from '../src/charts/drawingOptions.ts'
import { exportDrawingFile, parseDrawingFile, maxDrawingBytes } from '../src/charts/drawingFile.ts'
import { drawingPlan, closestDrawing, sampleLine, type Watch } from '../src/charts/drawingAlerts.ts'
import { placeDrawing, replaceHandle } from '../src/charts/drawingMath.ts'
import { readDrawings, visibleDrawings, type Drawing } from '../src/charts/settings.ts'
import { readDrawingSets, remember } from '../src/charts/drawingSets.ts'
import { readTools } from '../src/charts/toolActions.ts'
import { pictureShapes } from '../src/charts/picture.ts'

const bars = Array.from({ length: 41 }, (_, i) => ({
  time: 1800000000 + i * 60,
  open: 100 + i,
  close: 100 + i,
  high: 102 + i,
  low: 98 + i,
  volume: 20,
}))
const from = { time: bars[5].time, price: 100 }
const to = { time: bars[15].time, price: 160 }
const area = { width: 400, height: 300, y: (p: number) => 250 - p }
const names = Object.keys(projectionNames) as Projection[]
const mark = (type: Projection): Drawing => ({ type, from, to })
const run = (d: Drawing, y = area.y) => drawingPaths(d, preparePath(d, bars)!, 50, 150, { ...area, y })
const times = new Map(bars.map((b) => [b.time, b]))
const closeTo = (a: number, b: number) => expect(a).toBeCloseTo(b, 6)
const pen = { color: '#112233', width: 3, pattern: 'Dashed' } as const
describe('additional drawing commands', () => {
  it.each(names)(
    'places %s on two different observed bars in either direction and never invents an alert',
    (type) => {
      const item = mark(type)
      const reverse = { type, from: to, to: from }
      expect(placeDrawing({ type }, from, times)).toEqual({ next: { type, start: from } })
      expect(placeDrawing({ type, start: to }, from, times)).toEqual({ mark: reverse })
      expect(placeDrawing({ type, start: from }, from, times)).toHaveProperty('next')
      expect(replaceHandle(item, 'from', to)).toBeUndefined()
      expect(replaceHandle({ ...item, locked: true }, 'to', from)).toBeUndefined()
      expect(readDrawings([item, reverse])).toEqual([item, reverse])
      expect(visibleDrawings([item], new Set([to.time]))).toEqual([])
      expect(preparePath(item, bars.slice(0, 10))).toBeNull()
      expect(drawingPlan(item, bars)).toBeNull()
      expect(sampleLine({ expires: 30 } as Watch, drawingPlan(item, bars), null, 1)).toEqual({
        reason: 'Drawing unavailable',
      })
      expect(readTools([type])).toEqual([type])
      const set = readDrawingSets([{ name: 'Test', id: 'abc12345', marks: [reverse] }])
      expect(set[0].marks).toEqual([reverse])
      const h = remember({ current: [], back: [], ahead: [] }, [item])
      expect(remember(remember(h, 'undo'), 'redo').current).toEqual([item])
    },
  )
  it('computes five quadrant levels in original prices, with separate left/right extents', () => {
    const shape = run({ ...mark('quadrant'), extendLeft: true }, (price) => 20 * Math.log(price))
    expect(shape.paths.filter((p) => p.curve).map((p) => p.points[0].y)).toEqual(
      [100, 115, 130, 145, 160].map((p) => 20 * Math.log(p)),
    )
    expect(
      shape.paths.filter((p) => p.curve).every((p) => p.points[0].x === 0 && p.points.at(-1)?.x === 150),
    ).toBe(true)
    expect(shape.paths.filter((p) => p.dashed)).toHaveLength(2)
    expect(shape.labels.map((l) => l.text)).toEqual([
      '100% · 100.00',
      '75% · 115.00',
      '50% · 130.00',
      '25% · 145.00',
      '0% · 160.00',
    ])
    expect(run({ ...mark('quadrant'), extend: true, caption: 'off' }).labels).toEqual([])
  })
  it('uses circles centered at the second anchor and actual media-pixel radii', () => {
    const geometry = run(mark('fibArcs'))
    expect(geometry.paths.filter((p) => p.curve)).toHaveLength(3)
    for (const path of geometry.paths)
      if (path.curve) {
        for (const p of path.points)
          closeTo(Math.hypot(p.x - 150, p.y - 90), Math.hypot(100, 60) * path.curve.value)
      }
    expect(pathDistance(geometry, { x: 150, y: 90 + Math.hypot(100, 60) * 0.5 })).toBeLessThan(0.2)
    expect(pathDistance(geometry, { x: 150, y: 110 })).toBeGreaterThan(12)
  })
  it('scales price retracements and time:price ratios from the origin, including reverse rays', () => {
    const fib = run({ ...mark('fibFans'), curves: [{ value: 0.25 }] })
    closeTo(pathDistance(fib, { x: 150, y: 105 }), 0)
    const gann = run({ ...mark('gannFans'), curves: [{ time: 4, value: 1 }] })
    closeTo(pathDistance(gann, { x: 250, y: 120 }), 0)
    const reverse: Drawing = { type: 'gannFans', from: to, to: from, curves: [{ time: 2, value: 1 }] }
    const backward = drawingPaths(reverse, preparePath(reverse, bars)!, 150, 50, area)
    closeTo(pathDistance(backward, { x: 50, y: 120 }), 0)
    expect(backward.paths[0].points.at(-1)!.x).toBe(0)
    expect(backward.paths[0].points.every((p) => p.x <= 150)).toBe(true)
  })
  it('keeps Fibonacci intervals within the chosen observed bars, including a partial tail', () => {
    expect(fibonacciIntervals(12).map((p) => p.offset)).toEqual([0, 1, 2, 4, 7, 12])
    expect(fibonacciIntervals(10).map((p) => p.label)).toEqual(['Start', '1', '1', '2', '3', 'End'])
    expect(fibonacciIntervals(Infinity)).toEqual([])
    const series = { type: 'timeSeries', from: to, to: from } as const
    const g = drawingPaths(series, preparePath(series, bars)!, 150, 50, area)
    expect(g.paths.map((p) => p.points[0].x)).toEqual([150, 140, 130, 110, 80, 50])
    expect(g.paths.at(-1)!.dashed).toBe(true)
  })
})

describe('projection invariants', () => {
  it('joins spiral quarters tangentially in both directions, with Fibonacci or custom growth', () => {
    const a = { x: 0, y: 0 },
      b = { x: 10, y: 0 }
    const clock = spiralArcs(a, b, 2, false)
    expect(clock.map((c) => c.radius)).toEqual([10, 10, 20, 30, 50, 80, 130, 210])
    expect(spiralArcs(a, b, 1, true, 2).map((c) => c.radius)).toEqual([10, 20, 40, 80])
    for (const reverse of [false, true]) {
      const arcs = spiralArcs(a, b, 3, reverse)
      for (let i = 1; i < arcs.length; i++) {
        const before = arcs[i - 1],
          next = arcs[i]
        closeTo(before.start + before.sweep, next.start)
        closeTo(
          before.center.x + before.radius * Math.cos(next.start),
          next.center.x + next.radius * Math.cos(next.start),
        )
        closeTo(
          before.center.y + before.radius * Math.sin(next.start),
          next.center.y + next.radius * Math.sin(next.start),
        )
      }
    }
    expect(spiralArcs(a, b, 2000, false)).toEqual([])
    expect(spiralArcs(a, b, 2, false, Infinity)).toEqual([])
    expect(spiralArcs(a, a, 2, true)).toEqual([])
  })
  it('fits a single independent line to closes and extends without recalculation', () => {
    const d: Drawing = { type: 'regressionLine', from: to, to: from, extend: true, extendLeft: true }
    const data = preparePath(d, bars)!
    expect(data.fit).toMatchObject({ count: 11, initial: 105, final: 115, slope: 1 })
    expect(regressionCaption(data.fit!)).toContain('11 bars · 10m · Δ 10.00 (9.52%) · 1.0000/bar')
    const geom = drawingPaths(d, data, 150, 50, area)
    expect(geom.paths).toHaveLength(1)
    expect(geom.paths[0].points).toEqual([
      { x: 0, y: 150 },
      { x: 400, y: 110 },
    ])
    const resized = applyProjection(d, { ...projectionDraft(d), length: '16' }, bars)!
    expect(resized).toMatchObject({ from: { time: bars[20].time }, to: { time: from.time } })
    expect(preparePath(resized, bars)?.fit?.count).toBe(16)
    expect(applyProjection(d, { ...projectionDraft(d), length: '1' }, bars)).toBeNull()
    expect(applyProjection(d, { ...projectionDraft(d), length: '100' }, bars)).toBeNull()
    expect(
      preparePath(
        d,
        bars.map((v, i) => (i === 6 ? { ...v, close: NaN } : v)),
      ),
    ).toBeNull()
  })
  it('matches projected price-space rays on nonlinear axes instead of interpolating pixels', () => {
    const item: Drawing = {
      type: 'gannFans',
      from: { ...from, price: 1 },
      to: { ...to, price: 100 },
      curves: [{ time: 1, value: 1 }],
    }
    const log = (p: number) => 20 + 80 * Math.log10(p)
    const g = run(item, log)
    expect(g.paths[0].points.length).toBeGreaterThan(5)
    expect(pathDistance(g, { x: 100, y: log(50.5) })).toBeLessThan(0.2)
    expect(pathDistance(g, { x: 100, y: (log(1) + log(100)) / 2 })).toBeGreaterThan(10)
  })
  it.each(names)('shares clipped %s paths with pointer tests across coordinate systems', (type) => {
    for (const y of [
      area.y,
      (p: number) => 30 + Math.log10(p) * 60,
      (p: number) => p * 1.5,
      (p: number) => 100 + (p / 100 - 1) * 100,
    ]) {
      const d = mark(type)
      const g = run(d, y)
      const paths = g.paths.filter((p) => !p.guide)
      expect(paths.length).toBeGreaterThan(0)
      for (const path of paths) {
        const a = path.points[0],
          b = path.points[1]
        const hit = closestDrawing([d], bars, (a.x + b.x) / 20, 10, (a.y + b.y) / 2, y, 200, {
          origin: 0,
          width: 400,
          height: 300,
          editOnly: true,
        })
        expect(hit).toEqual({ index: 0, line: 0, connector: true })
      }
    }
  })
  it('clips large arcs and rejects malformed coordinates without exponential work', () => {
    expect(clipSegment({ x: -5000, y: 35 }, { x: 9000, y: 35 }, area)).toEqual([
      { x: 0, y: 35 },
      { x: 400, y: 35 },
    ])
    expect(clipSegment({ x: NaN, y: 5 }, { x: 1, y: 4 }, area)).toBeNull()
    expect(clipSegment({ x: 5, y: 500 }, { x: 10, y: 400 }, area)).toBeNull()
    for (const name of names) {
      const item = mark(name)
      const g = drawingPaths(item, preparePath(item, bars)!, -300000, 100, area)
      const segments = g.paths.flatMap((p) => p.points)
      expect(segments.length).toBeLessThanOrEqual(8192)
      expect(segments.every((p) => p.x >= 0 && p.x <= 400 && p.y >= 0 && p.y <= 300)).toBe(true)
      expect(drawingPaths(item, preparePath(item, bars)!, 1e300, 20, area).paths).toHaveLength(0)
      expect(
        drawingPaths(item, preparePath(item, bars)!, 20, 40, { ...area, y: () => null }).paths,
      ).toHaveLength(0)
    }
  })
})

describe('drawing exchange and defensive settings', () => {
  const drawings: Drawing[] = [
    {
      type: 'fibArcs',
      from,
      to,
      curves: [
        { value: 0.3, stroke: pen },
        { value: 1, hidden: true },
      ],
      label: 'private',
      drawingId: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    },
    { type: 'quadrant', from, to, extend: true, extendLeft: true, locked: true, caption: 'left' },
    { type: 'fibSpiral', from, to, turns: 4, growth: 1.6, counterclockwise: true },
    { type: 'gannFans', from, to, curves: [{ time: 3, value: 2 }] },
    { type: 'timeSeries', from, to, caption: 'off' },
    { type: 'regressionLine', from, to, hidden: true },
    { type: 'fibFans', from, to, curves: [{ value: 0.5 }] },
    { type: 'note', from, to: from, label: 'Memo' },
  ]
  it('round-trips local geometry without carrying alert identities or private notes by default', () => {
    const payload = exportDrawingFile('NVDA', drawings)
    expect(payload).not.toMatch(/drawingId|private|Memo|aaaaaaaa/)
    const clean = parseDrawingFile(payload, 'NVDA')
    expect(clean).toEqual([...pictureShapes(drawings.slice(0, 5)), drawings[5], drawings[6]])
    const withText = exportDrawingFile('NVDA', drawings, true)
    expect(withText).not.toContain('drawingId')
    expect(parseDrawingFile(withText, 'NVDA').at(-1)).toMatchObject({ type: 'note', label: 'Memo' })
    expect(drawings[0]).toHaveProperty('drawingId')
  })
  it('rejects any unsupported key, foreign symbol, invalid ratio or oversize file as a unit', () => {
    const payload = exportDrawingFile('NVDA', drawings)
    const good = JSON.parse(payload)
    expect(() => parseDrawingFile(payload, 'AMD')).toThrow()
    expect(() => parseDrawingFile(payload + ' '.repeat(maxDrawingBytes), 'NVDA')).toThrow()
    for (const bad of [
      { ...good, version: 2 },
      { ...good, meta: 1 },
      { ...good, drawings: [] },
      { ...good, drawings: drawings },
      { ...good, drawings: [{ ...good.drawings[2], turns: 9 }] },
      { ...good, drawings: [{ ...good.drawings[3], curves: [{ time: 1, value: 0 }] }] },
      { ...good, drawings: [{ ...good.drawings[2], from: { ...from, x: 0 } }] },
      { ...good, drawings: Array(33).fill(good.drawings[2]) },
    ]) {
      expect(() => parseDrawingFile(JSON.stringify(bad), 'NVDA')).toThrow()
    }
  })
  it('rejects unbounded, duplicate, hidden-only and degenerate settings', () => {
    expect(
      readCurves('gannFans', [
        { time: 1, value: 2 },
        { time: 2, value: 4 },
      ]),
    ).toBeNull()
    expect(readCurves('gannFans', [{ time: 1, value: 0 }])).toBeNull()
    expect(readCurves('fibArcs', [{ value: 0 }])).toBeNull()
    expect(readCurves('fibFans', [{ value: 0.5, hidden: true }])).toBeNull()
    expect(readCurves('quadrant', [{ value: NaN }])).toBeNull()
    expect(readCurves('fibFans', Array(13).fill({ value: 0.4 }))).toBeNull()
    expect(
      readDrawings([
        { type: 'fibSpiral', from, to, turns: 0 },
        { type: 'fibSpiral', from, to, growth: 1e50 },
      ]),
    ).toEqual([])
  })
})

it('retains the visible downward ray when the far endpoint is outside the log domain', () => {
  const d: Drawing = { type: 'fibFans', from: to, to: from, curves: [{ value: 0 }] }
  const geometry = drawingPaths(d, preparePath(d, bars)!, 50, 150, {
    ...area,
    y: (p) => (p > 0 ? Math.log(p) * 30 : null),
  })
  expect(geometry.paths.length).toBe(1)
  expect(geometry.paths[0].points.at(-1)!.y).toBeCloseTo(0)
  expect(pathDistance(geometry, { x: 200, y: Math.log(70) * 30 })).toBeLessThan(0.2)
})
