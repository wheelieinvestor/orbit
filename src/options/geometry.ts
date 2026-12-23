import {
  expiryPnl,
  scenarioPnl,
  type ExpiryProfile,
  type Leg,
  type Scenario,
  type Shares,
} from './payoff.ts'
import { positive } from './chain.ts'

export function plotData(
  legs: Leg[],
  spot: number | null,
  summary: ExpiryProfile,
  scenario: Scenario,
  scale: number,
  shares: Shares | null = null,
) {
  const strikes = legs.map((l) => l.strike)
  const center = positive(spot) ? spot : (Math.max(...strikes) + Math.min(...strikes)) / 2
  const anchors = [
    center,
    ...strikes,
    ...(shares ? [shares.basis] : []),
    ...summary.zeros.flatMap((z) => [z.start, z.end]).filter(Number.isFinite),
  ]
  const min = Math.min(...anchors)
  const max = Math.max(...anchors)
  const padding = Math.max((max - min) * 0.3, center * 0.025, 0.005)
  const from = Math.max(0, center - (center - min + padding) * scale)
  const to = center + (max - center + padding) * scale
  const span = to - from
  const points = new Set(anchors.filter((x) => x >= from && x <= to))
  for (let i = 0; i <= 180; i++) points.add(from + (span * i) / 180)
  const samples = [...points]
    .sort((a, b) => a - b)
    .map((x) => ({
      x,
      expiry: expiryPnl(legs, x, shares),
      modeled: scenarioPnl(legs, x, scenario, shares),
    }))
  const values = samples.flatMap((p) => [p.expiry, p.modeled ?? 0])
  const low = Math.min(0, ...values),
    high = Math.max(0, ...values)
  const extra = Math.max((high - low) * 0.12, 0.01)
  return { center, from, to, samples, minY: low - extra, maxY: high + extra }
}
