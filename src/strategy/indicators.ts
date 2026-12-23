import { bounded } from './math.ts'
import { statistic } from './statistics.ts'

type Series = Float64Array
export const averageKinds = new Map([
  ['simple', 'sma'],
  ['exponential', 'ema'],
  ['weighted', 'wma'],
  ['wilders', 'wildersaverage'],
  ['hull', 'hull'],
])

// Missing observations break a window. No zero fills and no backfilling warm-up bars.
export function windowed(fn: string, source: Series, n: number): Series {
  if (fn === 'stdev' || fn === 'inertia' || fn === 'sterr') return statistic(fn, source, n)
  if (fn === 'hull') {
    const half = windowed('wma', source, Math.max(1, Math.floor(n / 2)))
    const full = windowed('wma', source, n)
    return windowed(
      'wma',
      half.map((v, i) => 2 * v - full[i]),
      Math.round(Math.sqrt(n)),
    )
  }
  const out = new Float64Array(source.length).fill(NaN)
  const highest = fn === 'highest' || fn === 'getmaxvalueoffset'
  const offset = fn === 'getmaxvalueoffset' || fn === 'getminvalueoffset'
  let count = 0,
    run = 0,
    sum = 0,
    weighted = 0,
    previous = 0,
    gain = 0,
    loss = 0
  const queue: number[] = []
  for (let i = 0; i < source.length; i++) {
    const value = source[i]
    if (!Number.isFinite(value)) {
      count = run = sum = weighted = previous = gain = loss = 0
      queue.length = 0
      continue
    }
    count++
    if (fn === 'rsi') {
      if (count === 1) continue
      const change = value - source[i - 1]
      const weight = count <= n + 1 ? 1 / (count - 1) : 1 / n
      gain += (Math.max(0, change) - gain) * weight
      loss += (Math.max(0, -change) - loss) * weight
      if (count > n) out[i] = gain + loss === 0 ? 50 : (100 * gain) / (gain + loss)
    } else if (highest || fn === 'lowest' || offset) {
      while (queue.length && (highest ? source[queue.at(-1)!] <= value : source[queue.at(-1)!] >= value))
        queue.pop()
      if (queue[0] <= i - n) queue.shift()
      queue.push(i)
      if (count >= n) out[i] = offset ? i - queue[0] : source[queue[0]]
    } else if (fn === 'median') {
      if (count > n) queue.splice(sortedIndex(queue, source[i - n]), 1)
      queue.splice(sortedIndex(queue, value), 0, value)
      if (count >= n) out[i] = bounded((queue[Math.floor((n - 1) / 2)] + queue[Math.floor(n / 2)]) / 2)
    } else {
      const removed = count > n ? source[i - n] : 0
      // Slide the weights in constant time. Shifting a complete window reduces
      // each retained observation's multiplier by one, including the dropped item.
      if (fn === 'wma') weighted += value * Math.min(count, n) - (count > n ? sum : 0)
      sum += value - removed
      run = count > 1 && source[i - 1] === value ? run + 1 : 1
      if (count < n) continue
      // Preserve exact equality on a flat window. A rounded sum can otherwise
      // turn close > Average(close, n) into a false scan or entry signal.
      // Only the seed uses this mean for a recursive EMA or Wilder average.
      const flat = run >= n
      if (flat) {
        sum = value * n
        if (fn === 'wma') weighted = value * ((n * (n + 1)) / 2)
      }
      const mean = flat ? value : sum / n
      if (fn === 'lindev') {
        let distance = 0
        for (let j = i - n + 1; j <= i; j++) distance += Math.abs(source[j] - mean)
        out[i] = bounded(distance / n)
      } else if (fn === 'ema' || fn === 'wildersaverage') {
        const weight = fn === 'ema' ? 2 / (n + 1) : 1 / n
        previous = count === n ? mean : previous + (value - previous) * weight
        out[i] = bounded(previous)
      } else if (fn === 'wma') out[i] = bounded(flat ? value : weighted / ((n * (n + 1)) / 2))
      else if (fn === 'sum') out[i] = bounded(sum)
      else out[i] = bounded(mean)
    }
  }
  return out
}

function sortedIndex(queue: number[], value: number) {
  let lo = 0,
    hi = queue.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (queue[mid] < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function trueRange(high: Series, close: Series, low: Series) {
  return high.map((v, i) => {
    if (!i || !Number.isFinite(v) || !Number.isFinite(low[i]) || !Number.isFinite(close[i - 1]))
      return NaN
    return Math.max(v, close[i - 1]) - Math.min(low[i], close[i - 1])
  })
}

export function macd(
  close: Series,
  fast: number,
  slow: number,
  length: number,
  kind: string,
  output: string,
) {
  const short = windowed(kind, close, fast)
  const long = windowed(kind, close, slow)
  const value = short.map((v, i) => v - long[i])
  if (output === 'value') return value
  const avg = windowed(kind, value, length)
  return output === 'avg' ? avg : value.map((v, i) => v - avg[i])
}

// A known true result is sufficient even near the beginning of the sample.
// A missing or truncated history cannot prove a negative.
export function within(condition: Series, n: number) {
  let hit = -Infinity
  let unknown = -1
  return condition.map((value, i) => {
    if (!Number.isFinite(value)) unknown = i
    else if (value) hit = i
    return hit > i - n ? 1 : unknown > i - n ? NaN : 0
  })
}
