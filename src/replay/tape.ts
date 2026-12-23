import type { Bar, Interval, Source } from '../../shared/model.ts'
import { regularMinutes, tradingDay } from '../../shared/sessions.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { candles, tickers } from '../strategy/scan.ts'
import { maxBars } from '../strategy/script.ts'

export const basketCap = 6
export const periods = ['1m', '5m', '15m', '1h', '1d'] as const
export type Resolution = (typeof periods)[number]
export type Feed = Source | 'file'
export interface ReplayTape {
  source: Feed
  daily: boolean
  period: Resolution | 'CSV'
  frames: number[]
  data: ReadonlyMap<string, readonly Bar[]>
}

export function symbolsFor(text: string) {
  let symbols: string[]
  try {
    symbols = tickers(text.split(/[\s,]+/))
  } catch {
    throw Error('Use one to six distinct ticker symbols.')
  }
  if (symbols.length > basketCap) throw Error('Choose up to six distinct symbols.')
  return symbols
}
export const isoDay = (t: number) => new Date(t * 1000).toISOString().slice(0, 10)
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})
export function wallTime(t: number) {
  return clock.format(t * 1000)
}
export const displayFrame = (t: number, daily: boolean) =>
  daily ? isoDay(t) : tradingDay(t) + ' · ' + wallTime(t) + ' ET'

// Compute the opening instant from New York noon, so both sides of a daylight
// saving transition and the known short sessions use their own UTC offset.
export function replaySessionHours(day: string) {
  const noon = Date.parse(day + 'T12:00Z') / 1000
  const [h, m] = wallTime(noon).split(':').map(Number)
  const open = noon + (570 - 60 * h - m) * 60
  return { open, close: open + regularMinutes(day) * 60 }
}
const seconds = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600 }
function normalize(input: readonly Bar[], period: ReplayTape['period'], daily: boolean) {
  if (!input.length || input.length > maxBars) throw Error('Expected one to 2,500 bars per symbol.')
  let prior = -1,
    prevClose = -1
  let start: ReturnType<typeof replaySessionHours> | undefined
  let date = ''
  return input.map((bar) => {
    if (
      !bar ||
      !Number.isSafeInteger(bar.time) ||
      bar.time <= prior ||
      bar.time < 1 ||
      bar.time >= 253402214400 ||
      [bar.open, bar.close, bar.high, bar.low].some((v) => !Number.isFinite(v) || v <= 0 || v > 1e8) ||
      bar.high < Math.max(bar.open, bar.close) ||
      bar.low > Math.min(bar.open, bar.close) ||
      (bar.volume !== null && (!Number.isFinite(bar.volume) || bar.volume < 0))
    )
      throw Error('Check bar timestamps, prices, order and volume.')
    prior = bar.time
    let time = bar.time
    if (daily) time = Math.floor(bar.time / 86400) * 86400
    else if (period !== 'CSV' && period !== '1d') {
      const key = tradingDay(time)
      if (!start || date !== key) {
        date = key
        start = replaySessionHours(key)
      }
      const step = seconds[period]
      if (time < start.open || time >= start.close || (time - start.open) % step !== 0)
        throw Error('Bars must be aligned to the regular session.')
      time = Math.min(start.close, time + step)
    }
    if (time <= prevClose) throw Error('Duplicate or reversed bar times.')
    prevClose = time
    return { ...bar, time }
  })
}
export function makeTape(
  source: Feed,
  period: ReplayTape['period'],
  dataset: Map<string, Bar[]>,
): ReplayTape {
  if (!dataset.size || dataset.size > basketCap) throw Error('Choose one to six symbols.')
  if ((source === 'file') !== (period === 'CSV')) throw Error('Replay data source mismatch.')
  const all = Array.from(dataset.values()).flat()
  const daily = period === '1d' || (period === 'CSV' && all.every((b) => b.time % 86400 === 0))
  if (period === 'CSV' && !daily && all.some((b) => b.time % 86400 === 0 || b.time % 60 !== 0))
    throw Error('Use either daily dates or intraday bar ends at whole minutes. Do not mix them.')
  const data = new Map<string, Bar[]>()
  for (const [symbol, items] of dataset) {
    if (!isSymbol(symbol)) throw Error('Invalid ticker in the replay.')
    data.set(symbol, normalize(items, period, daily))
  }
  return mergeTape(source, period, daily, data)
}
function mergeTape(
  source: Feed,
  period: ReplayTape['period'],
  daily: boolean,
  data: Map<string, Bar[]>,
): ReplayTape {
  const union = new Set<number>()
  for (const items of data.values()) for (const b of items) union.add(b.time)
  const frames = [...union].sort((a, b) => a - b)
  if (frames.length < 2) throw Error('At least two distinct bar times are needed.')
  return { source, period, daily, frames, data }
}
export function fileTape(csv: string) {
  return makeTape('file', 'CSV', candles(csv))
}
// All reads, including chart axes and marks for orders, go through this
// upper bound. A symbol cannot borrow a bar from a different series.
export function knownBars(tape: ReplayTape, symbol: string, at: number, limit = maxBars) {
  const bars = tape.data.get(symbol)
  if (!bars || !Number.isInteger(at) || at < 0 || at >= tape.frames.length) return []
  let lo = 0,
    hi = bars.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (bars[mid].time <= tape.frames[at]) lo = mid + 1
    else hi = mid
  }
  return bars.slice(Math.max(0, lo - limit), lo)
}
export function jump(tape: ReplayTape, day: string, clockText: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || (!tape.daily && !/^([01][0-9]|2[0-3]):[0-5]\d$/.test(clockText)))
    return -1
  const midnight = Date.parse(day + 'T00:00Z') / 1000
  if (!Number.isFinite(midnight) || isoDay(midnight) !== day) return -1
  // Match the exact wall-clock date, choosing the last completed bar at or
  // before the requested time. Never round forward into an unseen bar.
  if (tape.daily) return tape.frames.indexOf(midnight)
  let index = -1
  for (let i = 0; i < tape.frames.length; i++) {
    const t = tape.frames[i]
    if (t < midnight || t >= midnight + 2 * 86400 || tradingDay(t) !== day) continue
    if (wallTime(t) <= clockText) index = i
  }
  return index
}

