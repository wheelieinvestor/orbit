import type { Bar } from '../../shared/model.ts'
import { mean, weighted, ratio, type Num } from './indicatorMath.ts'

// Keep a rolling, price-sorted list of bar indices. Equal prices stay in time
// order so removing the oldest value leaves the rest of a tie intact.
export function rankWindow(x: Num, n: number, statistic: 'median' | 'spearman') {
  const order: number[] = []
  const center = (n - 1) / 2,
    sumTime = (n * (n * n - 1)) / 12
  function insertion(value: number, afterEqual: boolean) {
    let min = 0,
      max = order.length
    while (min < max) {
      const mid = (max + min) >>> 1
      const p = x[order[mid]]
      if (p < value || (afterEqual && p === value)) min = mid + 1
      else max = mid
    }
    return min
  }
  return x.map((v, i) => {
    if (!Number.isFinite(v)) {
      order.length = 0
      return NaN
    }
    if (order.length === n) order.splice(insertion(x[i - n], false), 1)
    order.splice(insertion(v, true), 0, i)
    if (order.length < n) return NaN
    if (statistic === 'median') return (x[order[Math.floor(center)]] + x[order[Math.ceil(center)]]) / 2
    let covariance = 0,
      sumRank = 0
    for (let a = 0; a < n;) {
      let b = a + 1
      while (b < n && x[order[b]] === x[order[a]]) b++
      const rank = (a + b - 1) / 2 - center
      sumRank += rank * rank * (b - a)
      for (let k = a; k < b; k++) covariance += rank * (order[k] - i + center)
      a = b
    }
    return ratio(100 * covariance, Math.sqrt(sumTime * sumRank))
  })
}

// For x = 1..n, the difference of the linearly weighted and simple
// averages is slope × (n − 1) / 6. Project one step past the fitted end.
export function oneStep(x: Num, n: number) {
  const avg = mean(x, n)
  return weighted(x, n).map((v, i) => avg[i] + ((3 * (n + 1)) / (n - 1)) * (v - avg[i]))
}

export function superSmoother(x: Num, n: number) {
  const angle = (Math.SQRT2 * Math.PI) / n
  const radius = Math.exp(-angle)
  const a = 2 * radius * Math.cos(angle),
    b = -radius * radius
  let prev = NaN,
    prior = NaN
  return x.map((v, i) => {
    const result =
      Number.isFinite(prev) && Number.isFinite(prior)
        ? ((1 - a - b) * (v + x[i - 1])) / 2 + a * prev + b * prior
        : v
    prior = prev
    prev = result
    return result
  })
}

export function trailingStop(x: Num, atr: Num, factor: number) {
  let long = true,
    trail = NaN
  return x.map((v, i) => {
    const distance = factor * atr[i]
    if (!Number.isFinite(trail)) {
      long = true
      return (trail = v - distance)
    }
    if (long && v > trail) return (trail = Math.max(trail, v - distance))
    if (!long && v < trail) return (trail = Math.min(trail, v + distance))
    long = !long
    return (trail = long ? v - distance : v + distance)
  })
}

// Only prior sessions are final. The current session is updated as each
// candle arrives. A partial first session is never filled from later data.
export function sessionLevels(bars: readonly Bar[], starts: ReadonlySet<number> | undefined, n: number) {
  const open: Num = [],
    high: Num = [],
    low: Num = [],
    dailyAverage: Num = [],
    priorClose: Num = [],
    priorRange: Num = []
  const previous: Num = []
  let first = NaN,
    hi = NaN,
    lo = NaN,
    close = NaN,
    width = NaN,
    total = 0
  bars.forEach((bar, i) => {
    if (!i || !starts || starts.has(bar.time)) {
      if (i) {
        close = bars[i - 1].close
        width = hi - lo
        if (n) {
          previous.push(close)
          total += close
          if (previous.length >= n) total -= previous.shift()!
        }
      }
      first = bar.open
      hi = bar.high
      lo = bar.low
    }
    hi = Math.max(hi, bar.high)
    lo = Math.min(lo, bar.low)
    open.push(starts ? first : NaN)
    high.push(starts ? hi : NaN)
    low.push(starts ? lo : NaN)
    dailyAverage.push(starts && previous.length === n - 1 ? (total + bar.close) / n : NaN)
    priorClose.push(close)
    priorRange.push(width)
  })
  return { open, high, low, dailyAverage, priorClose, priorRange }
}
