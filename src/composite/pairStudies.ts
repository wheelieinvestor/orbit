import type { Bar } from '../../shared/model.ts'
import { sessionLabel } from '../../shared/sessions.ts'
import { sessionSegments } from '../charts/aggregation.ts'
import { windowed } from '../strategy/indicators.ts'
import { bounded } from '../strategy/math.ts'
import { completedStudyBars, consecutive } from '../strategy/sessionClock.ts'
import type { CompositeResult, Recipe, Series } from './model.ts'

export const pairLimit = 2500
export const pairStudies = {
  correlation: 'Pair correlation',
  ratio: 'Pair ratio',
  strength: 'Relative strength',
  spread: 'Spread',
  price: 'Price ratio',
  beta: 'Beta',
  beta2: 'Beta 2',
  weighted: 'Fast beta',
}
export const averages = {
  sma: 'Simple',
  ema: 'Exponential',
  wma: 'Weighted',
  wildersaverage: 'Wilder’s',
  hull: 'Hull',
}
export const prices = ['close', 'open', 'high', 'low'] as const
export type Price = (typeof prices)[number]
export type Kind = keyof typeof pairStudies
export type PairSpec = {
  kind: Kind
  length: number
  lag: number
  first: Price
  second: Price
  multiplierA: number
  multiplierB: number
  average: keyof typeof averages
  fast: number
  slow: number
}
export const defaults: PairSpec = {
  kind: 'correlation',
  length: 20,
  lag: 1,
  first: 'close',
  second: 'close',
  multiplierA: 1,
  multiplierB: 1,
  average: 'sma',
  fast: 4,
  slow: 40,
}

export const isBeta = (kind: Kind) => kind === 'beta' || kind === 'beta2' || kind === 'weighted'
const period = (n: number, min: number) => Number.isInteger(n) && n >= min && n <= 250
function invalid(s: PairSpec) {
  if (!Object.hasOwn(pairStudies, s.kind)) return 'Choose a pair study.'
  if ((s.kind === 'correlation' || isBeta(s.kind)) && !period(s.length, 2))
    return 'Use a lookback of 2 to 250 whole bars.'
  if (isBeta(s.kind) && !period(s.lag, 1)) return 'Use a return length of 1 to 250 whole bars.'
  if (s.kind === 'price') {
    if (!prices.includes(s.first) || !prices.includes(s.second) || !Object.hasOwn(averages, s.average))
      return 'Choose valid prices and an average.'
    if (
      ![s.multiplierA, s.multiplierB].every((v) => Number.isFinite(v) && v >= 0.000001 && v <= 1000000)
    )
      return 'Use multipliers from 0.000001 to 1,000,000.'
    if (!period(s.fast, 1) || !period(s.slow, 2) || s.fast >= s.slow)
      return 'Use whole periods from 1 to 250. Fast must be shorter than slow.'
  }
  return ''
}

const day = 86400
const tradingDate = (t: number) => Math.floor((t - 21600) / day) * day
const seconds = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600 }
interface PairTime {
  time: number
  start: boolean
  a?: Bar
  b?: Bar
}

// The extended session has separately anchored premarket, core and postmarket
// buckets. Hourly bars can end early at each transition and on half days.
function timeline(input: Bar[], recipe: Recipe, at: number): { time: number; start: boolean }[] {
  const { interval, session } = recipe
  if (session === 'regular') {
    const complete = completedStudyBars(input, interval, at)
    return complete.map(({ time }, i) => ({
      time,
      start: i === 0 || !consecutive(complete[i - 1].time, time, interval),
    }))
  }
  if (interval === '1w' || interval === '1d') return []
  const step = seconds[interval]
  let date = 0,
    previous = 0,
    end = 0,
    close = 0
  let segments: ReturnType<typeof sessionSegments> = []
  const output = []
  for (const { time } of input) {
    if (time > at) break
    const current = tradingDate(time)
    if (current !== date) {
      date = current
      segments = sessionLabel(time) === 'ET session' ? [] : sessionSegments(time, session)
    }
    const block = segments.find((s) => time >= s.start && time < s.end)
    if (!block || (time - block.start) % step !== 0) continue
    const finished = Math.min(time + step, block.end)
    if (finished > at) continue
    const adjacent =
      date === previous
        ? time === end
        : end === close && time === segments[0].start && consecutive(previous, date, '1d')
    output.push({ time, start: !adjacent })
    previous = date
    end = finished
    close = segments.at(-1)!.end
  }
  return output
}

