import type { Bar, Interval } from '../../shared/model.ts'
import { rollingMean } from './indicatorMath.ts'
import { validMacdPeriods } from './settings.ts'

export const isIntraday = (interval: Interval) => interval !== '1d' && interval !== '1w'

const eastern: Intl.DateTimeFormatOptions = { timeZone: 'America/New_York' }
const sessionDate = new Intl.DateTimeFormat('en-US', {
  ...eastern,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
const wallTime = new Intl.DateTimeFormat('en-US', {
  ...eastern,
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})
const dayOptions: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
const shortDay = new Intl.DateTimeFormat('en-US', { ...eastern, ...dayOptions })
const barDay = new Intl.DateTimeFormat('en-US', { ...eastern, ...dayOptions, year: 'numeric' })
const calendarDay = new Intl.DateTimeFormat('en-US', { ...dayOptions, year: 'numeric', timeZone: 'UTC' })

export function formatTime(time: number, intraday: boolean) {
  const ms = time * 1000
  return intraday ? barDay.format(ms) + '  ' + wallTime.format(ms) + ' ET' : calendarDay.format(ms)
}

// A 19:00 ET print can fall on the next UTC day. Date labels belong on
// the first loaded bar of a new Eastern trading date, not at UTC midnight.
export function sessionStarts(bars: readonly Bar[]) {
  const starts = new Set<number>()
  let previous = ''
  for (const bar of bars) {
    const date = sessionDate.format(bar.time * 1000)
    if (date !== previous) starts.add(bar.time)
    previous = date
  }
  return starts
}

export function intradayTick(time: number, newDay: boolean) {
  return (newDay ? shortDay : wallTime).format(time * 1000)
}

export { prepareBars } from '../lib/prepareBars.ts'

export function movingAverage(
  bars: readonly Pick<Bar, 'time' | 'close'>[],
  period: number,
  kind: 'sma' | 'ema',
) {
  if (!Number.isSafeInteger(period) || period < 1)
    throw new RangeError('Expected a positive integer period')
  const result = new Map<number, number>()
  const next = rollingMean(period, kind === 'ema' ? 2 / (period + 1) : 0)
  for (let i = 0; i < bars.length; i++) {
    const { close, time } = bars[i]
    const value = next(close, i >= period ? bars[i - period].close : 0)
    if (Number.isFinite(value)) result.set(time, value)
  }
  return result
}

export interface MacdPoint {
  value: number
  signal: number | null
  diff: number | null
}

export function macd(bars: readonly Bar[], fast: number, slow: number, signal: number) {
  if (!validMacdPeriods(fast, slow, signal)) throw new RangeError('Invalid MACD lengths')
  const fastLine = movingAverage(bars, fast, 'ema')
  const slowLine = movingAverage(bars, slow, 'ema')
  const values = Array.from(slowLine, ([time, value]) => ({ time, close: fastLine.get(time)! - value }))
  // Signal starts on the first complete window of MACD values. Never pad missing values with zeros.
  const signalLine = movingAverage(values, signal, 'ema')
  const points = new Map<number, MacdPoint>()
  for (const { time, close: value } of values) {
    const avg = signalLine.get(time) ?? null
    points.set(time, { value, signal: avg, diff: avg == null ? null : value - avg })
  }
  return points
}

// Use typical price for each bar. Once a bar lacks volume, a cumulative VWAP
// cannot be computed reliably again until the next New York trading date.
export function sessionVWAP(bars: readonly Bar[], breakAfter?: Set<number>) {
  const result = new Map<number, number>()
  let lastTime: number | null = null
  let day = ''
  let weight = 0
  let turnover = 0
  let complete = true
  for (const { time, high, low, close, volume } of bars) {
    const current = sessionDate.format(time * 1000)
    if (day !== current) {
      if (lastTime !== null) breakAfter?.add(lastTime)
      day = current
      turnover = weight = 0
      complete = true
    }
    if (volume === null) complete = false
    if (!complete || volume === null) continue
    turnover += ((high + low + close) / 3) * volume
    weight += volume
    if (weight > 0) {
      result.set(time, turnover / weight)
      lastTime = time
    }
  }
  return result
}

export function priceDigits(price: number) {
  return price >= 1 ? 2 : 4
}
