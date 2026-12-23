import type { Bar } from '../../shared/model.ts'

export type Num = number[]
const ok = Number.isFinite
export const ratio = (a: number, b: number) => {
  if (!b || !ok(b)) return NaN
  const value = a / b
  return ok(value) ? value : NaN
}
// Shared by the streaming chart and array-based studies. A gap clears the
// seed. An exactly flat window has exactly that value, even for decimals.
export function rollingMean(n: number, alpha = 0) {
  let total = 0,
    count = 0,
    run = 0,
    last = NaN,
    previous = NaN
  return (value: number, expired: number) => {
    if (!ok(value)) {
      total = count = run = 0
      return (previous = NaN)
    }
    // Once seeded, an EMA continues its recursion even across a flat tail.
    if (alpha && ok(previous)) return (previous += alpha * (value - previous))
    run = value === last ? run + 1 : 1
    last = value
    total += value
    if (++count > n) total -= expired
    if (run >= n) {
      total = value * n
      return (previous = value)
    }
    return (previous = count >= n ? total / n : NaN)
  }
}
export function mean(x: Num, n: number, alpha = 0) {
  const next = rollingMean(n, alpha)
  return x.map((value, i) => next(value, i >= n ? x[i - n] : 0))
}
export function weighted(x: Num, n: number) {
  let sum = 0,
    w = 0,
    count = 0,
    run = 0
  return x.map((v, i) => {
    if (!ok(v)) {
      sum = w = count = run = 0
      return NaN
    }
    run = i && v === x[i - 1] ? run + 1 : 1
    if (++count > n) {
      w -= sum
      sum -= x[i - n]
    }
    sum += v
    w += Math.min(count, n) * v
    if (run >= n) {
      sum = v * n
      w = v * ((n * (n + 1)) / 2)
      return v
    }
    return count >= n ? (2 * w) / (n * (n + 1)) : NaN
  })
}
export function extrema(x: Num, n: number, dir: number, age = false) {
  const q: number[] = []
  let head = 0,
    start = 0
  return x.map((v, i) => {
    if (!ok(v)) {
      start = i + 1
      head = q.length
      return NaN
    }
    if (head < q.length && q[head] <= i - n) head++
    while (q.length > head && dir * x[q.at(-1)!] <= dir * v) q.pop()
    q.push(i)
    return i - start + 1 >= n ? (age ? i - q[head] : x[q[head]]) : NaN
  })
}
export function strength(changes: Num, n: number, wilder: boolean) {
  const gain = mean(
    changes.map((x) => Math.max(x, 0)),
    n,
    wilder ? 1 / n : 0,
  )
  const loss = mean(
    changes.map((x) => Math.max(-x, 0)),
    n,
    wilder ? 1 / n : 0,
  )
  return gain.map((g, i) => (g + loss[i] === 0 ? 50 : 100 * (g / (g + loss[i]))))
}
export function spread(x: Num, avg: Num, n: number, absolute = false) {
  // Center each full window directly. E[x²] - E[x]² loses small spreads at high prices.
  return avg.map((m, i) => {
    if (!ok(m)) return NaN
    let total = 0,
      constant = true
    for (let j = i - n + 1; j <= i; j++) {
      if (x[j] !== x[i]) constant = false
      const d = x[j] - m
      total += absolute ? Math.abs(d) : d * d
    }
    // An inexact decimal mean must not turn a constant price into a trading range.
    if (constant) return 0
    return absolute ? total / n : Math.sqrt(total / n)
  })
}

export const trueRanges = (bars: readonly Bar[]) =>
  bars.map(({ high, low }, i) =>
    i ? Math.max(high, bars[i - 1].close) - Math.min(low, bars[i - 1].close) : high - low,
  )

// DM and TR use exactly the same transitions. Both omit the first observation.
export function directional(bars: readonly Bar[], n: number) {
  const smooth = (x: Num) => mean(x, n, 1 / n)
  const tr = trueRanges(bars)
  if (tr.length) tr[0] = NaN
  const avg = smooth(tr)
  const di = (dir: number) =>
    smooth(
      bars.map(({ high, low }, i) => {
        if (!i) return NaN
        const up = high - bars[i - 1].high,
          down = bars[i - 1].low - low
        if (!ok(up) || !ok(down)) return NaN
        return (dir === 1 ? up > down : down > up) ? Math.max(0, dir === 1 ? up : down) : 0
      }),
    ).map((v, i) => (avg[i] === 0 ? 0 : (100 * v) / avg[i]))
  const pos = di(1),
    neg = di(-1)
  const adx = smooth(
    pos.map((v, i) => (v + neg[i] === 0 ? 0 : (100 * Math.abs(v - neg[i])) / (v + neg[i]))),
  )
  return { pos, neg, adx }
}
