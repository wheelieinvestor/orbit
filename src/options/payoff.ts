import { regularMinutes } from '../../shared/sessions.ts'
import type { OptionContract } from '../../shared/model.ts'

export type Right = OptionContract['type']
export type Direction = 'buy' | 'sell'

/** A frozen simulated entry, independent of later changes to a quoted contract. */
export interface Leg {
  symbol: string
  type: Right
  strike: number
  side: Direction
  quantity: number
  price: number
  multiplier: number
  assumedMultiplier: boolean
  iv: number | null
  quotedAt: number | null
}

// A spot leg belongs to the scenario, never to a contract or an order.
// Positive quantity means long shares, negative quantity means short shares.
export interface Shares {
  quantity: number
  basis: number
}
export function sharePnl(shares: Shares | null, spot: number) {
  return shares ? shares.quantity * (spot - shares.basis) : 0
}

export interface ZeroInterval {
  start: number
  end: number
}

export interface ExpiryProfile {
  /** Positive outlay means cash paid, negative outlay means a credit. */
  outlay: number
  maxGain: number
  maxLoss: number
  zeros: ZeroInterval[]
}

export interface Scenario {
  years: number
  /** Percentage point move expressed as a fraction. 0.05 adds 5 points to each leg's IV. */
  ivShift: number
  /** Override per-leg volatility with a common hypothetical volatility. */
  flatIv: number | null
  /** Continuous, annualized risk-free rate and dividend yield. */
  rate: number
  yieldRate: number
}

export function signedUnits(leg: Leg) {
  return leg.quantity * leg.multiplier * (leg.side === 'buy' ? 1 : -1)
}

export function intrinsic(type: Right, price: number, strike: number) {
  return Math.max(0, type === 'call' ? price - strike : strike - price)
}

export function expiryPnl(legs: readonly Leg[], spot: number, shares: Shares | null = null) {
  return legs.reduce(
    (sum, leg) => sum + signedUnits(leg) * (intrinsic(leg.type, spot, leg.strike) - leg.price),
    sharePnl(shares, spot),
  )
}

// The payoff is affine between strikes. Its extrema are at zero, strikes and
// the right-hand tail. A finite chart window cannot find all of these.
export function profile(legs: readonly Leg[], shares: Shares | null = null): ExpiryProfile {
  const knots = [...new Set([0, ...legs.map((leg) => leg.strike)])].sort((a, b) => a - b)
  const values = knots.map((x) => expiryPnl(legs, x, shares))
  const tailSlope = legs.reduce(
    (sum, leg) => sum + (leg.type === 'call' ? signedUnits(leg) : 0),
    shares?.quantity ?? 0,
  )
  const zeros: ZeroInterval[] = []
  const eps = 1e-7
  const add = (start: number, end = start) => {
    const prev = zeros.at(-1)
    if (prev && start <= prev.end + eps) prev.end = Math.max(prev.end, end)
    else zeros.push({ start, end })
  }
  for (let i = 0; i < knots.length; i++) {
    const x = knots[i],
      y = values[i]
    const atZero = Math.abs(y) < eps
    if (i + 1 === knots.length) {
      if (atZero) add(x, tailSlope === 0 ? Infinity : x)
      else if (y * tailSlope < 0) add(x - y / tailSlope)
      continue
    }
    const next = values[i + 1]
    if (atZero) add(x, Math.abs(next) < eps ? knots[i + 1] : x)
    else if (Math.abs(next) >= eps && y * next < 0) add(x - (y * (knots[i + 1] - x)) / (next - y))
  }
  const outlay = legs.reduce(
    (sum, leg) => sum + signedUnits(leg) * leg.price,
    shares ? shares.quantity * shares.basis : 0,
  )
  return {
    outlay,
    maxGain: tailSlope > 0 ? Infinity : Math.max(0, ...values),
    maxLoss: tailSlope < 0 ? Infinity : Math.max(0, ...values.map((v) => -v)),
    zeros,
  }
}

