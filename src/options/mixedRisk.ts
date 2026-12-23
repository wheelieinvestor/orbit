import { indices, isSymbol } from '../../shared/symbols.ts'
import { createLeg, positive, type SeriesRow } from './chain.ts'
import { signedUnits, type Leg, type Shares } from './payoff.ts'

export const MAX_SHARES = 999_999
export const MAX_BASIS = 999_999
export const mixedExamples = ['Covered call', 'Protective put'] as const
export type MixedExample = (typeof mixedExamples)[number]

export const supportsShares = (symbol: string) => isSymbol(symbol) && !indices.has(symbol)

export function validShares(value: unknown): value is Shares {
  if (!value || typeof value !== 'object' || !('quantity' in value) || !('basis' in value)) return false
  const { quantity, basis } = value
  return (
    typeof quantity === 'number' &&
    Number.isInteger(quantity) &&
    quantity !== 0 &&
    Math.abs(quantity) <= MAX_SHARES &&
    typeof basis === 'number' &&
    positive(basis) &&
    basis <= MAX_BASIS &&
    Math.round(basis * 10_000) / 10_000 === basis
  )
}

export function parseShares(side: 'long' | 'short', count: string, entry: string): Shares | null {
  if (!/^\d{1,6}$/.test(count) || !/^(?:\d{1,6}(?:\.\d{0,4})?|\.\d{1,4})$/.test(entry)) return null
  const row = { quantity: Number(count) * (side === 'short' ? -1 : 1), basis: Number(entry) }
  return validShares(row) ? row : null
}

export function spotBasis(spot: number | null) {
  const basis = positive(spot) ? +spot.toFixed(4) : 0
  return validShares({ quantity: 1, basis }) ? String(basis) : ''
}

export function sharesLabel(shares: Shares) {
  return (
    (shares.quantity > 0 ? 'Long ' : 'Short ') +
    Math.abs(shares.quantity).toLocaleString('en-US') +
    (Math.abs(shares.quantity) === 1 ? ' share' : ' shares') +
    ' @ $' +
    shares.basis.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
  )
}

export function mixedLabel(legs: readonly Leg[], shares: Shares) {
  const [leg] = legs
  if (
    legs.length === 1 &&
    shares.quantity > 0 &&
    leg.multiplier === 100 &&
    !leg.assumedMultiplier &&
    shares.quantity === Math.abs(signedUnits(leg))
  ) {
    if (leg.side === 'sell' && leg.type === 'call') return 'Covered call'
    if (leg.side === 'buy' && leg.type === 'put') return 'Protective put'
  }
  return 'Shares + options'
}

// Presets match one standard contract. The share entry is the displayed
// underlying price. The option entry uses the same simulated side as the chain.
export function mixedExample(
  row: SeriesRow | undefined,
  symbol: string,
  spot: number | null,
  name: MixedExample,
  asOf: number,
) {
  const covered = name === 'Covered call'
  const contract = covered ? row?.call : row?.put
  const shares = parseShares('long', '100', spotBasis(spot))
  if (
    !contract ||
    contract.underlying !== symbol ||
    !supportsShares(symbol) ||
    !shares ||
    contract.multiplier !== 100
  )
    return null
  const leg = createLeg(contract, covered ? 'sell' : 'buy')
  if (!leg || (leg.quotedAt !== null && leg.quotedAt > asOf + 5)) return null
  return { legs: [leg], shares }
}
