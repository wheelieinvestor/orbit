import type { Bar } from '../../shared/model.ts'
import type { ChartColors } from './palette.ts'

// Derived price series are display-only. Studies, comparisons, volume, trade
// prices and the OHLC readout must keep using the original records.
export function heikinAshi(bars: readonly Bar[]): Bar[] {
  const derived: Bar[] = []
  for (const bar of bars) {
    const prior = derived.at(-1)
    const open = prior ? (prior.open + prior.close) / 2 : (bar.open + bar.close) / 2
    const close = (bar.open + bar.high + bar.low + bar.close) / 4
    derived.push({
      ...bar,
      open,
      close,
      high: Math.max(bar.high, open, close),
      low: Math.min(bar.low, open, close),
    })
  }
  return derived
}

// Border compares adjacent closes. A filled body means this bar closed below
// its own open, independently of whether it gained on the preceding bar.
export function trendPaint(bar: Bar, prior: Bar | undefined, palette: ChartColors) {
  const tint =
    !prior || prior.close === bar.close
      ? palette.axis
      : bar.close > prior.close
        ? palette.up
        : palette.down
  return {
    borderColor: tint,
    wickColor: tint,
    color: bar.close < bar.open ? tint : 'transparent',
  }
}

export interface PriceBounds {
  from: number
  to: number
}
export function validBounds({ from, to }: PriceBounds) {
  return (
    Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to < 1e12 && to - from >= 0.00000001
  )
}

export function relativeLabel(price: number, zero: number) {
  if (!Number.isFinite(price) || !Number.isFinite(zero) || zero <= 0) return '—'
  const pct = (price / zero - 1) * 100
  return (Math.abs(pct) < 0.005 ? 0 : pct).toFixed(2) + '%'
}

export const windowUnits = ['bars', 'days', 'weeks', 'months', 'years', 'ytd', 'all'] as const
export type WindowUnit = (typeof windowUnits)[number]
export interface ChartSpan {
  unit: WindowUnit
  count: number
}
export const maxCount: Record<WindowUnit, number> = {
  bars: 50000,
  days: 5000,
  weeks: 1000,
  months: 600,
  years: 50,
  ytd: 1,
  all: 1,
}
export function readSpan(input: unknown): ChartSpan | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  const { unit, count } = input as ChartSpan
  if (!windowUnits.includes(unit) || !Number.isInteger(count) || count < 1 || count > maxCount[unit])
    return
  return { unit, count }
}
export function spanLabel(span?: ChartSpan) {
  if (!span) return 'Auto'
  const { unit, count } = span
  if (unit === 'all') return 'All loaded'
  if (unit === 'ytd') return 'Year to date'
  return count + ' ' + (count === 1 ? unit.slice(0, -1) : unit)
}

const eastern = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'America/New_York',
})
export function tradingDate(time: number, intraday: boolean) {
  return intraday ? eastern.format(1000 * time) : new Date(1000 * time).toISOString().slice(0, 10)
}

function firstDay(end: string, { count, unit }: ChartSpan) {
  const date = new Date(end + 'T00:00:00Z')
  if (unit === 'ytd') return end.slice(0, 4) + '-01-01'
  if (unit === 'years' || unit === 'months') {
    // Clamp month-end before subtracting the exclusive low endpoint, e.g.
    // Mar 31 minus one month is Feb 28 (Feb 29 in leap years).
    const day = date.getUTCDate()
    date.setUTCDate(1)
    date.setUTCMonth(date.getUTCMonth() - count * (unit === 'years' ? 12 : 1))
    const limit = new Date(date)
    limit.setUTCMonth(limit.getUTCMonth() + 1, 0)
    date.setUTCDate(Math.min(day, limit.getUTCDate()) + 1)
  } else date.setUTCDate(date.getUTCDate() + 1 - count * (unit === 'weeks' ? 7 : 1))
  return date.toISOString().slice(0, 10)
}

// The latest revealed bar anchors every span, even in replay. A binary search
// avoids repeated timezone conversions for the full history on every tick.
export function spanBars(bars: readonly Bar[], span: ChartSpan, intraday: boolean) {
  if (!bars.length || span.unit === 'all') return { count: bars.length, partial: false }
  if (span.unit === 'bars')
    return { count: Math.min(span.count, bars.length), partial: span.count > bars.length }
  const start = firstDay(tradingDate(bars.at(-1)!.time, intraday), span)
  let left = 0,
    right = bars.length
  while (left < right) {
    const mid = (left + right) >>> 1
    if (tradingDate(bars[mid].time, intraday) < start) left = mid + 1
    else right = mid
  }
  return { count: bars.length - left, partial: tradingDate(bars[0].time, intraday) > start }
}
