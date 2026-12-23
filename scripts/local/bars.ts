import { completedSession, regularMinutes, tradingDay } from '../../shared/sessions.ts'
import type { Bar, Interval, Quote, Session } from '../../shared/model.ts'
import { candle, fail, list, object, seconds, type Row } from './shape.ts'

const time = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const dayKey = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)

export function previousSession(symbol: string, bars: Bar[]): Quote {
  const closeDate = completedSession(Date.now() / 1000)
  const bar = bars.findLast((b) => dayKey(b.time) === closeDate)
  if (!bar) fail('unavailable')
  const prior = completedSession(Date.parse(closeDate + 'T12:00Z') / 1000)
  return {
    symbol,
    closeDate,
    last: bar.close,
    high: bar.high,
    low: bar.low,
    open: bar.open,
    volume: bar.volume,
    previousClose: bars.findLast((b) => dayKey(b.time) === prior)?.close ?? null,
    lastTime: null,
    bid: null,
    ask: null,
    bidSize: null,
    askSize: null,
    bidTime: null,
    askTime: null,
  }
}

// The index service supplies a US date, a 12-hour wall clock and a numeric UTC offset.
export function indexSeconds(day: unknown, clock: unknown, offset: unknown) {
  if (
    typeof day !== 'string' ||
    typeof clock !== 'string' ||
    typeof offset !== 'number' ||
    !Number.isInteger(offset) ||
    Math.abs(offset) > 14
  )
    return null
  const d = /^(\d\d?)\/(\d\d?)\/(20\d\d)$/.exec(day)
  const t = /^(0?[1-9]|1[0-2]):([0-5]\d):([0-5]\d) (am|pm)$/i.exec(clock)
  if (!d || !t) return null
  const stamp = new Date(
    Date.UTC(
      +d[3],
      +d[1] - 1,
      +d[2],
      (+t[1] % 12) + (t[4].toLowerCase() === 'pm' ? 12 : 0),
      +t[2],
      +t[3],
    ),
  )
  if (stamp.getUTCMonth() !== +d[1] - 1 || stamp.getUTCDate() !== +d[2]) return null
  return seconds(stamp.getTime() - offset * 3600000)
}

function group(bars: Bar[], key: (bar: Bar) => number) {
  const output = new Map<number, Bar>()
  for (const bar of bars) {
    const start = key(bar)
    const current = output.get(start)
    if (!current) output.set(start, { ...bar, time: start })
    else {
      current.high = Math.max(bar.high, current.high)
      current.low = Math.min(bar.low, current.low)
      current.close = bar.close
      current.volume =
        current.volume === null || bar.volume === null ? null : current.volume + bar.volume
    }
  }
  return [...output.values()]
}

export function aggregates(
  payload: Row,
  symbol: string,
  interval: Interval,
  session: Session,
  index?: string,
) {
  const daily = interval === '1d' || interval === '1w'
  if (
    index
      ? payload.symbol !== symbol ||
        payload.currency !== 'USD' ||
        symbol + '.' + payload.indexGroup !== index
      : payload.ticker !== symbol
  )
    fail('invalid')
  const grouped = new Map<number, Bar>()
  const buckets = new Map<number, number>()
  const counts = new Map<number, number>()
  for (const row of list(index ? payload.chartBars : payload.results).map(object)) {
    if (index && (row.session !== 'Market' || (row.currency && row.currency !== 'USD'))) continue
    if (row.T != null && row.T !== symbol) continue
    const stamp = index ? indexSeconds(row.startDate, row.startTime, row.utcOffset) : seconds(row.t)
    const bar = candle(stamp, row)
    if (!bar || bar.time % 60 !== 0 || grouped.has(bar.time)) continue
    const date = daily && !index ? dayKey(bar.time) : tradingDay(bar.time)
    const minutes = regularMinutes(date)
    if (!minutes) continue
    const midnight = Date.parse(date) / 1000
    if (!daily || index) {
      const [hour, minute] = time
        .format(bar.time * 1000)
        .split(':')
        .map(Number)
      const elapsed = hour * 60 + minute - (session === 'regular' ? 570 : 240)
      if (elapsed < 0 || elapsed >= (session === 'regular' ? minutes : 960)) continue
      if (elapsed % (daily || interval === '1h' ? 30 : parseInt(interval))) continue
      if (interval === '1h') buckets.set(bar.time, bar.time - (elapsed % 60) * 60)
      if (daily) counts.set(midnight, (counts.get(midnight) ?? 0) + 30)
    }
    if (daily) buckets.set(bar.time, midnight)
    grouped.set(bar.time, bar)
  }
  let bars = group(
    [...grouped.values()].sort((a, b) => a.time - b.time),
    (b) => buckets.get(b.time) ?? b.time,
  )
  if (index && daily) bars = bars.filter((b) => counts.get(b.time) === regularMinutes(dayKey(b.time)))
  if (interval === '1w')
    bars = group(bars, (b) => b.time - ((new Date(b.time * 1000).getUTCDay() + 6) % 7) * 86400)
  if (!bars.length) fail('unavailable')
  return bars
}
