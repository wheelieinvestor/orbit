import type { Bar, Interval } from '../../shared/model.ts'
import { regularMinutes, tradingDay } from '../../shared/sessions.ts'
import { sessionSegments } from '../charts/aggregation.ts'

const day = 86400
const first = Date.UTC(2021, 0, 1) / 1000
const last = Date.UTC(2029, 0, 1) / 1000
const duration = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '1d': day, '1w': 7 * day }
export type Frame = Interval | number // custom charts pass their aggregated minutes
export function aggregation(frame?: Frame) {
  return frame === undefined ? NaN : typeof frame === 'number' ? frame * 60000 : duration[frame] * 1000
}
const utcDay = (t: number) => Math.floor(t / day) * day
const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)
const covered = (t: number) => t >= first && t < last
const easternClock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const centralDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Chicago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const dates = new Map<number, { start: number; end: number } | null>()
function session(date: number) {
  if (!covered(date)) return
  if (!dates.has(date)) dates.set(date, sessionSegments(date + 43200, 'regular')[0] ?? null)
  return dates.get(date)
}
function sessionDate(time: number, interval: Interval) {
  return utcDay(time - (duration[interval] < day ? 21600 : 0))
}
function closeAt(date: number, interval: Interval) {
  if (interval === '1w') {
    if (!covered(date) || new Date(date * 1000).getUTCDay() !== 1 || !covered(date + 4 * day)) return NaN
    for (let i = 4; i >= 0; i--) {
      const s = session(date + i * day)
      if (s) return s.end
    }
    return NaN
  }
  return session(date)?.end ?? NaN
}
// Snapshot time belongs to the same response as its bars. A cached, forming
// candle must never become a completed bar just because a client clock advanced.
export function completedStudyBars(bars: readonly Bar[], interval: Interval, at: number) {
  if (!Number.isSafeInteger(at) || at <= 0) return []
  return bars.filter(({ time }) => {
    if (!Number.isSafeInteger(time) || time > at) return false
    const date = sessionDate(time, interval)
    if (duration[interval] >= day) return closeAt(date, interval) <= at
    const range = session(date)
    return (
      !!range &&
      time >= range.start &&
      time < range.end &&
      (time - range.start) % duration[interval] === 0 &&
      Math.min(time + duration[interval], range.end) <= at
    )
  })
}
// Two adjacent rows can still straddle missing bars. At a change of session
// require its exact last/first bars and allow only known non-trading days.
export function consecutive(previous: number, latest: number, interval: Interval) {
  if (latest <= previous) return false
  const left = sessionDate(previous, interval),
    right = sessionDate(latest, interval)
  if (!covered(left) || !covered(right)) return false
  const step = duration[interval]
  if (interval === '1w')
    return (
      right - left === 7 * day &&
      Number.isFinite(closeAt(left, interval)) &&
      Number.isFinite(closeAt(right, interval))
    )
  const a = session(left),
    b = session(right)
  if (!a || !b) return false
  if (step < day) {
    if (
      previous < a.start ||
      previous >= a.end ||
      latest < b.start ||
      latest >= b.end ||
      (previous - a.start) % step !== 0 ||
      (latest - b.start) % step !== 0
    )
      return false
    if (left === right) return latest - previous === step
    if (previous + step < a.end || latest !== b.start) return false
  }
  if (right <= left || right - left > 10 * day) return false
  for (let t = left + day; t < right; t += day) if (session(t)) return false
  return true
}

