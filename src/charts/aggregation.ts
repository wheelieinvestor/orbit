import { regularMinutes } from '../../shared/sessions.ts'
import type { Bar, Interval, Session } from '../../shared/model.ts'

export const baseMinutes = { '1m': 1, '5m': 5, '15m': 15 } as const
export interface Bucket {
  base: keyof typeof baseMinutes
  minutes: number
}
export function canAggregate(interval: Interval): interval is Bucket['base'] {
  return Object.hasOwn(baseMinutes, interval)
}
export function readBucket(input: unknown): Bucket | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  const { base, minutes } = input as Bucket
  if (
    typeof base !== 'string' ||
    !canAggregate(base) ||
    !Number.isSafeInteger(minutes) ||
    minutes <= baseMinutes[base] ||
    minutes > 240 ||
    minutes % baseMinutes[base]
  )
    return
  return { base, minutes }
}
const wall = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const day = 86400
export function sessionSegments(timestamp: number, session: Session) {
  // The supported US equity sessions are all after 06:00 UTC and before
  // the following 06:00 UTC. Query local noon once per date to handle DST.
  const date = Math.floor((timestamp - 6 * 3600) / day) * day
  const minutes = regularMinutes(new Date(date * 1000).toISOString().slice(0, 10))
  if (!minutes) return []
  const noon = date + 12 * 3600
  const [hours, mins] = wall
    .format(noon * 1000)
    .split(':')
    .map(Number)
  const midnight = noon - (hours * 60 + mins) * 60
  const open = midnight + 570 * 60,
    close = open + minutes * 60
  return session === 'regular'
    ? [{ start: open, end: close }]
    : [
        { start: midnight + 4 * 3600, end: open },
        { start: open, end: close },
        { start: close, end: midnight + (minutes === 210 ? 17 : 20) * 3600 },
      ]
}

// Input is prepared, ascending and deduplicated. Select only buckets covering
// every constituent bar in one trading segment. A gap cannot shift later
// boundaries or cause a bar from another session to fill a short bucket.
export function aggregateComplete(bars: Bar[], spec: Bucket, session: Session, asOf?: number): Bar[] {
  if (!readBucket(spec) || !bars.length) return []
  const step = baseMinutes[spec.base] * 60,
    width = spec.minutes * 60,
    factor = width / step
  const through = typeof asOf === 'number' && Number.isSafeInteger(asOf) ? asOf : bars.at(-1)!.time
  const result: Bar[] = []
  let previous = -1,
    segments: ReturnType<typeof sessionSegments> = []
  for (let i = 0; i + factor <= bars.length; i++) {
    const first = bars[i],
      start = first.time
    if (start + width > through) break
    const date = Math.floor((start - 6 * 3600) / day)
    if (date !== previous) {
      segments = sessionSegments(start, session)
      previous = date
    }
    const block = segments.find((v) => start >= v.start && start + width <= v.end)
    if (!block || (start - block.start) % width !== 0) continue
    let high = first.high,
      low = first.low,
      volume = first.volume
    let j = 1
    for (; j < factor; j++) {
      const bar = bars[i + j]
      if (bar.time !== start + j * step) break
      high = Math.max(high, bar.high)
      low = Math.min(low, bar.low)
      if (volume !== null && bar.volume !== null && Number.isSafeInteger(volume + bar.volume))
        volume += bar.volume
      else volume = null
    }
    if (j !== factor) continue
    result.push({ time: start, open: first.open, high, low, close: bars[i + factor - 1].close, volume })
    i += factor - 1
  }
  return result
}
