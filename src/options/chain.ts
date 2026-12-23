import type { OptionContract } from '../../shared/model.ts'
import type { Direction, Leg, Right } from './payoff.ts'

export interface SeriesRow {
  strike: number
  call?: OptionContract
  put?: OptionContract
}

export const MAX_QUANTITY = 999
export const MAX_ENTRY = 999_999
export const MAX_LEGS = 8

export function positive(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

export function seriesRows(contracts: readonly OptionContract[], symbol: string, expiration: string) {
  const rows = new Map<number, SeriesRow>()
  const symbols = new Map<string, number>()
  const seen = new Set<string>()
  const blocked = new Set<string>()
  const eligible = contracts.filter(
    (c) =>
      c.underlying === symbol &&
      c.expiration === expiration &&
      (c.type === 'call' || c.type === 'put') &&
      c.symbol?.trim() &&
      positive(c.strike),
  )
  for (const c of eligible) symbols.set(c.symbol, (symbols.get(c.symbol) ?? 0) + 1)

  for (const c of eligible) {
    const id = c.type + c.strike
    if (seen.has(id) || symbols.get(c.symbol)! > 1) blocked.add(id)
    seen.add(id)
  }
  // Do not silently combine distinct deliverables for the same strike and right.
  for (const c of eligible) {
    if (blocked.has(c.type + c.strike)) continue
    const row: SeriesRow = rows.get(c.strike) ?? { strike: c.strike }
    row[c.type] = c
    rows.set(c.strike, row)
  }
  return { rows: [...rows.values()].sort((a, b) => a.strike - b.strike), ambiguous: blocked.size }
}

export function closestStrike(rows: SeriesRow[], spot: number | null) {
  if (!rows.length) return -1
  if (!positive(spot)) return Math.floor(rows.length / 2)
  let nearest = 0
  for (let i = 1; i < rows.length; i++) {
    if (Math.abs(rows[i].strike - spot) < Math.abs(rows[nearest].strike - spot)) nearest = i
  }
  return nearest
}

export function visibleStrikes(rows: SeriesRow[], centerIndex: number, count: number) {
  if (count === 0 || count >= rows.length) return rows
  const start = Math.max(0, Math.min(rows.length - count, centerIndex - Math.floor(count / 2)))
  return rows.slice(start, start + count)
}

export function quotedPrice(c: OptionContract, side: Direction) {
  if (positive(c.bid) && positive(c.ask) && c.bid > c.ask) return null
  const raw = side === 'buy' ? c.ask : c.bid
  return positive(raw) && raw <= MAX_ENTRY ? raw : null
}

export function createLeg(c: OptionContract, side: Direction, quantity = 1): Leg | null {
  const price = quotedPrice(c, side)
  if (price === null || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
    return null
  }
  const multiplier = positive(c.multiplier) ? c.multiplier : 100
  const timestamp = side === 'buy' ? c.askTime : c.bidTime
  return {
    symbol: c.symbol,
    strike: c.strike,
    type: c.type,
    side,
    quantity,
    price,
    multiplier,
    assumedMultiplier: !positive(c.multiplier),
    iv: positive(c.iv) ? c.iv : null,
    quotedAt: positive(timestamp) ? timestamp : null,
  }
}

// Keep a restored leg tied to the same deliverable. A known 100-share
// contract must not turn into a 50-share or unknown contract on refresh.
export function sameSeries(leg: Leg, c: OptionContract) {
  return (
    leg.symbol === c.symbol &&
    leg.type === c.type &&
    leg.strike === c.strike &&
    (positive(c.multiplier)
      ? c.multiplier === leg.multiplier
      : c.multiplier === null && leg.assumedMultiplier && leg.multiplier === 100)
  )
}

export function applyQuote(legs: readonly Leg[], c: OptionContract, side: Direction) {
  const match = legs.find((l) => l.symbol === c.symbol)
  if (match) {
    if (!sameSeries(match, c)) return null
    if (match.side === side) {
      if (match.quantity >= MAX_QUANTITY) return null
      return legs.map((l) => (l === match ? { ...l, quantity: l.quantity + 1 } : l))
    }
    const flipped = createLeg(c, side, match.quantity)
    return flipped ? legs.map((l) => (l === match ? flipped : l)) : null
  }
  if (legs.length >= MAX_LEGS) return null
  const leg = createLeg(c, side)
  return leg ? [...legs, leg] : null
}

export const EXAMPLES = {
  'Call spread': [
    [0, 'call', 'buy'],
    [1, 'call', 'sell'],
  ],
  'Put spread': [
    [0, 'put', 'buy'],
    [-1, 'put', 'sell'],
  ],
  Straddle: [
    [0, 'call', 'buy'],
    [0, 'put', 'buy'],
  ],
  'Iron condor': [
    [-2, 'put', 'buy'],
    [-1, 'put', 'sell'],
    [1, 'call', 'sell'],
    [2, 'call', 'buy'],
  ],
} as const satisfies Record<string, readonly (readonly [number, Right, Direction])[]>

export type Example = keyof typeof EXAMPLES

export function buildExample(rows: SeriesRow[], center: number, name: Example) {
  const legs: Leg[] = []
  for (const [offset, type, side] of EXAMPLES[name]) {
    const contract = rows[center + offset]?.[type]
    if (!contract) return null
    const leg = createLeg(contract, side)
    if (!leg) return null
    legs.push(leg)
  }
  return legs
}

export function decodeDraft(serialized: string | null, key: string): Leg[] {
  if (!serialized || serialized.length > 8192) return []
  try {
    const envelope: unknown = JSON.parse(serialized)
    if (
      !envelope ||
      typeof envelope !== 'object' ||
      !('key' in envelope) ||
      envelope.key !== key ||
      !('legs' in envelope)
    )
      return []
    const parsed: unknown = envelope.legs
    if (!Array.isArray(parsed) || parsed.length > MAX_LEGS) return []
    const names = new Set<string>()
    for (const leg of parsed) {
      if (
        !leg ||
        typeof leg !== 'object' ||
        typeof leg.symbol !== 'string' ||
        !leg.symbol.trim() ||
        leg.symbol.length > 96 ||
        names.has(leg.symbol) ||
        !['buy', 'sell'].includes(leg.side) ||
        !['call', 'put'].includes(leg.type) ||
        !Number.isInteger(leg.quantity) ||
        leg.quantity < 1 ||
        leg.quantity > MAX_QUANTITY ||
        !positive(leg.strike) ||
        leg.strike > 1e9 ||
        !positive(leg.multiplier) ||
        leg.multiplier > 1e6 ||
        !positive(leg.price) ||
        leg.price > MAX_ENTRY ||
        typeof leg.assumedMultiplier !== 'boolean' ||
        (leg.iv !== null && (!positive(leg.iv) || leg.iv > 1e3)) ||
        (leg.quotedAt !== null && (!positive(leg.quotedAt) || leg.quotedAt > 1e11))
      )
        return []
      names.add(leg.symbol)
    }
    return parsed
  } catch {
    return []
  }
}
