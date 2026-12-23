import { bounded } from './math.ts'

// Unscaled central moments. Combining summaries instead of subtracting
// squared prices avoids cancellation for large prices with tiny variation.
interface Summary {
  n: number
  x: number
  y: number
  xx: number
  xy: number
  yy: number
}
function merge(a: Summary | undefined, b: Summary): Summary {
  if (!a) return b
  const n = a.n + b.n
  const dx = b.x - a.x,
    dy = b.y - a.y
  const k = (a.n * b.n) / n
  return {
    n,
    x: a.x + dx * (b.n / n),
    y: a.y + dy * (b.n / n),
    xx: a.xx + b.xx + k * dx * dx,
    xy: a.xy + b.xy + k * dx * dy,
    yy: a.yy + b.yy + k * dy * dy,
  }
}

function estimate(fn: string, m: Summary, i: number) {
  if (fn === 'covariance') return bounded(m.xy / m.n)
  if (fn === 'correlation') {
    const denom = Math.sqrt(m.xx * m.yy)
    return denom > 0 ? Math.min(1, Math.max(-1, m.xy / denom)) : NaN
  }
  if (fn === 'stdev') return bounded(Math.sqrt(m.yy / m.n))
  if (!(m.xx > 0)) return NaN
  const slope = m.xy / m.xx
  if (fn === 'inertia') return bounded(m.y + slope * (i - m.x))
  if (fn === 'sterr') {
    const residual = m.yy - slope * m.xy
    return residual <= Number.EPSILON * m.yy * 16 ? 0 : bounded(Math.sqrt(residual / m.n))
  }
  return NaN
}

// Retrospective fits belong exclusively to the drawing parser. Reuse the
// rolling estimator but keep the last bar's fit fixed over the selected span.
export function drawingStatistic(fn: string, data: Float64Array, start: number, extendLeft: boolean) {
  const out = new Float64Array(data.length).fill(NaN)
  if (start < 0 || start >= data.length) return out
  let fit: Summary | undefined
  for (let i = start; i < data.length; i++) {
    if (!Number.isFinite(data[i])) return out
    fit = merge(fit, { n: 1, x: i, y: data[i], xx: 0, xy: 0, yy: 0 })
  }
  if (fit) {
    const from = extendLeft ? 0 : start
    if (fn === 'inertia') {
      for (let i = from; i < out.length; i++) out[i] = estimate(fn, fit, i)
    } else out.fill(estimate(fn, fit, data.length - 1), from)
  }
  return out
}

// Each bar enters one forward summary, and at most one reverse summary.
// Removing the oldest bar pops a suffix instead of subtracting a stale
// outlier. Cost is linear in bars, with at most "length" extra records.
export function statistic(fn: string, data: Float64Array, length: number, other?: Float64Array) {
  const out = new Float64Array(data.length).fill(NaN)
  const suffix: Summary[] = []
  let newer: Summary | undefined
  function item(i: number): Summary {
    return { n: 1, x: other ? other[i] : i, y: data[i], xx: 0, xy: 0, yy: 0 }
  }
  for (let i = 0; i < data.length; i++) {
    const bar = item(i)
    if (!Number.isFinite(bar.x) || !Number.isFinite(bar.y)) {
      newer = undefined
      suffix.length = 0
      continue
    }
    if (newer?.n === length) {
      for (let j = i - 1; j > i - length; j--) suffix.push(merge(suffix.at(-1), item(j)))
      newer = undefined
    } else if (suffix.length) suffix.pop()
    newer = merge(newer, bar)
    if (suffix.length + newer.n < length) continue
    out[i] = estimate(fn, merge(suffix.at(-1), newer), i)
  }
  return out
}
