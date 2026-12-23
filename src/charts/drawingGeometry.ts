import type { Bar } from '../../shared/model.ts'
import type { Drawing } from './settings.ts'

type Point = { x: number; y: number }

export function segmentDistance(p: Point, start: Point, end: Point) {
  const dx = end.x - start.x,
    dy = end.y - start.y
  const t = Math.max(
    0,
    Math.min(1, ((p.x - start.x) * dx + (p.y - start.y) * dy) / (dx * dx + dy * dy || 1)),
  )
  return Math.hypot(p.x - start.x - t * dx, p.y - start.y - t * dy)
}

// In bar/price space these rays give the crossing levels. In screen space the
// same construction follows chart scaling without altering the axis range.
export function pitchfork(a: Point, b: Point, c: Point) {
  const dx = (b.x + c.x) / 2 - a.x
  if (!(a.x < b.x && b.x < c.x)) return null
  const slope = ((b.y + c.y) / 2 - a.y) / dx
  if (!Number.isFinite(slope) || ![a.y, b.y, c.y].every(Number.isFinite)) return null
  const offset = b.y - (a.y + (b.x - a.x) * slope)
  const flat =
    Math.abs(offset) <= 4 * Number.EPSILON * Math.max(Math.abs(a.y), Math.abs(b.y), Math.abs(c.y))
  return {
    slope,
    // A collinear selection is one median, never three identical alert targets.
    rays: flat ? [a] : [a, b, c],
    at: (x: number, start: Point) => start.y + (x - start.x) * slope,
  }
}

export type TimeGuide = {
  first: number
  second: number
  levels: { bar: number; ratio: number }[]
}

const coefficients = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2, 2.618, 4.236]

// Choose the first observed candle reached in the direction of the projection.
// No dates are invented beyond the series or inside overnight/session gaps.
function observed(bars: Bar[], target: number, forward: boolean) {
  let lo = 0,
    hi = bars.length
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2)
    if (forward ? bars[mid].time < target : bars[mid].time <= target) lo = mid + 1
    else hi = mid
  }
  return forward ? lo : lo - 1
}

export function timeGuide(item: Drawing, bars: Bar[]): TimeGuide | null {
  if (
    item.hidden ||
    (item.type !== 'cycles' && item.type !== 'timeRatios' && item.type !== 'timeExtension')
  )
    return null
  const first = bars.findIndex((b) => b.time === item.from.time)
  const second = bars.findIndex((b) => b.time === item.to.time)
  if (first < 0 || second < 0 || first === second) return null
  const guide: TimeGuide = { first, second, levels: [] }
  if (item.type === 'cycles') return guide
  const origin =
    item.type === 'timeExtension' ? bars.findIndex((b) => b.time === item.third?.time) : first
  if (item.type === 'timeExtension' && !(first < second && second < origin)) return null
  for (const ratio of coefficients) {
    const bar = item.elapsed
      ? observed(bars, bars[origin].time + (item.to.time - item.from.time) * ratio, second > first)
      : origin + (second - first) * ratio
    if (item.elapsed && (bar < 0 || bar >= bars.length)) continue
    if (item.elapsed && guide.levels.at(-1)?.bar === bar) {
      if (ratio !== 1) continue
      guide.levels.pop()
    }
    guide.levels.push({ bar, ratio })
  }
  return guide
}

// Use chart pixels relative to the first anchor. The renderer and pointer test
// must agree when zooming, rotating the device or adding a lower study pane.
export function cycleGeometry(guide: TimeGuide, spacing: number, height: number, lines: boolean) {
  const period = Math.abs(guide.second - guide.first)
  const width = period * spacing
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return null
  const baseline = Math.max(0, height - 6)
  const rise = Math.min(width / 2, 36, baseline / 4)
  const dense = width < 4
  return {
    period,
    width,
    dense,
    baseline,
    rise,
    distance(x: number, y: number) {
      if (dense) return Math.min(Math.abs(x), Math.abs(x - (guide.second - guide.first) * spacing))
      const phase = x / width - Math.floor(x / width)
      if (lines) return Math.min(phase, 1 - phase) * width
      const dy = baseline - 4 * rise * phase * (1 - phase) - y
      const gradient = (4 * rise * (1 - 2 * phase)) / width
      return y > baseline
        ? Math.hypot(y - baseline, width * Math.min(phase, 1 - phase))
        : Math.abs(dy) / Math.hypot(1, gradient)
    },
  }
}
