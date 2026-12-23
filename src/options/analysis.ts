import type { OptionContract } from '../../shared/model.ts'
import { closestStrike, positive, type SeriesRow } from './chain.ts'
import {
  expiryPnl,
  modelValue,
  normalCdf,
  profile,
  sharePnl,
  signedUnits,
  type Leg,
  type Shares,
} from './payoff.ts'

export interface ScanRow {
  contract: OptionContract
  money: 'ITM' | 'OTM' | 'ATM' | null
  mid: number | null
  spread: number | null
  ratio: number | null
  unusual: boolean
}

export function scanRows(rows: SeriesRow[], spot: number | null): ScanRow[] {
  const result: ScanRow[] = []
  for (const r of rows) {
    for (const c of [r.call, r.put]) {
      if (!c) continue
      const { bid, ask, volume, openInterest } = c
      const quoted = positive(ask) && bid !== null && bid >= 0 && bid <= ask
      const mid = quoted ? (ask + bid) / 2 : null
      const spread = quoted && positive(mid) ? ((ask - bid) * 100) / mid : null
      const ratio =
        positive(openInterest) && volume !== null && volume >= 0 ? volume / openInterest : null
      result.push({
        contract: c,
        money: !positive(spot)
          ? null
          : spot === c.strike
            ? 'ATM'
            : (c.type === 'call' ? spot > c.strike : spot < c.strike)
              ? 'ITM'
              : 'OTM',
        mid,
        spread,
        ratio,
        unusual: (volume ?? 0) >= 100 && ratio !== null && ratio >= 2,
      })
    }
  }
  return result
}

export const criteria = {
  volume: 'Min volume',
  openInterest: 'Min OI',
  ratio: 'Min vol / OI',
  spread: 'Max spread %',
  minDelta: 'Min |Δ|',
  maxDelta: 'Max |Δ|',
  minIv: 'Min IV %',
  maxPremium: 'Max ask ($)',
  fromStrike: 'Min strike',
  toStrike: 'Max strike',
}
export type Limits = Partial<Record<keyof typeof criteria, number>>
export type Rank = 'volume' | 'openInterest' | 'ratio' | 'iv' | 'delta' | 'spread' | 'strike' | 'mid'
export interface Filter {
  type: 'both' | 'call' | 'put'
  money: 'any' | 'ITM' | 'OTM' | 'ATM'
  unusual: boolean
  limits: Limits
  rank: Rank
  descending: boolean
}

function rank(r: ScanRow, k: Rank) {
  if (k === 'mid' || k === 'ratio' || k === 'spread') return r[k]
  const n = r.contract[k]
  if (k === 'iv' && !positive(n)) return null
  return k === 'delta' && n !== null ? Math.abs(n) : n
}

export function scan(items: ScanRow[], f: Filter) {
  const { limits: l } = f
  const atLeast = (n: number | null, v?: number) => v === undefined || (n !== null && n >= v)
  const atMost = (n: number | null, v?: number) => v === undefined || (n !== null && n <= v)
  return items
    .filter((r) => {
      const c = r.contract
      const delta = c.delta === null ? null : Math.abs(c.delta)
      return (
        (f.type === 'both' || f.type === c.type) &&
        (f.money === 'any' || f.money === r.money) &&
        (!f.unusual || r.unusual) &&
        atLeast(c.volume, l.volume) &&
        atLeast(c.openInterest, l.openInterest) &&
        atLeast(r.ratio, l.ratio) &&
        atMost(r.spread, l.spread) &&
        atLeast(delta, l.minDelta) &&
        atMost(delta, l.maxDelta) &&
        atLeast(positive(c.iv) ? c.iv * 100 : null, l.minIv) &&
        atMost(positive(c.ask) ? c.ask : null, l.maxPremium) &&
        atLeast(c.strike, l.fromStrike) &&
        atMost(c.strike, l.toStrike)
      )
    })
    .sort((a, b) => {
      const x = rank(a, f.rank),
        y = rank(b, f.rank)
      if (x === null || y === null) return Number(x === null) - Number(y === null)
      return (x - y) * (f.descending ? -1 : 1) || a.contract.strike - b.contract.strike
    })
}

