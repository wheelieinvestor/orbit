import type { Bar } from '../../shared/model.ts'
import type { BarClock } from './chartSync.ts'
import { tradingDate } from './chartModes.ts'

// Occupancy is counted once for each observed interval and price band. This
// is a time-price approximation from OHLC ranges, never a trade/volume count.
export interface Observation {
  start: number
  ordinal: number
  bars: Bar[]
}
export interface ProfilePeriod {
  label: string
  groups: Observation[]
}
export type ProfileUnit = 'day' | 'month' | 'year'

export const unitFor = (clock: BarClock): ProfileUnit =>
  clock === 'day' ? 'month' : clock === 'week' ? 'year' : 'day'

export function blockChoices(clock: BarClock): number[] {
  if (typeof clock !== 'number' || clock < 1) return []
  // Equities sessions begin on half-hours in New York, including extended
  // hours. Never split, time-shift or interpolate a reported OHLC range.
  return [clock, ...[5, 10, 15, 30].filter((x) => x > clock && x % clock === 0)]
}

export function periodsFor(bars: Bar[], clock: BarClock, block = 0): ProfilePeriod[] {
  const intraday = typeof clock === 'number'
  const unit = unitFor(clock)
  const minutes = blockChoices(clock).includes(block) ? block : 0
  const periods: ProfilePeriod[] = []
  let period: ProfilePeriod | undefined
  let group: Observation | undefined
  for (const bar of bars) {
    const date = tradingDate(bar.time, intraday)
    const label = unit === 'year' ? date.slice(0, 4) : unit === 'month' ? date.slice(0, 7) : date
    if (!period || period.label !== label) {
      period = { label, groups: [] }
      periods.push(period)
      group = undefined
    }
    // For source-sized blocks use exact timestamps, including off-grid bars.
    const combine = minutes && minutes !== clock
    const start = combine ? bar.time - (bar.time % (minutes * 60)) : bar.time
    if (!group || group.start !== start) {
      const ordinal =
        group && intraday
          ? group.ordinal + Math.max(1, Math.floor((start - group.start) / ((minutes || clock) * 60)))
          : period.groups.length + 1
      group = { start, ordinal, bars: [] }
      period.groups.push(group)
    }
    group.bars.push(bar)
  }
  return periods
}

export function buildProfile(period: ProfilePeriod, count: number, coverage: number) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 120 ||
    !Number.isInteger(coverage) ||
    coverage < 1 ||
    coverage > 100
  )
    return null
  const { groups } = period
  if (!groups.length || groups.length > 1440) return null
  let min = Infinity,
    max = -Infinity
  for (const group of groups) {
    for (const b of group.bars) {
      if (!Number.isFinite(b.low) || !Number.isFinite(b.high) || b.low < 0 || b.high < b.low) return null
      min = Math.min(min, b.low)
      max = Math.max(max, b.high)
    }
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null
  const size = max === min ? 1 : count
  const width = (max - min) / size
  const row = (v: number) => {
    if (!width) return 0
    // Account for representation error at exact decimal band boundaries.
    const ratio = (v - min) / width
    const tolerance = Math.min(1e-6, (4 * Number.EPSILON * Math.max(v, max)) / width)
    return Math.max(0, Math.min(size - 1, Math.floor(ratio + tolerance)))
  }
  const rows = Array.from({ length: size }, (_, i) => ({
    low: min + i * width,
    high: i === size - 1 ? max : min + (i + 1) * width,
    slots: [] as number[],
  }))
  let total = 0
  for (let i = 0; i < groups.length; i++) {
    // Union constituent ranges. Two disjoint bars in a single period don't
    // imply a print at every price in between.
    for (const bar of groups[i].bars) {
      const last = row(bar.high)
      for (let k = row(bar.low); k <= last; k++) {
        if (rows[k].slots.at(-1) !== i) {
          rows[k].slots.push(i)
          total++
        }
      }
    }
  }
  if (!total) return null
  const hits = (i: number) => rows[i]?.slots.length ?? -1
  const distance = (i: number) => Math.abs(i - (size - 1) / 2)
  let center = 0
  for (let i = 1; i < size; i++) {
    // Prefer the longest row nearest the range midpoint, then the lower row.
    if (hits(i) > hits(center) || (hits(i) === hits(center) && distance(i) < distance(center)))
      center = i
  }
  let first = center,
    last = center,
    inside = hits(center)
  while (inside * 100 < total * coverage && (first > 0 || last < size - 1)) {
    const below = hits(first - 1),
      above = hits(last + 1)
    if (below >= above) inside += hits(--first)
    if (above >= below) inside += hits(++last)
  }
  return { rows, center, first, last, inside, total, width }
}

export type Profile = NonNullable<ReturnType<typeof buildProfile>>
export function digitRuns(slots: number[], groups: Observation[], expanded: boolean) {
  const chunks: { color: number; text: string }[] = []
  let cursor = 1
  for (const index of slots) {
    const k = groups[index].ordinal
    const color = Math.floor((k - 1) / 10)
    const gap = expanded ? Math.min(1440, Math.max(0, k - cursor)) : 0
    const value = ' '.repeat(gap) + (k % 10)
    const last = chunks.at(-1)
    if (last && last.color === color) last.text += value
    else chunks.push({ color, text: value })
    cursor = k + 1
  }
  return chunks
}

export function profileDigits(step: number) {
  // Distinguish adjacent sub-cent bands, while limiting label widths.
  return step > 0 ? Math.min(8, Math.max(2, 1 - Math.floor(Math.log10(step)))) : 4
}