export function dateFrom(value: number) {
  if (!Number.isInteger(value) || value < 10000101 || value > 99991231) return NaN
  const year = Math.floor(value / 10000),
    month = Math.floor(value / 100) % 100,
    d = value % 100
  const t = Date.UTC(year, month - 1, d) / 1000
  return iso(t).replaceAll('-', '') === String(value) ? t : NaN
}
function serial(time: number) {
  return Number(iso(time).replaceAll('-', ''))
}
let sessions: Int32Array | undefined
function tradingDays(from: number, to: number) {
  if (!covered(from) || !covered(to) || to < from) return NaN
  if (!sessions) {
    sessions = new Int32Array((last - first) / day + 1)
    for (let i = 1; i < sessions.length; i++)
      sessions[i] = sessions[i - 1] + Number(regularMinutes(iso(first + (i - 1) * day)) > 0)
  }
  return sessions[(to - first) / day + 1] - sessions[(from - first) / day]
}
export const timeSlots = new Map<string, string[]>([
  ['getyyyymmdd', []],
  ['getmonth', []],
  ['getyear', []],
  ['getday', []],
  ['getweek', []],
  ['getaggregationperiod', []],
  ['getdayofweek', ['yyyymmdd']],
  ['getdayofmonth', ['yyyymmdd']],
  ['daysfromdate', ['fromdate']],
  ['daystilldate', ['tilldate']],
  ['counttradingdays', ['fromdate', 'todate']],
  ['regulartradingstart', ['yyyymmdd']],
  ['regulartradingend', ['yyyymmdd']],
  ['secondsfromtime', ['fromtime']],
  ['secondstilltime', ['tilltime']],
])
export const aggregationNames = new Map([
  ['min', 1],
  ['two_min', 2],
  ['three_min', 3],
  ['four_min', 4],
  ['five_min', 5],
  ['ten_min', 10],
  ['fifteen_min', 15],
  ['twenty_min', 20],
  ['thirty_min', 30],
  ['hour', 60],
  ['two_hours', 120],
  ['four_hours', 240],
  ['day', 1440],
  ['two_days', 2880],
  ['three_days', 4320],
  ['four_days', 5760],
  ['week', 10080],
])
export function fromHHMM(value: number) {
  if (!Number.isInteger(value) || value < 0 || value > 2359 || value % 100 > 59) return NaN
  return Math.floor(value / 100) * 3600 + (value % 100) * 60
}
export function buildClock(bars: readonly Bar[], frame?: Frame) {
  const millis = aggregation(frame)
  const dates = new Map<string, Float64Array>()
  const daily = millis >= day * 1000
  function field(name: string, get: (time: number) => number) {
    const prev = dates.get(name)
    if (prev) return prev
    const arr = Float64Array.from(bars, (b) =>
      Number.isSafeInteger(b.time) && b.time >= 0 && b.time < 253402214400 ? get(b.time) : NaN,
    )
    dates.set(name, arr)
    return arr
  }
  function eastern() {
    return field('eastern', (t) => (daily ? utcDay(t) : Date.parse(tradingDay(t) + 'T00:00:00Z') / 1000))
  }
  function central() {
    return field('central', (t) =>
      daily ? utcDay(t) : Date.parse(centralDay.format(t * 1000) + 'T00:00:00Z') / 1000,
    )
  }
  function wall() {
    return field('wall', (t) => {
      const [h, m, s] = easternClock
        .format(t * 1000)
        .split(':')
        .map(Number)
      return h * 3600 + m * 60 + s
    })
  }
  return (name: string, args: Float64Array[]) => {
    const [a, b] = args
    if (name === 'getaggregationperiod') return new Float64Array(bars.length).fill(millis)
    if (name === 'getyyyymmdd') return eastern().map((t) => (Number.isFinite(t) ? serial(t) : NaN))
    if (name === 'getday' || name === 'getyear' || name === 'getmonth' || name === 'getweek')
      return central().map((t) => {
        const d = new Date(t * 1000),
          year = d.getUTCFullYear()
        if (name === 'getyear') return year
        if (name === 'getmonth') return d.getUTCMonth() + 1
        const first = Date.UTC(year, 0, 1)
        const elapsed = (t - first / 1000) / day
        if (name === 'getweek') {
          // Align with Monday-labelled weekly bars. Jan 1 belongs to the
          // current calendar year even when it opens a partial week.
          const shift = (new Date(first).getUTCDay() + 6) % 7
          return Math.min(53, 1 + Math.floor((elapsed + shift) / 7))
        }
        return 1 + elapsed
      })
    if (name === 'secondsfromtime' || name === 'secondstilltime') {
      if (daily) return new Float64Array(bars.length)
      const sign = name === 'secondsfromtime' ? 1 : -1
      return wall().map((v, i) => sign * (v - fromHHMM(a[i])) + 0)
    }
    const days = name === 'daysfromdate' || name === 'daystilldate' ? eastern() : null
    return a.map((n, i) => {
      const d = dateFrom(n)
      if (!Number.isFinite(d)) return NaN
      if (days) return (name === 'daysfromdate' ? days[i] - d : d - days[i]) / day
      if (name === 'getdayofweek') return new Date(d * 1000).getUTCDay() || 7
      if (name === 'getdayofmonth') return n % 100
      if (name === 'counttradingdays') return tradingDays(d, dateFrom(b[i]))
      const bounds = session(d)
      return bounds ? (name === 'regulartradingstart' ? bounds.start : bounds.end) * 1000 : NaN
    })
  }
}
