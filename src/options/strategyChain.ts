import { positive, type SeriesRow } from './chain.ts'
import { profile, signedUnits, type Right } from './payoff.ts'
import { quotedLeg, type DatedLeg } from './termModel.ts'

// [listed strike offset, right, signed quantity]. One step refers to one
// listed row, so irregular chains need explicit checks for equal-width wings.
const templates = {
  'Call vertical': [
    [0, 'call', 1],
    [1, 'call', -1],
  ],
  'Put vertical': [
    [0, 'put', 1],
    [-1, 'put', -1],
  ],
  Straddle: [
    [0, 'call', 1],
    [0, 'put', 1],
  ],
  Strangle: [
    [-1, 'put', 1],
    [1, 'call', 1],
  ],
  'Call butterfly': [
    [-1, 'call', 1],
    [0, 'call', -2],
    [1, 'call', 1],
  ],
  'Put butterfly': [
    [-1, 'put', 1],
    [0, 'put', -2],
    [1, 'put', 1],
  ],
  'Iron butterfly': [
    [-1, 'put', 1],
    [0, 'put', -1],
    [0, 'call', -1],
    [1, 'call', 1],
  ],
  'Iron condor': [
    [-2, 'put', 1],
    [-1, 'put', -1],
    [1, 'call', -1],
    [2, 'call', 1],
  ],
  'Call condor': [
    [-2, 'call', 1],
    [-1, 'call', -1],
    [1, 'call', -1],
    [2, 'call', 1],
  ],
  'Put condor': [
    [-2, 'put', 1],
    [-1, 'put', -1],
    [1, 'put', -1],
    [2, 'put', 1],
  ],
  'Call ratio 1×2': [
    [0, 'call', 1],
    [1, 'call', -2],
  ],
  'Put ratio 1×2': [
    [0, 'put', 1],
    [-1, 'put', -2],
  ],
} as const satisfies Record<string, readonly (readonly [number, Right, number])[]>
export type Strategy = keyof typeof templates
export const strategies = Object.keys(templates) as Strategy[]
export type Plan = { name: Strategy; steps: number; reverse: boolean }
export type Candidate = {
  anchor: number
  legs: DatedLeg[]
  delta: number | null
  payoff: ReturnType<typeof profile>
}
export function strategyAt(
  rows: SeriesRow[],
  index: number,
  { name, steps, reverse }: Plan,
  asOf: number,
): Candidate | null {
  if (!rows[index] || !Number.isInteger(steps) || steps < 1 || steps > 10) return null
  const legs: DatedLeg[] = []
  let delta: number | null = 0
  let underlying: string | undefined
  for (const [offset, right, qty] of templates[name]) {
    const row = rows[index + offset * steps]
    const c = row?.[right]
    if (
      !c ||
      c.type !== right ||
      c.strike !== row.strike ||
      !positive(c.strike) ||
      !positive(c.multiplier) ||
      !Number.isSafeInteger(c.multiplier) ||
      (underlying !== undefined && c.underlying !== underlying)
    )
      return null
    underlying = c.underlying
    const root = c.symbol.slice(0, -15)
    const expected =
      c.expiration.slice(2).replaceAll('-', '') +
      (right === 'put' ? 'P' : 'C') +
      String(Math.round(c.strike * 1000)).padStart(8, '0')
    if (
      !root ||
      c.symbol !== root + expected ||
      Number(c.symbol.slice(-8)) / 1000 !== c.strike ||
      (legs.length > 0 &&
        (root !== legs[0].symbol.slice(0, -15) ||
          c.expiration !== legs[0].expiration ||
          c.multiplier !== legs[0].multiplier ||
          legs.some((l) => l.symbol === c.symbol)))
    )
      return null
    const side = (reverse ? -qty : qty) > 0 ? 'buy' : 'sell'
    const leg = quotedLeg(c, side, Math.abs(qty), asOf)
    if (!leg) return null
    delta =
      delta !== null && c.delta !== null && Number.isFinite(c.delta)
        ? delta + signedUnits(leg) * c.delta
        : null
    legs.push(leg)
  }
  if (legs.length >= 3) {
    const left = legs[1].strike - legs[0].strike
    const right = legs[legs.length - 1].strike - legs[legs.length - 2].strike
    if (Math.abs(left - right) > 1e-8) return null
  }
  return { anchor: rows[index].strike, legs, delta, payoff: profile(legs) }
}

export function reviewState(review: Candidate, current: Candidate | null | undefined) {
  if (
    !current ||
    review.anchor !== current.anchor ||
    review.legs.length !== current.legs.length ||
    review.legs.some((a, i) => {
      const b = current.legs[i]
      return (
        a.symbol !== b.symbol ||
        a.type !== b.type ||
        a.strike !== b.strike ||
        a.side !== b.side ||
        a.expiration !== b.expiration ||
        a.quantity !== b.quantity ||
        a.multiplier !== b.multiplier
      )
    })
  )
    return 'unavailable'
  return review.legs.some((a, i) => {
    const b = current.legs[i]
    return a.price !== b.price || a.iv !== b.iv || a.quotedAt !== b.quotedAt
  })
    ? 'changed'
    : 'ready'
}
