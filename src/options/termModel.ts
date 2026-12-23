import type { OptionContract, Source } from '../../shared/model.ts'
import type { ScanTransfer } from '../desktop/derivativeScan.ts'
import { createLeg, MAX_LEGS, positive, seriesRows } from './chain.ts'
import {
  expirationTime,
  scenarioGreeks,
  scenarioPnl,
  signedUnits,
  YEAR_SECONDS,
  type Leg,
} from './payoff.ts'
export type DatedLeg = Leg & { expiration: string }
export interface Assumptions {
  rate: number
  yieldRate: number
  ivShift: number
  flatIv: number | null
}
export function quotedLeg(
  contract: OptionContract,
  side: Leg['side'],
  quantity: number,
  asOf: number,
): DatedLeg | null {
  if (
    !positive(contract.bid) ||
    !positive(contract.ask) ||
    contract.bid > contract.ask ||
    !positive(contract.multiplier) ||
    !(expirationTime(contract.expiration) > asOf)
  )
    return null
  const leg = createLeg(contract, side, quantity)
  if (!leg || leg.assumedMultiplier || (leg.quotedAt !== null && leg.quotedAt > asOf + 5)) return null
  return { ...leg, expiration: contract.expiration }
}
// A scanner row identifies the exact series. A neighboring strike, expiry or
// adjusted deliverable can never stand in for a missing contract.
export function resolveTransfer(
  request: ScanTransfer,
  source: Source,
  symbol: string,
  chains: Map<string, OptionContract[]>,
  asOf: number,
): DatedLeg[] | null {
  if (
    request.source !== source ||
    request.symbol !== symbol ||
    !request.legs.length ||
    request.legs.length > MAX_LEGS
  )
    return null
  const result: DatedLeg[] = []
  for (const spec of request.legs) {
    const { rows } = seriesRows(chains.get(spec.expiration) ?? [], symbol, spec.expiration)
    const c = rows.find((r) => r.strike === spec.strike)?.[spec.type]
    if (
      !c ||
      c.symbol !== spec.symbol ||
      c.multiplier !== spec.multiplier ||
      !['buy', 'sell'].includes(spec.side) ||
      result.some((x) => x.symbol === c.symbol)
    )
      return null
    const leg = quotedLeg(c, spec.side, spec.quantity, asOf)
    if (!leg) return null
    result.push(leg)
  }
  return result
}
export const frontTime = (legs: DatedLeg[]) => Math.min(...legs.map((l) => expirationTime(l.expiration)))
export function termEstimate(legs: DatedLeg[], price: number, when: number, model: Assumptions) {
  if (
    !legs.length ||
    !Number.isFinite(price) ||
    price < 0 ||
    !Number.isFinite(when) ||
    when > frontTime(legs)
  )
    return null
  let pnl = 0,
    valid = true
  const greeks = { delta: 0, gamma: 0, theta: 0, vega: 0 }
  for (const leg of legs) {
    const scenario = { ...model, years: (expirationTime(leg.expiration) - when) / YEAR_SECONDS }
    const part = scenarioPnl([leg], price, scenario)
    if (part === null || !Number.isFinite(part)) return null
    pnl += part
    const risk = scenarioGreeks([leg], price, scenario)
    if (!risk) valid = false
    else for (const k of ['delta', 'gamma', 'theta', 'vega'] as const) greeks[k] += risk[k]
  }
  return { pnl, greeks: valid ? greeks : null }
}
export const netCost = (legs: Leg[]) => legs.reduce((n, l) => n + signedUnits(l) * l.price, 0)

export const sliceUnits = ['Price', '% move', '$ move', 'σ move'] as const
export type Slice = { kind: (typeof sliceUnits)[number]; value: number }
export function slicePrice(s: Slice, spot: number, sigmaMove: number | null) {
  const v = s.value
  const price =
    s.kind === 'Price'
      ? v
      : s.kind === '% move'
        ? spot * (1 + v / 100)
        : s.kind === '$ move'
          ? spot + v
          : sigmaMove === null
            ? NaN
            : spot + sigmaMove * v
  return Number.isFinite(price) && price > 0 && price <= 1e9 ? price : null
}

export function termGrid(legs: DatedLeg[], spot: number, at: number, model: Assumptions, width: number) {
  const front = frontTime(legs)
  const from = Math.max(0.00001, Math.min(spot * (1 - width), ...legs.map((l) => l.strike * 0.98)))
  const to = Math.max(spot * (1 + width), ...legs.map((l) => l.strike * 1.02))
  const prices = [
    ...new Set([
      ...Array.from({ length: 101 }, (_, i) => from + (to - from) * (i / 100)),
      spot,
      ...legs.map((l) => l.strike),
    ]),
  ].sort((a, b) => a - b)
  return prices.map((price) => {
    const current = termEstimate(legs, price, at, model)
    const atExpiry = termEstimate(legs, price, front, model)
    return {
      price,
      now: current?.pnl ?? null,
      front: atExpiry?.pnl ?? null,
      greeks: current?.greeks ?? null,
    }
  })
}

export function roots(points: { price: number; now: number | null }[]) {
  const hits: number[] = []
  for (let i = 0; i < points.length; i++) {
    const p = points[i],
      prev = points[i - 1]
    if (p.now === null || !Number.isFinite(p.now)) continue
    if (p.now === 0 && (prev?.now !== 0 || points[i + 1]?.now !== 0)) hits.push(p.price)
    else if (prev && prev.now !== null && Number.isFinite(prev.now) && p.now * prev.now < 0)
      hits.push(prev.price + (p.price - prev.price) * (-prev.now / (p.now - prev.now)))
  }
  return hits
}
