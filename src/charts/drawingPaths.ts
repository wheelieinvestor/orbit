import type { Bar } from '../../shared/model.ts'
import { segmentDistance } from './drawingGeometry.ts'
import { regressionBand } from './drawingMath.ts'
import {
  curveText,
  defaultCurves,
  isProjection,
  maxTurns,
  projectionOptions,
  type Curve,
} from './drawingOptions.ts'
import { priceDigits } from './studies.ts'
import type { Drawing } from './settings.ts'

type Point = { x: number; y: number }
type PathStyle = { curve?: Curve; guide?: boolean; dashed?: boolean }
type Path = PathStyle & { points: Point[] }
type Caption = Point & { text: string; right: boolean; curve?: Curve }
export type Geometry = { paths: Path[]; handles: Point[]; labels: Caption[] }
type Fit = NonNullable<ReturnType<typeof regressionBand>>
export type PathData = { bars: number; fit?: Fit }
export type PathArea = { width: number; height: number; y: (price: number) => number | null }

// Compute regression once when the drawing or series changes, never on each pan.
export function preparePath(item: Drawing, bars: Bar[]): PathData | null {
  if (item.hidden || item.type === 'price' || !isProjection(item.type)) return null
  const a = bars.findIndex((b) => b.time === item.from.time)
  const b = bars.findIndex((b) => b.time === item.to.time)
  if (a < 0 || b < 0 || a === b) return null
  const count = b - a
  if (item.type !== 'regressionLine') return { bars: count }
  const fit = regressionBand(bars, item.from.time, item.to.time)
  return fit ? { bars: count, fit } : null
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e10
const inside = ({ x, y }: Point, a: PathArea) => x >= 0 && x <= a.width && y >= 0 && y <= a.height
const mix = (a: number, b: number, p: number) => a + p * (b - a)

// Clip in media pixels before passing coordinates to canvas. Both rendering and
// picking consume the clipped strokes, including projected and reversed rays.
export function clipSegment(a: Point, b: Point, area: Pick<PathArea, 'width' | 'height'>) {
  if (![a.x, a.y, b.x, b.y, area.width, area.height].every(finite)) return null
  let start = 0,
    end = 1
  for (const [pos, delta, max] of [
    [a.x, b.x - a.x, area.width],
    [a.y, b.y - a.y, area.height],
  ]) {
    if (!delta) {
      if (pos < 0 || pos > max) return null
      continue
    }
    const first = -pos / delta,
      last = (max - pos) / delta
    start = Math.max(start, Math.min(first, last))
    end = Math.min(end, Math.max(first, last))
    if (end < start) return null
  }
  const at = (t: number) => ({
    x: Math.max(0, Math.min(area.width, mix(a.x, b.x, t))),
    y: Math.max(0, Math.min(area.height, mix(a.y, b.y, t))),
  })
  return [at(start), at(end)] as const
}

// Each completed interval is 1, 1, 2, 3, 5 ... observed bar steps. An
// unfinished tail gets its own End boundary, never a fictitious Fibonacci span.
export function fibonacciIntervals(distance: number) {
  const marks: { offset: number; label: string }[] = []
  if (!Number.isSafeInteger(distance) || distance < 1) return marks
  let a = 1,
    b = 1,
    offset = 0
  marks.push({ offset, label: 'Start' })
  for (let i = 0; i < 78 && a <= distance - offset; i++) {
    offset += a
    marks.push({ offset, label: String(a) })
    const next = a + b
    a = b
    b = next
  }
  if (offset < distance) marks.push({ offset: distance, label: 'End' })
  return marks
}

const tau = 2 * Math.PI
const angle = (a: number) => ((a % tau) + tau) % tau

// Split exactly at the viewport boundary before flattening a circular arc.
// An enormous radius with only a few visible pixels stays cheap and accurate.
function arcPaths(center: Point, radius: number, start: number, sweep: number, area: PathArea) {
  const points: Point[][] = []
  if (![center.x, center.y, radius].every(finite) || radius < 0.01) return points
  const cuts = [0, Math.abs(sweep)]
  const sign = Math.sign(sweep)
  const cut = (t: number) => {
    const delta = angle((t - start) * sign)
    if (delta > 0 && delta < Math.abs(sweep)) cuts.push(delta)
  }
  for (const x of [0, area.width]) {
    const c = (x - center.x) / radius
    if (Math.abs(c) > 1) continue
    const t = Math.acos(c)
    cut(t)
    cut(-t)
  }
  for (const y of [0, area.height]) {
    const s = (y - center.y) / radius
    if (Math.abs(s) > 1) continue
    const t = Math.asin(s)
    cut(t)
    cut(Math.PI - t)
  }
  cuts.sort((a, b) => a - b)
  const at = (t: number) => ({
    x: center.x + radius * Math.cos(start + sign * t),
    y: center.y + radius * Math.sin(start + sign * t),
  })
  for (let i = 1; i < cuts.length; i++) {
    const a = cuts[i - 1],
      b = cuts[i]
    if (b - a < 1e-12 || !inside(at((a + b) / 2), area)) continue
    const step = Math.min(Math.PI / 6, 2 * Math.acos(1 - Math.min(1, 0.15 / radius)))
    const count = Math.min(384, Math.ceil((b - a) / step))
    points.push(Array.from({ length: count + 1 }, (_, k) => at(mix(a, b, k / count))))
  }
  return points
}

// The first point is the initial center. The second point is the start of
// the first quarter circle. Every new center lies on the preceding end radius,
// preserving both the shared endpoint and tangent at the join.
export function spiralArcs(a: Point, b: Point, turns: number, reverse: boolean, growth?: number) {
  const result: { center: Point; radius: number; start: number; sweep: number }[] = []
  if (
    !Number.isInteger(turns) ||
    turns < 1 ||
    turns > maxTurns ||
    (growth !== undefined && !(growth >= 1.01 && growth <= 3))
  )
    return result
  let center = a
  let radius = Math.hypot(b.x - a.x, b.y - a.y),
    previous = 0
  let start = Math.atan2(b.y - a.y, b.x - a.x)
  const sweep = ((reverse ? -1 : 1) * Math.PI) / 2
  for (let i = 0; i < turns * 4; i++) {
    if (![center.x, center.y, radius, start].every(finite) || radius < 0.01) break
    result.push({ center, radius, start, sweep })
    start += sweep
    const next = growth === undefined ? previous + radius : radius * growth
    center = {
      x: center.x + (radius - next) * Math.cos(start),
      y: center.y + (radius - next) * Math.sin(start),
    }
    previous = radius
    radius = next
  }
  return result
}

// Interpolate in price space before mapping through the active price scale.
// A straight price line therefore curves correctly on a logarithmic chart.
function pricePath(x1: number, x2: number, price: (x: number) => number, area: PathArea) {
  const point = (x: number): Point | null => {
    const n = price(x)
    if (!Number.isFinite(n)) return null
    const y = area.y(n)
    return finite(y) ? { x, y } : null
  }
  // A downward projection can leave the domain of a logarithmic scale long
  // before it reaches the chart edge. Locate the last projectable point so
  // one invalid endpoint cannot erase the visible part of a ray.
  function boundary(valid: Point, invalidX: number) {
    for (let i = 0; i < 40 && Math.abs(valid.x - invalidX) > 1e-7; i++) {
      const x = (valid.x + invalidX) / 2
      const next = point(x)
      if (next) valid = next
      else invalidX = x
    }
    return valid
  }
  const first = point(x1),
    last = point(x2)
  if (!first && !last) return []
  const a = first ?? boundary(last!, x1),
    b = last ?? boundary(first!, x2)
  const points = [a]
  function visit(from: Point, to: Point, depth: number) {
    if (
      depth < 12 &&
      Math.abs(to.x - from.x) > 0.5 &&
      points.length < 256 &&
      !(from.y < 0 && to.y < 0) &&
      !(from.y > area.height && to.y > area.height)
    ) {
      const middle = point((from.x + to.x) / 2)
      if (middle && segmentDistance(middle, from, to) > 0.15) {
        visit(from, middle, depth + 1)
        visit(middle, to, depth + 1)
        return
      }
    }
    points.push(to)
  }
  visit(a, b, 0)
  return points
}

export function regressionCaption(fit: Fit) {
  const duration = fit.last - fit.first
  const elapsed = [
    [Math.floor(duration / 86400), 'd'],
    [Math.floor((duration % 86400) / 3600), 'h'],
    [Math.floor((duration % 3600) / 60), 'm'],
    [duration % 60, 's'],
  ]
    .filter(([amount]) => amount)
    .map(([amount, unit]) => String(amount) + unit)
    .join(' ')
  const change = fit.final - fit.initial
  const percent = fit.initial > 0 ? ' (' + ((change / fit.initial) * 100).toFixed(2) + '%)' : ''
  return (
    fit.count +
    ' bars · ' +
    elapsed +
    ' · Δ ' +
    change.toFixed(priceDigits(fit.initial)) +
    percent +
    ' · ' +
    fit.slope.toFixed(4) +
    '/bar'
  )
}

export function drawingPaths(item: Drawing, data: PathData, x1: number, x2: number, area: PathArea) {
  const result: Geometry = { paths: [], handles: [], labels: [] }
  const { width, height, y } = area
  if (
    item.hidden ||
    item.type === 'price' ||
    !isProjection(item.type) ||
    ![x1, x2, width, height].every(finite) ||
    width <= 0 ||
    height <= 0 ||
    x1 === x2 ||
    !Number.isSafeInteger(data.bars) ||
    !data.bars
  )
    return result
  const { type, from, to } = item
  const opt = projectionOptions(type, item)
  if (!opt) return result
  const first = data.fit ? (x1 < x2 ? data.fit.initial : data.fit.final) : from.price
  const last = data.fit ? (x1 < x2 ? data.fit.final : data.fit.initial) : to.price
  const y1 = y(first),
    y2 = y(last)
  if ((!finite(y1) || !finite(y2)) && type !== 'regressionLine') return result
  const a = { x: x1, y: y1 ?? NaN },
    b = { x: x2, y: y2 ?? NaN }
  result.handles = [a, b].filter((p) => inside(p, area))
  let budget = 4096
  function path(points: Point[], style: PathStyle = {}) {
    let run: Point[] | undefined
    for (let i = 1; i < points.length && budget > 0; i++) {
      const clip = clipSegment(points[i - 1], points[i], area)
      if (!clip) {
        run = undefined
        continue
      }
      const [p, q] = clip
      const tail = run?.at(-1)
      if (!run || !tail || Math.hypot(tail.x - p.x, tail.y - p.y) > 1e-6) {
        run = [p]
        result.paths.push({ ...style, points: run })
      }
      run.push(q)
      budget--
    }
    return run
  }
  const text = (p: Point, label: string, right = false, curve?: Curve) => {
    if (inside(p, area)) result.labels.push({ ...p, text: label, right, curve })
  }
  const labelLine = (line: Point[] | undefined, label: string, curve?: Curve, rightDefault = false) => {
    if (!line?.length || opt.caption === 'off') return
    const right = opt.caption ? opt.caption === 'right' : rightDefault
    const leftToRight = line[0].x <= line.at(-1)!.x
    text(right === leftToRight ? line.at(-1)! : line[0], label, right, curve)
  }
  const min = Math.min(x1, x2),
    max = Math.max(x1, x2)
  const left = opt.extendLeft ? 0 : Math.max(0, min)
  const right = item.extend ? width : Math.min(width, max)
  if (type === 'regressionLine') {
    if (!data.fit || left > right) return result
    const fit = data.fit
    const points = pricePath(
      left,
      right,
      (x) => fit.initial + ((x - min) * fit.slope * (fit.count - 1)) / (max - min),
      area,
    )
    const run = path(points)
    labelLine(run, regressionCaption(fit))
  } else if (type === 'timeSeries') {
    const span = Math.abs(data.bars)
    for (const { offset, label } of fibonacciIntervals(span)) {
      const x = mix(x1, x2, offset / span)
      const run = path(
        [
          { x, y: 0 },
          { x, y: height },
        ],
        { dashed: label === 'End' },
      )
      if (run && opt.caption !== 'off')
        text({ x, y: Math.min(height, 14) }, label, opt.caption === 'right')
    }
  } else if (type === 'quadrant') {
    if (left <= right) {
      path([a, b], { guide: true, dashed: true })
      for (const curve of opt.curves ?? defaultCurves(type)) {
        if (curve.hidden) continue
        const price = mix(to.price, from.price, curve.value)
        const py = y(price)
        if (!finite(py)) continue
        const run = path(
          [
            { x: left, y: py },
            { x: right, y: py },
          ],
          { curve, dashed: curve.value === 0.5 },
        )
        labelLine(run, curveText(curve) + ' · ' + price.toFixed(priceDigits(price)), curve)
      }
    }
  } else if (type === 'fibArcs' || type === 'fibSpiral') {
    path([a, b], { guide: true, dashed: true })
    if (type === 'fibArcs') {
      const radius = Math.hypot(x1 - x2, a.y - b.y)
      for (const curve of opt.curves ?? defaultCurves(type)) {
        if (curve.hidden) continue
        const r = radius * curve.value
        for (const points of arcPaths(b, r, 0, tau, area)) path(points, { curve })
        if (opt.caption !== 'off') {
          const right = opt.caption !== 'left'
          text({ x: x2 + (right ? r : -r), y: b.y }, curveText(curve), right, curve)
        }
      }
    } else {
      for (const arc of spiralArcs(a, b, opt.turns ?? 2, !!opt.counterclockwise, opt.growth))
        for (const points of arcPaths(arc.center, arc.radius, arc.start, arc.sweep, area)) path(points)
    }
  } else {
    const rays = new Set<number>()
    const curves = opt.curves ?? defaultCurves(type)
    const rightward = x2 > x1
    const start = rightward ? Math.max(0, x1) : Math.min(width, x1)
    const end = rightward ? width : 0
    if (rightward ? start > end : start < end) return result
    for (const curve of curves) {
      if (curve.hidden) continue
      const multiple = type === 'fibFans' ? 1 - curve.value : curve.value / curve.time!
      const slope = ((to.price - from.price) * multiple) / (x2 - x1)
      if (rays.has(slope)) continue
      rays.add(slope)
      const run = path(
        pricePath(start, end, (x) => from.price + (x - x1) * slope, area),
        { curve },
      )
      labelLine(run, curveText(curve), curve, rightward)
    }
  }
  if (item.label) text({ x: x1, y: a.y - 15 }, item.label)
  return result
}

export function pathDistance(geometry: Geometry, at: Point) {
  let distance = Infinity
  for (const p of geometry.handles) distance = Math.min(distance, Math.hypot(p.x - at.x, p.y - at.y))
  for (const { points } of geometry.paths) {
    for (let i = 1; i < points.length; i++)
      distance = Math.min(distance, segmentDistance(at, points[i - 1], points[i]))
  }
  return distance
}
