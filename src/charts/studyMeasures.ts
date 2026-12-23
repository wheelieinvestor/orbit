import type { Bar } from '../../shared/model.ts'
import { extrema, mean, ratio, spread, trueRanges, type Num } from './indicatorMath.ts'
import { superSmoother } from './studyWindows.ts'

const finite = Number.isFinite
export const ema = (x: Num, n: number) => mean(x, n, 2 / (n + 1))
export const diff = (x: Num) => x.map((v, i) => v - x[i - 1])
export const sigma = (x: Num, n: number) => spread(x, mean(x, n), n)
export const rms = (x: Num, n: number) =>
  mean(
    x.map((v) => v * v),
    n,
  ).map(Math.sqrt)
export const volume = (b: Bar) =>
  b.volume !== null && finite(b.volume) && b.volume >= 0 ? b.volume : NaN
const typical = (b: Bar) => (b.high + b.low + b.close) / 3
export function bounds(bars: readonly Bar[], n: number) {
  const high = extrema(
      bars.map((b) => b.high),
      n,
      1,
    ),
    low = extrema(
      bars.map((b) => b.low),
      n,
      -1,
    )
  return { high, low }
}

// Dorsey's high/low revision. Each side compares the smoothed deviation
// attributed to rising observations to all smoothed deviations on that side.
export function relativeVolatility(bars: readonly Bar[], n: number, m: number) {
  function side(x: Num) {
    const sd = sigma(x, n),
      all = ema(sd, m)
    const up = ema(
      sd.map((v, i) => (!finite(v) || x[i] > x[i - 1] ? v : 0)),
      m,
    )
    return up.map((v, i) => (all[i] === 0 ? 50 : 100 * ratio(v, all[i])))
  }
  const high = side(bars.map((b) => b.high)),
    low = side(bars.map((b) => b.low))
  return high.map((v, i) => (v + low[i]) / 2)
}

export function adaptive(x: Num, n: number, weights: Num) {
  const seed = mean(x, n)
  let previous = NaN
  return x.map((v, i) => {
    const weight = weights[i]
    if (!finite(weight) || !finite(v)) return (previous = NaN)
    if (!finite(previous)) return (previous = seed[i])
    return (previous += Math.min(1, Math.max(0, weight)) * (v - previous))
  })
}
export function normalizedFilter(x: Num, n: number) {
  const filtered = superSmoother(
    x.map((v, i) => v - x[i - 2]),
    n / 2,
  )
  const scale = rms(filtered, n)
  return filtered.map((v, i) => (scale[i] === 0 ? 0 : ratio(v, scale[i])))
}

export function dynamicMomentum(x: Num, n: number, smoothing: number) {
  const sd = sigma(x, n),
    avg = mean(sd, smoothing)
  return x.map((_, i) => {
    if (!finite(avg[i])) return NaN
    const window = sd[i] === 0 ? 30 : Math.min(30, Math.max(3, Math.floor((14 * avg[i]) / sd[i])))
    if (i < window) return NaN
    let gain = 0,
      loss = 0
    for (let j = i - window + 1; j <= i; j++) {
      const d = x[j] - x[j - 1]
      gain += Math.max(0, d)
      loss += Math.max(0, -d)
    }
    return gain + loss === 0 ? 50 : (100 * gain) / (gain + loss)
  })
}

// Use an exact running sum for each suffix length. This is linear in the
// selected window and does not allocate one ATR array per candidate length.
export function randomWalk(bars: readonly Bar[], n: number) {
  const tr = trueRanges(bars)
  const lower: Num = []
  const upper = bars.map((b, i) => {
    let high = -Infinity,
      low = -Infinity,
      sum = 0
    if (i >= n - 1) {
      for (let j = 0; j < n; j++) {
        sum += tr[i - j]
        if (j === 0 || sum === 0) continue
        const scale = Math.sqrt(j + 1) / sum
        high = Math.max(high, (b.high - bars[i - j].low) * scale)
        low = Math.max(low, (bars[i - j].high - b.low) * scale)
      }
    }
    lower.push(finite(low) ? low : NaN)
    return finite(high) ? high : NaN
  })
  return { upper, lower }
}

export function swingIndex(bars: readonly Bar[], limit: number, total: boolean) {
  let running = 0
  return bars.map((bar, i) => {
    if (!i) return NaN
    const prior = bars[i - 1]
    const high = Math.abs(bar.high - prior.close),
      low = Math.abs(bar.low - prior.close)
    const span = bar.high - bar.low
    const body = (prior.close - prior.open) / 4
    const range =
      Math.abs(body) +
      (high >= low && high >= span ? high - low / 2 : low >= span ? low - high / 2 : span)
    const change = bar.close - prior.close + (bar.close - bar.open) / 2 + body
    const value = range === 0 ? 0 : ((50 * change) / range) * (Math.max(high, low) / limit)
    return total ? (running += value) : value
  })
}

// A gap in reported volume breaks the force averages; it does not erase
// price-only trend state. An unchanged typical price keeps its prior sign.
export function klinger(bars: readonly Bar[], n: number) {
  let trend = 0,
    span = 0,
    previous = 0
  const force = bars.map((b, i) => {
    const day = b.high - b.low
    const next = i ? Math.sign(typical(b) - typical(bars[i - 1])) || trend : 0
    span = day + (next === trend ? span : previous)
    previous = day
    trend = next
    return i ? (span === 0 ? 0 : Math.abs((2 * day) / span - 1)) * trend * 100 * volume(b) : NaN
  })
  const slow = ema(force, 55),
    osc = ema(force, 34).map((v, i) => v - slow[i])
  return { osc, signal: ema(osc, n) }
}
export function moneyFlowOscillator(bars: readonly Bar[], n: number) {
  const v = bars.map(volume),
    avg = mean(v, n)
  const flow = bars.map((bar, i) => {
    if (!i) return NaN
    const prior = bars[i - 1]
    const up = bar.high - prior.low,
      down = prior.high - bar.low
    const pressure = up < 0 ? -1 : down < 0 ? 1 : up + down === 0 ? 0 : (up - down) / (up + down)
    return v[i] * pressure
  })
  return mean(flow, n).map((x, i) => ratio(x, avg[i]))
}
export function volumeFlow(bars: readonly Bar[], n: number, cap: number) {
  const tp = bars.map(typical),
    vol = bars.map(volume)
  const avg = mean(vol, 50)
  const volatility = sigma(diff(tp.map((v) => (v > 0 ? Math.log(v) : NaN))), 30)
  const directed = bars.map((bar, i) => {
    const change = tp[i] - tp[i - 1],
      cut = 0.2 * volatility[i] * bar.close
    if (!finite(cut) || !finite(change)) return NaN
    const value = Math.min(vol[i], cap * avg[i - 1])
    return value * (change > cut ? 1 : change < -cut ? -1 : 0)
  })
  return ema(
    mean(directed, n).map((x, i) => ratio(x * n, avg[i - 1])),
    3,
  )
}
