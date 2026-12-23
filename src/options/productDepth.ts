import type { DataResponse, OptionContract, Quote, Source } from '../../shared/model.ts'
import { historyDate } from '../../shared/optionHistory.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { get, marketUrl } from '../lib/data.ts'
import { valid } from '../lib/format.ts'
import { closestStrike, positive, seriesRows, visibleStrikes, type SeriesRow } from './chain.ts'
import { target as contractTarget } from './contractLinks.ts'
import { expirationTime, intrinsic, modelValue, normalCdf, YEAR_SECONDS } from './payoff.ts'

export const depthSides = ['Calls', 'Puts', 'Out of the money', 'Average', 'All'] as const
export type DepthSide = (typeof depthSides)[number]
export const depthMetrics = {
  mark: ['Mark', '$ midpoint'],
  last: ['Last', '$ last trade'],
  intrinsic: ['Intrinsic value', '$ per unit'],
  extrinsic: ['Extrinsic value', '$ mark − intrinsic'],
  iv: ['Implied volatility', '% annualized'],
  volume: ['Volume', 'contracts'],
  openInterest: ['Open interest', 'contracts'],
  delta: ['Delta', '$ per $1 move'],
  gamma: ['Gamma', 'Δ per $1 move'],
  theta: ['Theta', '$ per day'],
  vega: ['Vega', '$ per IV point'],
  rho: ['Rho · model', '$ per rate point'],
  theoretical: ['Theoretical price · model', '$ per unit'],
  itm: ['Expire ITM · model', '% at expiry'],
  otm: ['Expire OTM · model', '% at expiry'],
  touch: ['Touch strike · model', '% by expiry'],
} as const
export type DepthMetric = keyof typeof depthMetrics
export const maxDepthDates = 3
export type DepthSeries = {
  date: string
  at: number
  rows: Map<number, SeriesRow>
  ambiguous: number
  strikes: number[]
}
export type DepthSnapshot = {
  series: DepthSeries[]
  spot: number | null
  spotTime: number | null
  closeDate?: string
  at: number
}

const invalid = () => new Error('Cannot verify this option snapshot.')
function verify<T>(response: DataResponse<T[]>, source: Source, limit: number) {
  if (
    response?.source !== source ||
    !Number.isSafeInteger(response.at) ||
    !positive(response.at) ||
    response.at > 1e11 ||
    !Array.isArray(response.data) ||
    response.data.length > limit
  )
    throw invalid()
  return response.data
}
export async function depthDates(source: Source, symbol: string, asOf: number, signal: AbortSignal) {
  signal.throwIfAborted()
  if (!isSymbol(symbol)) throw invalid()
  const response = await get<DataResponse<string[]>>(
    marketUrl(source, 'expirations', { symbol }),
    signal,
  )
  signal.throwIfAborted()
  const dates = verify(response, source, 1000)
  if (!dates.every(historyDate)) throw invalid()
  return [...new Set(dates)].filter((d) => expirationTime(d) > asOf).sort()
}
export function prepareSeries(
  response: DataResponse<OptionContract[]>,
  source: Source,
  symbol: string,
  date: string,
): DepthSeries {
  const raw = verify(response, source, 4000)
  if (
    raw.some(
      (c) =>
        !c ||
        c.underlying !== symbol ||
        c.expiration !== date ||
        typeof c.symbol !== 'string' ||
        !c.symbol.trim() ||
        c.symbol.length > 96 ||
        !['call', 'put'].includes(c.type) ||
        !positive(c.strike) ||
        c.strike > 1e9,
    )
  )
    throw invalid()
  const { rows, ambiguous } = seriesRows(raw, symbol, date)
  // Keep blocked strikes in the axis so a duplicate contract creates a gap.
  const strikes = [...new Set(raw.map((c) => c.strike))].sort((a, b) => a - b)
  return { date, at: response.at, rows: new Map(rows.map((r) => [r.strike, r])), ambiguous, strikes }
}

// One complete, frozen comparison. Never mix chains from a failed refresh or a prior symbol.
export async function readDepth(
  source: Source,
  symbol: string,
  quote: Quote | null,
  at: number,
  listed: string[],
  dates: string[],
  signal: AbortSignal,
): Promise<DepthSnapshot> {
  if (
    !isSymbol(symbol) ||
    !dates.length ||
    dates.length > maxDepthDates ||
    new Set(dates).size !== dates.length ||
    dates.some((d) => !listed.includes(d) || !historyDate(d) || !(expirationTime(d) > at))
  )
    throw invalid()
  const hasSpot = quote?.symbol === symbol && positive(quote.last) && quote.last <= 1e9
  const snapshot: DepthSnapshot = {
    series: [],
    at,
    spot: hasSpot ? quote.last : null,
    spotTime: hasSpot ? quote.lastTime : null,
    closeDate: hasSpot ? quote.closeDate : undefined,
  }
  for (const date of dates) {
    signal.throwIfAborted()
    const response = await get<DataResponse<OptionContract[]>>(
      marketUrl(source, 'chain', { symbol, expiration: date }),
      signal,
    )
    signal.throwIfAborted()
    snapshot.series.push(prepareSeries(response, source, symbol, date))
  }
  return snapshot
}

