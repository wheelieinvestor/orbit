import type { Bar, OptionContract } from '../../shared/model.ts'
import { completedSession, openDate, sessionLabel, tradingDay } from '../../shared/sessions.ts'
import { positive, type SeriesRow } from './chain.ts'

export const hvPeriods = [20, 30, 60, 90] as const
export type HVPeriod = (typeof hvPeriods)[number]
export const deltaBands = ['0 – <.20', '.20 – <.40', '.40 – <.60', '.60 – <.80', '.80 – 1', 'Unknown']
const validCount = (n: number | null | undefined): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

function sum(input: (number | null)[]) {
  const values = input.filter(validCount)
  const result = values.reduce((a, b) => a + b, 0)
  return {
    total: values.length && Number.isSafeInteger(result) ? result : null,
    reported: values.length,
  }
}
function band(c: OptionContract) {
  const n = c.delta
  if (n === null || !Number.isFinite(n) || Math.abs(n) > 1 || (c.type === 'call' ? n < 0 : n > 0))
    return 5
  return Math.min(4, Math.floor(5 * Math.abs(n)))
}
function side(contracts: OptionContract[]) {
  const volume = sum(contracts.map((c) => c.volume))
  const interest = sum(contracts.map((c) => c.openInterest))
  // Only use snapshot deltas. The chain does not carry delta when each
  // option changed hands. A zero requires at least one reported volume.
  const buckets = deltaBands.map((_, i) => {
    if (volume.total === null) return null
    return contracts.reduce((n, c) => (band(c) === i && validCount(c.volume) ? n + c.volume : n), 0)
  })
  return { count: contracts.length, volume, interest, buckets }
}
export function activity(rows: SeriesRow[]) {
  const calls = rows.flatMap((r) => (r.call ? [r.call] : []))
  const puts = rows.flatMap((r) => (r.put ? [r.put] : []))
  return { calls: side(calls), puts: side(puts), all: side([...calls, ...puts]) }
}

const day = 86_400_000
const label = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const validClock = (n: number) => Number.isFinite(n) && n > 0 && n < 1e11
function annualize(values: number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  const variance = values.reduce((total, r) => total + (r - mean) ** 2, 0) / (values.length - 1)
  return Math.sqrt(252 * variance)
}
type Point = { date: string; value: number | null }

// UTC daily labels are exchange dates, independent of the browser timezone.
// Rebuild expected sessions so a missing Monday cannot turn Tuesday's move
// into one fictitious close-to-close observation. Never include an open day.
export function historyStatistics(
  bars: readonly Bar[],
  clock: number,
  readAt: number,
  period: HVPeriod,
) {
  if (!Array.isArray(bars) || !validClock(clock) || !validClock(readAt) || !hvPeriods.includes(period))
    return null
  const through = completedSession(clock)
  const lastDate = tradingDay(clock)
  if (through < '2021-01-01' || lastDate > '2028-12-31') return null
  const last = Date.parse(through + 'T00:00:00Z')
  const start = last - 363 * day
  const rangeStart = label(start)
  const byDate = new Map<string, Bar | null>()
  for (const bar of bars) {
    if (!bar || !validClock(bar.time)) continue
    const key = label(bar.time * 1000)
    byDate.set(key, byDate.has(key) ? null : bar)
  }
  const days: string[] = []
  for (let stamp = start - 180 * day; stamp <= last; stamp += day) {
    const key = label(stamp)
    if (key >= '2021-01-01' && openDate(key)) days.push(key)
  }
  const cutoff = completedSession(Math.min(readAt, clock))
  const closes = days.map((d) => (d <= cutoff ? byDate.get(d)?.close : null))
  const points: Point[] = []
  const window: number[] = []
  for (const [i, date] of days.entries()) {
    const a = closes[i - 1],
      b = closes[i]
    if (!positive(a) || !positive(b)) window.length = 0
    else {
      window.push(Math.log(b) - Math.log(a))
      if (window.length > period) window.shift()
    }
    if (date < rangeStart) continue
    points.push({ date, value: window.length === period ? annualize(window) : null })
  }
  const seen = points.flatMap((p) => (p.value === null ? [] : [p.value]))
  const hv = points.at(-1)?.value ?? null
  const range = seen.length === points.length && seen.length > 0 && rangeStart >= '2021-01-01'
  const low = range ? Math.min(...seen) : null,
    high = range ? Math.max(...seen) : null
  const rank =
    hv !== null && low !== null && high !== null && high > low ? (hv - low) / (high - low) : null

  // A forming session is useful for participation only. Compare to five
  // complete prior sessions. Premarket and weekends use the last finished day.
  const intraday = sessionLabel(clock) === 'Regular hours'
  const volumeDate = intraday ? lastDate : through
  const previous = intraday ? days.slice(-5) : days.slice(-6, -1)
  const volume = byDate.get(volumeDate)?.volume
  const volumes = previous.map((d) => byDate.get(d)?.volume)
  const mean =
    volumes.length === 5 && volumes.every(validCount) ? volumes.reduce((a, b) => a + b, 0) / 5 : null
  const coversSession =
    through === cutoff &&
    (!intraday || (tradingDay(readAt) === lastDate && sessionLabel(readAt) === 'Regular hours'))
  const relative = coversSession && validCount(volume) && positive(mean) ? volume / mean : null
  return {
    through,
    period,
    hv,
    low,
    high,
    rank,
    points,
    seen: seen.length,
    relative,
    intraday,
    volumeDate,
    volume,
    mean,
  }
}
