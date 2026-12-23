import type { Bar } from '../../shared/model.ts'
import { rightEdge } from './appearance.ts'

export interface LogicalWindow {
  from: number
  to: number
}

// Pixel locations use bar boundaries. Logical chart coordinates use bar centres.
const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value))

export function overviewWindow(range: LogicalWindow | null, count: number, expansion: number) {
  if (
    !count ||
    !range ||
    !Number.isFinite(range.from) ||
    !Number.isFinite(range.to) ||
    range.to <= range.from
  )
    return null
  const width = range.to - range.from
  const left = clamp(range.from + 0.5, 0, count)
  const right = clamp(range.to + 0.5, 0, count)
  const first = clamp(Math.floor(left + 1e-6), 0, count - 1)
  const last = clamp(Math.ceil(right - 1e-6) - 1, first, count - 1)
  const end = Math.max(-0.5, rightEdge(count, expansion, width) - width)
  return {
    left,
    right,
    first,
    last,
    width,
    end,
    full: first === 0 && last === count - 1,
    seek(from: number): LogicalWindow {
      const start = clamp(from, -0.5, end)
      return { from: start, to: start + width }
    },
  }
}

export function selectWindow(a: number, b: number, count: number): LogicalWindow | null {
  if (count < 3 || !Number.isFinite(a) || !Number.isFinite(b)) return null
  const first = clamp(Math.round(Math.min(a, b)), 0, count - 3)
  const end = clamp(Math.round(Math.max(a, b)), first + 3, count)
  return { from: first - 0.5, to: end - 0.5 }
}

// Keep extrema in time order within each pixel group so intraday peaks survive
// large multi-session histories without generating a huge SVG on every seek.
export function overviewPoints(bars: readonly Bar[], groups = 800) {
  if (!bars.length) return ''
  let high = -Infinity,
    low = Infinity
  for (const { close } of bars) {
    high = Math.max(close, high)
    low = Math.min(close, low)
  }
  if (!Number.isFinite(low) || !Number.isFinite(high)) return ''
  const points: string[] = []
  const stride = Math.max(1, Math.ceil(bars.length / Math.max(1, groups)))
  function point(i: number) {
    const y = high === low ? 18 : 33 - ((bars[i].close - low) / (high - low)) * 30
    return (((i + 0.5) * 1000) / bars.length).toFixed(2) + ',' + y.toFixed(2)
  }
  if (bars.length === 1) return '0,18 1000,18'
  for (let i = 0; i < bars.length; i += stride) {
    let hi = i,
      lo = i
    const end = Math.min(i + stride, bars.length)
    for (let j = i + 1; j < end; j++) {
      if (bars[j].close > bars[hi].close) hi = j
      if (bars[j].close < bars[lo].close) lo = j
    }
    if (!i && Math.min(hi, lo) !== 0) points.push(point(0))
    points.push(point(Math.min(hi, lo)))
    if (hi !== lo) points.push(point(Math.max(hi, lo)))
    if (end === bars.length && Math.max(hi, lo) !== end - 1) points.push(point(end - 1))
  }
  return points.join(' ')
}