// Do not extrapolate missing volatility wings. Interpolate in absolute delta
// between adjacent observations bracketing 25 delta on the same side.
export function wing(rows: SeriesRow[], side: 'put' | 'call') {
  let prior: { d: number; iv: number } | undefined
  for (const row of rows) {
    const c = row[side]
    if (
      !c ||
      !positive(c.iv) ||
      c.delta === null ||
      Math.abs(c.delta) > 1 ||
      (side === 'call' ? c.delta < 0 : c.delta > 0)
    ) {
      prior = undefined
      continue
    }
    const d = Math.abs(c.delta)
    if (d === 0.25) return c.iv
    if (prior && (d - 0.25) * (prior.d - 0.25) < 0)
      return prior.iv + ((0.25 - prior.d) * (c.iv - prior.iv)) / (d - prior.d)
    prior = { d, iv: c.iv }
  }
  return null
}

export function seriesStats(rows: SeriesRow[], spot: number | null) {
  const atm = positive(spot) ? rows[closestStrike(rows, spot)] : undefined
  const ivs = [atm?.call?.iv, atm?.put?.iv].filter(positive)
  const iv = ivs.length ? ivs.reduce((a, b) => a + b, 0) / ivs.length : null
  const put = wing(rows, 'put'),
    call = wing(rows, 'call')
  const volumes = (side: 'call' | 'put') => {
    const reported = rows
      .map((r) => r[side]?.volume)
      .filter((n): n is number => n != null && Number.isSafeInteger(n) && n >= 0)
    const total = reported.reduce((a, b) => a + b, 0)
    return reported.length && Number.isSafeInteger(total) ? total : null
  }
  const puts = volumes('put'),
    calls = volumes('call')
  return {
    atm: atm?.strike ?? null,
    iv,
    put,
    call,
    skew: put !== null && call !== null ? (put - call) * 100 : null,
    puts,
    calls,
    putCall: puts !== null && positive(calls) ? puts / calls : null,
  }
}

// Lognormal terminal distribution with zero rates and dividends. Integrate
// probability over exact expiry P/L sign intervals, including flat regions.
export function distribution(spot: number | null, vol: number | null, years: number) {
  if (!positive(spot) || !positive(vol) || !positive(years)) return null
  const width = vol * Math.sqrt(years)
  const median = spot * Math.exp((-width * width) / 2)
  if (!positive(median) || !positive(width) || !positive(median * Math.exp(4 * width))) return null
  const at = (z: number) => median * Math.exp(z * width)
  const below = (x: number) =>
    x <= 0 ? 0 : x === Infinity ? 1 : normalCdf(Math.log(x / median) / width)
  return { spot, vol, years, median, width, at, below }
}

export type Distribution = NonNullable<ReturnType<typeof distribution>>
export function payoffOdds(legs: Leg[], model: Distribution, shares: Shares | null = null) {
  if (!legs.length) return null
  const { zeros } = profile(legs, shares)
  const points = [
    ...new Set([0, ...legs.map((l) => l.strike), ...zeros.flatMap((z) => [z.start, z.end]), Infinity]),
  ].sort((a, b) => a - b)
  let gain = 0,
    loss = 0,
    flat = 0
  for (let i = 1; i < points.length; i++) {
    const lo = points[i - 1],
      hi = points[i]
    const p = model.below(hi) - model.below(lo)
    const mid = hi === Infinity ? lo + Math.max(1, lo) : (hi + lo) / 2
    const pnl = expiryPnl(legs, mid, shares)
    if (Math.abs(pnl) < 1e-7) flat += p
    else if (pnl > 0) gain += p
    else loss += p
  }
  const mean = legs.reduce(
    (total, l) =>
      total +
      signedUnits(l) * (modelValue(l.type, model.spot, l.strike, model.years, model.vol) - l.price),
    // The existing zero-rate, zero-yield model has E[S_T] = spot.
    sharePnl(shares, model.spot),
  )
  return { gain, loss, flat, mean }
}