export function alignPair(result: CompositeResult, a: Series, b: Series) {
  if (a.symbol === b.symbol || !result.rows.includes(a) || !result.rows.includes(b))
    throw Error('Choose two distinct components of this chart.')
  // Work from the selected legs only. A hole in a third leg of the weighted
  // spread must not introduce a false hole into this pair. Never match by index.
  const union = new Set([...a.bars.keys(), ...b.bars.keys()])
  const recent = [...union].sort((x, y) => x - y).slice(-pairLimit)
  const stamps = recent.map((t) => a.bars.get(t) ?? b.bars.get(t)!)
  const complete = timeline(stamps, result.recipe, Math.min(a.asOf, b.asOf))
  const rows: PairTime[] = complete.map((x) => ({ ...x, a: a.bars.get(x.time), b: b.bars.get(x.time) }))
  return {
    a: a.symbol,
    b: b.symbol,
    rows,
    trimmed: union.size - recent.length,
    ignored: a.ignored + b.ignored,
    incomplete: recent.length - rows.length,
    unmatched: rows.filter((r) => !r.a || !r.b).length,
    breaks: rows.filter((r, i) => i && r.start).length,
  }
}

export type PairHistory = ReturnType<typeof alignPair>
export type Sample = {
  time: number
  a: number
  b: number
  run: number
  value: number
  fast: number
  slow: number
  issue: string
}
type Values = { x: number; y: number }

// Weighted, centered moments keep small moves from vanishing into E[X²] − E[X]².
// A flat return sequence can still have floating-point noise from price division.
function coefficient(values: Values[], i: number, s: PairSpec) {
  let mx = 0,
    my = 0,
    xx = 0,
    xy = 0,
    yy = 0,
    total = 0
  for (let j = 1; j <= s.length; j++) {
    const { x, y } = values[i - s.length + j]
    const weight = s.kind === 'weighted' ? j : 1
    total += weight
    const dx = x - mx,
      dy = y - my
    mx += (dx * weight) / total
    my += (dy * weight) / total
    xx += weight * dx * (x - mx)
    yy += weight * dy * (y - my)
    xy += weight * dx * (y - my)
  }
  const flat = (sum: number, mean: number) =>
    sum <= total * (16 * Number.EPSILON * Math.max(Math.abs(mean), isBeta(s.kind) ? 1 : 0)) ** 2
  if (![xx, yy, xy].every(Number.isFinite)) return NaN
  if (s.kind === 'correlation') {
    if (flat(xx, mx) || flat(yy, my)) return NaN
    return Math.max(-1, Math.min(1, xy / Math.sqrt(xx) / Math.sqrt(yy)))
  }
  if (s.kind === 'beta2') return flat(xx, mx) ? NaN : flat(yy, my) ? 0 : bounded(xy / xx)
  return flat(yy, my) ? NaN : flat(xx, mx) ? 0 : bounded(xy / yy)
}

function ratioAverages(points: Sample[], s: PairSpec) {
  // Inject a break for a timestamp absent from *both* series. The shared moving
  // average engine restarts all seeds (including EMA and Hull) at a NaN.
  const source: number[] = []
  const offsets = points.map((p, i) => {
    if (i && p.run === 1) source.push(NaN)
    return source.push(p.value) - 1
  })
  const series = Float64Array.from(source)
  const fast = windowed(s.average, series, s.fast)
  const slow = windowed(s.average, series, s.slow)
  points.forEach((p, i) => {
    p.fast = fast[offsets[i]]
    p.slow = slow[offsets[i]]
  })
}

export function measurePair(input: PairHistory, s: PairSpec) {
  const error = invalid(s)
  const points: Sample[] = []
  let matched = 0
  if (error) return { error, points, matched }
  const lag = isBeta(s.kind) ? s.lag : 0
  const values: Values[] = []
  const price = s.kind === 'price'
  const rolling = lag > 0 || s.kind === 'correlation'
  const required = s.length + lag
  let run = 0
  for (const row of input.rows) {
    const a = row.a?.[price ? s.first : 'close'] ?? NaN
    const b = row.b?.[price ? s.second : 'close'] ?? NaN
    const i = points.length
    const p = { time: row.time, a, b, run: 0, value: NaN, fast: NaN, slow: NaN, issue: '' }
    points.push(p)
    if (!row.a || !row.b) p.issue = 'Missing ' + (!row.a ? input.a : input.b) + ' bar.'
    else if (![a, b].every((v) => v > 0 && Number.isFinite(v)))
      p.issue = 'Both selected prices must be positive.'
    if (p.issue) {
      run = 0
      continue
    }
    matched++
    run = row.start ? 1 : run + 1
    p.run = run
    if (rolling) {
      if (run > lag) {
        values[i] = lag ? { x: a / points[i - lag].a - 1, y: b / points[i - lag].b - 1 } : { x: a, y: b }
      }
      if (run < required) p.issue = run + ' of ' + required + ' consecutive bars.'
      else {
        p.value = coefficient(values, i, s)
        if (!Number.isFinite(p.value)) p.issue = 'Zero or unusable variance in this window.'
      }
    } else {
      p.value = bounded(
        s.kind === 'spread' ? a - b : price ? (a * s.multiplierA) / (b * s.multiplierB) : a / b,
      )
      if (!Number.isFinite(p.value) || (s.kind !== 'spread' && p.value <= 0)) {
        p.issue = 'Value outside the supported range.'
        p.value = NaN
      }
    }
  }
  if (price) ratioAverages(points, s)
  return { error, points, matched }
}
