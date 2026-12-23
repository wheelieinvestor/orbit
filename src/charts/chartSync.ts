import type { Bar, Interval } from '../../shared/model.ts'
import { tradingDate } from './chartModes.ts'
import type { Bucket } from './aggregation.ts'

export type BarClock = number | 'day' | 'week'
export function barClock(interval: Interval, bucket?: Bucket): BarClock {
  if (interval === '1d') return 'day'
  if (interval === '1w') return 'week'
  return bucket?.base === interval ? bucket.minutes : interval === '1h' ? 60 : parseInt(interval, 10)
}
export interface TimeSlice {
  from: number
  to: number
  clock: BarClock
}
const day = 86400
function stamp(time: number, clock: BarClock, calendar: boolean) {
  if (!calendar || typeof clock !== 'number') return time
  return Date.parse(tradingDate(time, true) + 'T00:00:00Z') / 1000
}
const width = (clock: BarClock, calendar: boolean) =>
  clock === 'week' ? day * 7 : calendar ? day : typeof clock === 'number' ? clock * 60 : day

// Return real target bars whose time spans overlap the source window. Mixed
// calendar/intraday charts use Eastern trading dates and UTC daily labels.
// Never snap across a missing bar or pan to a disjoint history.
export function overlap(bars: Bar[], clock: BarClock, window: TimeSlice) {
  if (
    !bars.length ||
    !Number.isFinite(window.from) ||
    !Number.isFinite(window.to) ||
    window.to < window.from
  )
    return null
  const calendar = typeof clock !== 'number' || typeof window.clock !== 'number'
  const from = stamp(window.from, window.clock, calendar)
  const to = stamp(window.to, window.clock, calendar) + width(window.clock, calendar)
  const step = width(clock, calendar)
  function lower(bound: number) {
    let left = 0,
      right = bars.length
    while (left < right) {
      const mid = (left + right) >>> 1
      if (stamp(bars[mid].time, clock, calendar) < bound) left = mid + 1
      else right = mid
    }
    return left
  }
  const start = lower(from - step + 1),
    end = lower(to) - 1
  return end < start ? null : { from: start, to: end }
}
export function matchedBar(bars: Bar[], clock: BarClock, event: TimeSlice) {
  const hit = overlap(bars, clock, event)
  return hit ? bars[hit.from] : undefined
}