export function normalCdf(x: number): number {
  // A&S 26.2.17. Evaluate the small tail directly to avoid loss of significance.
  const t = 1 / (1 + 0.2316419 * Math.abs(x))
  const tail =
    (Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x < 0 ? tail : 1 - tail
}

/** European Black–Scholes–Merton estimate. Inputs are nonnegative, except rates. */
export function modelValue(
  type: Right,
  spot: number,
  strike: number,
  years: number,
  volatility: number,
  rate = 0,
  yieldRate = 0,
) {
  if (years <= 0) return intrinsic(type, spot, strike)
  const discountedSpot = spot * Math.exp(-yieldRate * years)
  const discountedStrike = strike * Math.exp(-rate * years)
  if (spot === 0 || volatility <= 0) return intrinsic(type, discountedSpot, discountedStrike)
  const width = volatility * Math.sqrt(years)
  const d1 = (Math.log(spot / strike) + (rate - yieldRate) * years) / width + width / 2
  const d2 = d1 - width
  const sign = type === 'call' ? 1 : -1
  const value = sign * (discountedSpot * normalCdf(sign * d1) - discountedStrike * normalCdf(sign * d2))
  return Math.max(intrinsic(type, discountedSpot, discountedStrike), value)
}

export function scenarioPnl(
  legs: readonly Leg[],
  spot: number,
  params: Scenario,
  shares: Shares | null = null,
): number | null {
  if (params.years <= 0) return expiryPnl(legs, spot, shares)
  let total = sharePnl(shares, spot)
  for (const leg of legs) {
    const vol = params.flatIv ?? leg.iv
    if (vol === null || !Number.isFinite(vol)) return null
    const mark = modelValue(
      leg.type,
      spot,
      leg.strike,
      params.years,
      Math.max(0, vol + params.ivShift),
      params.rate,
      params.yieldRate,
    )
    total += signedUnits(leg) * (mark - leg.price)
  }
  return total
}

// Approximate listed expiration with the scheduled equity close. AM settlement and
// instrument-specific cutoffs require separate contract details.
export function assumedClose(date: string) {
  return regularMinutes(date) === 210 ? 13 : 16
}
export function assumedTimeLabel(date: string) {
  return (assumedClose(date) === 13 ? '1' : '4') + ' pm ET'
}
const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  hourCycle: 'h23',
})
// A risk curve visits the same dates hundreds of times per slider movement.
// The session close for a validated civil date is deterministic in this build.
const expiryCache = new Map<string, number>()
export function expirationTime(date: string): number {
  const known = expiryCache.get(date)
  if (known !== undefined) return known
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NaN
  const utc = Date.parse(date + 'T16:00:00Z')
  if (!Number.isFinite(utc) || new Date(utc).toISOString().slice(0, 10) !== date) return NaN
  const close = utc / 1000 + (assumedClose(date) - Number(eastern.format(utc))) * 3600
  if (expiryCache.size >= 256) expiryCache.delete(expiryCache.keys().next().value!)
  expiryCache.set(date, close)
  return close
}

export const DAY_SECONDS = 86_400
export const YEAR_SECONDS = 365 * DAY_SECONDS

const ymd = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})
export function daysToExpiry(expiration: string, asOf: number) {
  const today = Object.fromEntries(ymd.formatToParts(asOf * 1000).map((p) => [p.type, p.value]))
  const midnight = Date.UTC(+today.year, +today.month - 1, +today.day)
  return Math.round((Date.parse(expiration + 'T00:00:00Z') - midnight) / (1000 * DAY_SECONDS))
}

/** Position-level sensitivities at the selected scenario, using the same model as its curve. */
export function scenarioGreeks(
  legs: readonly Leg[],
  spot: number,
  scenario: Scenario,
  shares: Shares | null = null,
) {
  const { years, rate, yieldRate, flatIv, ivShift } = scenario
  if (years <= 0 || spot <= 0) return null
  const root = Math.sqrt(years)
  const div = Math.exp(-yieldRate * years)
  const carry = Math.exp(-rate * years)
  const values = { delta: shares?.quantity ?? 0, gamma: 0, theta: 0, vega: 0 }
  for (const leg of legs) {
    const vol = flatIv ?? leg.iv
    if (vol === null || !Number.isFinite(vol) || vol + ivShift <= 0) return null
    const sigma = vol + ivShift
    const width = sigma * root
    const d1 = (Math.log(spot / leg.strike) + (rate - yieldRate) * years) / width + width / 2
    const d2 = d1 - width
    const pdf = Math.exp((-d1 * d1) / 2) / Math.sqrt(2 * Math.PI)
    const sign = leg.type === 'call' ? 1 : -1
    const units = signedUnits(leg)
    const delta = sign * div * normalCdf(sign * d1)
    values.delta += units * delta
    values.gamma += (units * div * pdf) / (spot * width)
    values.vega += (units * spot * div * pdf * root) / 100
    const theta =
      (-spot * div * pdf * sigma) / (2 * root) -
      sign * rate * leg.strike * carry * normalCdf(sign * d2) +
      yieldRate * spot * delta
    values.theta += (units * theta) / 365
  }
  return Object.values(values).every(Number.isFinite) ? values : null
}