export function depthWindow(series: DepthSeries[], center: number | null, count: number) {
  const all = [...new Set(series.flatMap((s) => s.strikes))]
    .sort((a, b) => a - b)
    .map((strike) => ({ strike }))
  const nearest = closestStrike(all, center)
  const strikes = visibleStrikes(all, nearest, count).map((r) => r.strike)
  return { all, strikes, nearest: all[nearest]?.strike }
}
export function depthAge(t: number | null | undefined, now: number, threshold = 900) {
  if (!positive(t) || t > 1e11) return 'Time unknown'
  if (t > now + 5) return 'Clock ahead'
  if (now - t > threshold) return threshold === 900 ? 'Over 15 min old' : 'Over 90 s old'
  return ''
}
export function bookTime(c: OptionContract) {
  return positive(c.bidTime) && positive(c.askTime) ? Math.min(c.bidTime, c.askTime) : null
}
function midpoint(c: OptionContract) {
  return valid(c.bid) && c.bid >= 0 && positive(c.ask) && c.bid <= c.ask ? (c.bid + c.ask) / 2 : null
}
function modeled(c: OptionContract, metric: DepthMetric, spot: number, years: number) {
  if (!positive(c.iv) || !positive(years)) return null
  const width = c.iv * Math.sqrt(years)
  if (!positive(width)) return null
  const logRatio = Math.log(spot / c.strike)
  const sign = c.type === 'call' ? 1 : -1
  const itm = normalCdf(sign * (logRatio / width - width / 2))
  switch (metric) {
    case 'itm':
      return 100 * itm
    case 'otm':
      return 100 * (1 - itm)
    case 'rho':
      return (sign * c.strike * years * itm) / 100
    case 'theoretical':
      return modelValue(c.type, spot, c.strike, years, c.iv)
    case 'touch': {
      // First passage to the strike by log(S_t / S_0) with drift -sigma^2 / 2.
      // Reflect downward crossings; the exponential factor is S_0 / K either way.
      if (spot === c.strike) return 100
      const a = Math.abs(logRatio) / width
      const drift = (Math.sign(logRatio) * width) / 2
      return 100 * Math.min(1, normalCdf(drift - a) + (spot / c.strike) * normalCdf(-drift - a))
    }
    default:
      return null
  }
}
export function depthValue(c: OptionContract, metric: DepthMetric, spot: number | null, at: number) {
  switch (metric) {
    case 'mark':
      return midpoint(c)
    case 'last':
      return positive(c.last) ? c.last : null
    case 'iv':
      return positive(c.iv) ? c.iv * 100 : null
    case 'volume':
    case 'openInterest': {
      const count = c[metric]
      return count !== null && Number.isSafeInteger(count) && count >= 0 ? count : null
    }
    case 'delta':
      return valid(c.delta) &&
        Math.abs(c.delta) <= 1 &&
        (c.type === 'call' ? c.delta >= 0 : c.delta <= 0)
        ? c.delta
        : null
    case 'gamma':
    case 'vega':
      return valid(c[metric]) && c[metric] >= 0 ? c[metric] : null
    case 'theta':
      return valid(c.theta) ? c.theta : null
    default: {
      if (!positive(spot)) return null
      const value = intrinsic(c.type, spot, c.strike)
      if (metric === 'intrinsic') return value
      const mid = midpoint(c)
      if (metric === 'extrinsic') return mid === null ? null : mid - value
      return modeled(c, metric, spot, (expirationTime(c.expiration) - at) / YEAR_SECONDS)
    }
  }
}
type LineSide = Exclude<DepthSide, 'All'>
export function depthsAt(
  row: SeriesRow | undefined,
  side: LineSide,
  strike: number,
  snapshot: DepthSnapshot,
  upper: DepthMetric,
  lower: DepthMetric,
) {
  const { spot, at } = snapshot
  const contracts: OptionContract[] = []
  let issue = ''
  const right =
    side === 'Calls' || (side === 'Out of the money' && positive(spot) && strike > spot) ? 'call' : 'put'
  if (side === 'Out of the money' && !positive(spot)) issue = 'Spot unavailable'
  else if (side === 'Out of the money' && strike === spot) issue = 'At the money'
  else if (side === 'Average') {
    if (!row?.call || !row.put) issue = 'Both sides required'
    else if (!positive(row.call.multiplier) || row.call.multiplier !== row.put.multiplier)
      issue = 'Unmatched multipliers'
    else {
      // Standard and weekly roots can share an underlying, date and strike.
      // Strip the 15-character OCC suffix only after verifying each identity.
      const call = contractTarget(row.call)
      const put = contractTarget(row.put)
      if (!call || !put || call.code.slice(0, -15) !== put.code.slice(0, -15)) issue = 'Unmatched series'
      else contracts.push(row.call, row.put)
    }
  } else if (!row?.[right]) issue = 'No unique ' + right
  else contracts.push(row[right])
  function value(metric: DepthMetric) {
    if (!contracts.length) return null
    let sum = 0
    for (const c of contracts) {
      const v = depthValue(c, metric, spot, at)
      if (!valid(v) || Math.abs(v) > Number.MAX_SAFE_INTEGER) return null
      sum += v
    }
    return sum / contracts.length
  }
  return { contracts, issue, upper: value(upper), lower: value(lower) }
}
export function depthLines(
  snapshot: DepthSnapshot,
  strikes: number[],
  side: DepthSide,
  upper: DepthMetric,
  lower: DepthMetric,
) {
  const sides: LineSide[] = side === 'All' ? ['Calls', 'Puts'] : [side]
  return snapshot.series.flatMap((s) =>
    sides.map((type) => ({
      date: s.date,
      type,
      dashed: type === 'Puts' && side === 'All',
      samples: strikes.map((strike) =>
        depthsAt(s.rows.get(strike), type, strike, snapshot, upper, lower),
      ),
    })),
  )
}
