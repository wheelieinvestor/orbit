import type { Bar, Interval } from '../../shared/model.ts'
import { shiftDate, type EventKind, type MarketEvent } from '../../shared/research.ts'
import { barDay } from './timeGuides.ts'
import { isIntraday } from './studies.ts'

export type LocatedEvent = { event: MarketEvent; index: number | null }
export interface EventCluster {
  left: number
  items: LocatedEvent[]
}
export const badge: Record<EventKind, string> = {
  Earnings: 'E',
  Dividends: 'D',
  Splits: 'S',
  Calls: 'C',
  Economy: 'M',
}

// An event belongs to its published date, never to an adjacent trading day.
// A daily bar is a UTC date label. Intraday bars use their New York session.
// Weekly equity history is labeled by the Monday at the start of its bucket.
export function eventDates(bars: readonly Bar[], interval: Interval) {
  const dates = new Map<string, number>()
  const intraday = isIntraday(interval)
  for (let i = 0; i < bars.length; i++) {
    const day = barDay(bars[i].time, intraday)
    if (!dates.has(day)) dates.set(day, i)
  }
  return dates
}
export function locateEvents(
  events: readonly MarketEvent[],
  ticker: string,
  month: string,
  enabled: readonly EventKind[],
  dates: ReadonlyMap<string, number>,
  interval: Interval,
  through: string | null,
): LocatedEvent[] {
  return events
    .filter(
      (e) =>
        e.day.startsWith(month + '-') &&
        enabled.includes(e.category) &&
        (e.category === 'Economy' ? !e.symbol : e.symbol === ticker),
    )
    .map((event) => {
      let label = event.day
      if (interval === '1w') {
        if (!through || label > through) return { event, index: null }
        label = shiftDate(label, -((new Date(label).getUTCDay() + 6) % 7))
      }
      return { event, index: dates.get(label) ?? null }
    })
    .sort((a, b) => a.event.day.localeCompare(b.event.day) || a.event.title.localeCompare(b.event.title))
}

// Adjacent buttons form one group. The dialog can still reach every date.
export function groupEvents(
  items: LocatedEvent[],
  x: (index: number) => number | null,
  width: number,
): EventCluster[] {
  if (!Number.isFinite(width) || width < 26) return []
  const clusters: EventCluster[] = []
  for (const row of items) {
    if (row.index === null) continue
    const center = x(row.index)
    if (center == null || !Number.isFinite(center) || center < 0 || center > width) continue
    const left = Math.round(Math.max(0, Math.min(width - 25, center - 12.5)))
    const prev = clusters.at(-1)
    if (prev && left - prev.left < 27) prev.items.push(row)
    else clusters.push({ left, items: [row] })
  }
  return clusters
}

export function eventWindow(index: number, total: number, width: number) {
  if (
    !Number.isSafeInteger(index) ||
    index < 0 ||
    index >= total ||
    !Number.isFinite(width) ||
    width <= 0
  )
    return null
  const size = Math.min(total, Math.max(4, Math.min(width, 90)))
  const start = Math.max(0, Math.min(total - size, index - size / 2))
  return { from: start - 0.5, to: start + size - 0.5 }
}
