import type { Bar, Source } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { sessionSegments } from '../charts/aggregation.ts'
import { trueRanges } from '../charts/indicatorMath.ts'
import { Amount } from './amount.ts'

export type PriceKind = 'range' | 'renko'
export type HistorySource = Source | 'local'
export const references = { '1m': 7, '1h': 7, '1d': 14 } as const
export type Reference = keyof typeof references
export const historySchema = 'symbol,interval,time,open,high,low,close'
export const historyBytes = 4 * 1024 * 1024
const maxBars = 50_000
const date = (seconds: number) => new Date(seconds * 1000).toISOString().slice(0, 10)
const day = 86400
const numeric = /^(?:0|[1-9]\d{0,6})(?:\.\d{1,6})?$/
const usd = 1_000_000
export const validTickCount = (count: string) =>
  /^[1-9]\d{0,3}$/.test(count) && +count >= 5 && +count <= 1000

export interface AtrReference {
  source: HistorySource
  symbol: string
  day: string
  interval: Reference
  first: string
  last: string
  count: number
  expected: number
  mean: number
}
export type PriceStep =
  | { method: 'ticks'; count: number; size: number; target: number }
  | { method: 'atr'; reference: AtrReference; factor: number; target: number }

export function tickStep(count: string, size: string): PriceStep | string {
  if (!validTickCount(count)) return 'Use 5 to 1,000 whole price ticks.'
  if (!numeric.test(size) || +size <= 0)
    return 'Enter the USD value of one price tick with up to six decimals.'
  // Multiply integer millionths so a tick like 0.07 cannot produce a
  // seventh fractional digit when used as a Range or Renko target.
  const target = (Math.round(+size * usd) * +count) / usd
  if (target > usd) return 'Choose a smaller step. The maximum is 1,000,000 USD.'
  return { method: 'ticks', count: +count, size: +size, target }
}

export function atrStep(reference: AtrReference, factor: string): PriceStep | string {
  if (!numeric.test(factor) || +factor <= 0 || +factor > 1000)
    return 'Use a positive multiplier up to 1,000 with up to six decimals.'
  const micros = reference.mean * +factor * usd
  const target = Math.round(micros + Number.EPSILON * micros) / usd
  if (!(target > 0 && target <= usd))
    return 'Choose a multiplier that gives a step from 0.000001 to 1,000,000 USD.'
  return { method: 'atr', reference, factor: +factor, target }
}

// The one-day execution capture is the clock. Never derive a reference from
// browser time, the newest historical candle or the replay's unplayed prints.
function referenceWindow(captureDay: string, interval: Reference) {
  const end = Date.parse(captureDay + 'T00:00:00Z') / 1000
  const start = end - references[interval] * day
  if (
    !Number.isSafeInteger(start) ||
    date(end) !== captureDay ||
    date(start) < '2021-01-01' ||
    captureDay > '2028-12-31'
  )
    throw Error('ATR needs a print date within the supported 2021–2028 US session calendar.')
  return { start, end }
}

/** Regular-session bucket starts and their actual close times. The last
 * hourly bucket can be short. A daily label is a UTC trading date. */
function slots(start: number, end: number, interval: Reference) {
  const result = new Map<number, number>()
  for (let t = start; t < end; t += day) {
    const session = sessionSegments(t + 43200, 'regular')[0]
    if (!session) continue
    if (interval === '1d') result.set(t, session.end)
    else {
      const width = interval === '1m' ? 60 : 3600
      for (let stamp = session.start; stamp < session.end; stamp += width)
        result.set(stamp, Math.min(stamp + width, session.end))
    }
  }
  return result
}

export function atrReference(
  source: HistorySource,
  symbol: string,
  captureDay: string,
  interval: Reference,
  bars: readonly Bar[],
  asOf?: number,
): AtrReference {
  const { start, end } = referenceWindow(captureDay, interval)
  if (
    (source !== 'local' && source !== 'aries' && source !== 'public' && source !== 'demo') ||
    !isSymbol(symbol) ||
    !Array.isArray(bars) ||
    bars.length > maxBars ||
    (source !== 'local' && (!Number.isSafeInteger(asOf) || !asOf || asOf < 0))
  )
    throw Error('Check the reference symbol, observation time and history size.')
  const schedule = slots(start, end, interval)
  const accepted: Bar[] = []
  let prior = -1
  for (const bar of bars) {
    if (!bar || !Number.isSafeInteger(bar.time) || bar.time <= prior)
      throw Error('Reference bars need unique times in ascending order.')
    prior = bar.time
    if (bar.time < start || bar.time >= end) continue
    const stamp = interval === '1d' ? Math.floor(bar.time / day) * day : bar.time
    const close = schedule.get(stamp)
    if (!close || (accepted.length && stamp <= accepted.at(-1)!.time))
      throw Error('Use unique regular-session bar starts for the selected interval.')
    if (asOf !== undefined && close > asOf) continue
    const { open, high, low, close: price } = bar
    if (
      ![open, high, low, price].every((n) => Number.isFinite(n) && n > 0 && n <= 1e8) ||
      high < Math.max(open, price) ||
      low > Math.min(open, price)
    )
      throw Error('Invalid OHLC prices in the reference window.')
    accepted.push({ ...bar, time: stamp })
  }
  const count = accepted.length
  const last = accepted.at(-1)
  const latest = [...schedule.keys()].at(-1)
  if (!last || !latest || count < 2 || date(last.time) !== date(latest))
    throw Error(
      `Found ${count} of ${schedule.size} prior ${interval} bars. Need at least two, including the last scheduled session${latest ? ' (' + date(latest) + ')' : ''}. Try another interval.`,
    )
  // The first observation seeds with its high-low. Each subsequent true
  // range uses the previous observed close, including overnight price gaps.
  const sum = new Amount()
  // Resolve decimal subtraction noise at the same eight-place precision
  // used by the tape before rounding the final target to six places.
  for (const range of trueRanges(accepted)) sum.add(Number(range.toFixed(8)))
  if (!(sum.value > 0)) throw Error('The prior bars have zero range. Try another interval.')
  return {
    source,
    symbol,
    day: captureDay,
    interval,
    first: date(accepted[0].time),
    last: date(last.time),
    count,
    expected: schedule.size,
    mean: sum.value / count,
  }
}

export function readReference(text: string, symbol: string, interval: Reference): Bar[] {
  if (text.length > historyBytes) throw Error('Use a reference CSV up to 4 MiB.')
  const lines = text.trim().split(/\r?\n/)
  if (lines[0] !== historySchema || lines.length < 2 || lines.length > maxBars + 1)
    throw Error('Check the reference CSV header and include 1 to 50,000 bars.')
  const positive = /^(?:0|[1-9]\d{0,8})(?:\.\d{1,8})?$/
  return lines.slice(1).map((line, i) => {
    const [ticker, frame, raw, ...prices] = line.split(',')
    if (ticker !== symbol || frame !== interval)
      throw Error(`Row ${i + 2} must match ${symbol} and ${interval}.`)
    const stamp = interval === '1d' ? raw + 'T00:00:00Z' : raw
    const time = Date.parse(stamp)
    if (
      !Number.isSafeInteger(time) ||
      new Date(time).toISOString().replace('.000Z', 'Z') !== stamp ||
      prices.length !== 4 ||
      prices.some((value) => !positive.test(value) || +value <= 0)
    )
      throw Error(`Check the time and four positive prices on row ${i + 2}.`)
    const [open, high, low, close] = prices.map(Number)
    return { time: time / 1000, open, high, low, close, volume: null }
  })
}