const waitForNext = (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    function stop() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, 1250)
    signal.addEventListener('abort', stop, { once: true })
  })
export async function loadBasket(
  source: Source,
  input: string,
  period: Resolution,
  signal: AbortSignal,
  read: (source: Source, symbol: string, period: Interval, signal: AbortSignal) => Promise<Bar[]>,
  progress: (symbol: string, index: number, total: number) => void,
  pace = waitForNext,
) {
  const symbols = symbolsFor(input)
  const data = new Map<string, Bar[]>()
  for (const [i, symbol] of symbols.entries()) {
    signal.throwIfAborted()
    if (source !== 'demo' && i) await pace(signal)
    signal.throwIfAborted()
    progress(symbol, i + 1, symbols.length)
    let bars: Bar[]
    try {
      bars = await read(source, symbol, period, signal)
    } catch (e) {
      signal.throwIfAborted()
      const note = e instanceof Error ? e.message : ''
      if (/429|budget|limit|throttl|too many|busy/i.test(note))
        throw Error('Stopped at a data limit. Wait before trying again.', { cause: e })
      throw Error('History unavailable for ' + symbol + '. Check the symbol or connection.', {
        cause: e,
      })
    }
    signal.throwIfAborted()
    // The shared reader removes the newest Aries bar. The frozen demo also
    // ends mid-session, so exclude its last aggregate on the replay path.
    if (source === 'demo') bars = bars.slice(0, -1)
    if (!bars.length) throw Error('No completed bars for ' + symbol + '. Try another interval.')
    // Validate each result before consuming another request.
    data.set(symbol, normalize(bars, period, period === '1d'))
  }
  return mergeTape(source, period, period === '1d', data)
}
