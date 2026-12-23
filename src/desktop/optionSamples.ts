import type { HistoryDay, HistorySamples, QuoteTick, Series } from '../../shared/optionHistory.ts'
import { regularMinutes } from '../../shared/sessions.ts'
import { expirationTime, modelValue, YEAR_SECONDS } from '../options/payoff.ts'

export const premiumSources = ['Last', 'Bid', 'Ask', 'Mark'] as const
export type PremiumSource = (typeof premiumSources)[number]
export const sampleIntervals = [0, 1, 5, 15, 30, 60] as const
export type SampleInterval = (typeof sampleIntervals)[number]
export type SampleOptions = {
  price: PremiumSource
  minutes: SampleInterval
  extended: boolean
  atOpen: boolean
}
export type PremiumBar = {
  start: number
  end: number
  extended: boolean
  count: number
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  prints: number
  volume: number | null
}

export function chartQuote(row: QuoteTick, kind: Exclude<PremiumSource, 'Last'>) {
  if (row.bid !== null && row.ask !== null && row.bid > row.ask) return null
  const bid = row.bidSize === 0 ? null : row.bid
  const ask = row.askSize === 0 ? null : row.ask
  if (kind === 'Bid') return bid
  if (kind === 'Ask') return ask
  return bid === null || ask === null ? null : (bid + ask) / 2
}

const minute = 60_000
export function chartSamples(day: HistoryDay): HistorySamples {
  return (
    day.samples ?? {
      trades: day.trade.data ? [day.trade.data] : [],
      quotes: day.quote.data ? [day.quote.data] : [],
    }
  )
}

// Only one selected trading date is in view. There is no interpolation between
// prints, between quote sides, or between the two comparison dates.
export function sampleBars(day: HistoryDay, options: SampleOptions): PremiumBar[] {
  const { trades, quotes } = chartSamples(day)
  const close = expirationTime(day.date) * 1000
  const open = close - regularMinutes(day.date) * minute
  const duration = options.minutes * minute
  const origin = options.atOpen && !options.extended ? open : 0
  const groups = new Map<number, PremiumBar>()
  function group(time: number) {
    const extended = time < open || time >= close
    if (!options.extended && extended) return
    // Split a partial hour at the session boundary so a premarket print
    // cannot move the regular trading hours candle.
    const slot = duration ? origin + Math.floor((time - origin) / duration) * duration : time
    const start = time >= close ? Math.max(slot, close) : time >= open ? Math.max(slot, open) : slot
    let bar = groups.get(start)
    if (!bar) {
      bar = {
        start,
        end: time,
        extended,
        open: null,
        high: null,
        low: null,
        close: null,
        count: 0,
        prints: 0,
        volume: null,
      }
      groups.set(start, bar)
    }
    return bar
  }
  function mark(bar: PremiumBar, time: number, price: number) {
    bar.open ??= price
    bar.high = Math.max(bar.high ?? price, price)
    bar.low = Math.min(bar.low ?? price, price)
    bar.close = price
    bar.end = time
    bar.count++
  }
  for (const t of trades) {
    const bar = group(t.time)
    if (!bar) continue
    const volume = (bar.volume ?? 0) + t.size
    bar.volume = (bar.prints && bar.volume === null) || !Number.isSafeInteger(volume) ? null : volume
    bar.prints++
    // A volume-only bin ends at the last print. A usable quote below takes
    // precedence for the plotted price and the time of its theoretical value.
    bar.end = t.time
    if (options.price === 'Last') mark(bar, t.time, t.price)
  }
  if (options.price !== 'Last') {
    for (const q of quotes) {
      const bar = group(q.time)
      if (!bar) continue
      const value = chartQuote(q, options.price)
      if (value !== null) mark(bar, q.time, value)
    }
  }
  return [...groups.values()]
    .filter((bar) => bar.count || (duration && bar.prints))
    .sort((a, b) => a.start - b.start)
}

export function sampleModel(series: Series, time: number, spot: number, ivPercent: number) {
  if (
    /\d/.test(series.root) ||
    !Number.isFinite(time) ||
    !Number.isFinite(spot) ||
    spot <= 0 ||
    spot > 1e8 ||
    !Number.isFinite(ivPercent) ||
    ivPercent <= 0 ||
    ivPercent > 1000
  )
    return null
  const years = (expirationTime(series.expiry) - time / 1000) / YEAR_SECONDS
  if (!Number.isFinite(years) || years < 0) return null
  const value = modelValue(
    series.right === 'Call' ? 'call' : 'put',
    spot,
    series.strike,
    years,
    ivPercent / 100,
  )
  return Number.isFinite(value) ? value : null
}

// Only invoked by the December 2026 simulated fixture. The most recent trade
// and quote match its comparison marks. None of these enter an Aries result.
export function simulatedSamples(
  date: string,
  open: number,
  close: number,
  last: number,
): HistorySamples {
  const start = Date.parse(date + 'T14:30:00Z')
  const round = (n: number) => Math.max(0.01, Math.round(100 * n) / 100)
  const trades = Array.from({ length: 44 }, (_, i) => {
    const t = Math.max(0, i - 1) / 42
    const price =
      i === 43
        ? close
        : round((open + (close - open) * t) * (1 + 0.059 * Math.sin(t * 13) - 0.053 * Math.sin(t * 37)))
    return {
      time: i === 0 ? start - 11 * minute : Math.round(start + (last - start) * t),
      price,
      size: i === 43 ? 3 : 1 + ((i * 7) % 11),
    }
  })
  const quotes = trades.map(({ time, price }, i) => ({
    time: i === 1 ? time : time - 3000,
    bid: round(price * 0.96),
    ask: round(price * 1.04),
    bidSize: 12,
    askSize: 10,
  }))
  return { trades, quotes }
}
