import type { OptionContract, Source } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { createLeg, decodeDraft, MAX_ENTRY, MAX_LEGS, positive } from './chain.ts'
import { expirationTime, profile, type Leg } from './payoff.ts'
import { sessionLabel } from '../lib/format.ts'
export interface OptionLot {
  id: string
  underlying: string
  expiry: string
  opened: number
  legs: Leg[]
  exit?: { at: number; net: number }
}
export const maxLots = 100
export function parseLedger(input: unknown): OptionLot[] {
  if (!Array.isArray(input) || input.length > maxLots) return []
  const ids = new Set<string>()
  return input.filter((x) => {
    if (
      !x ||
      typeof x.id !== 'string' ||
      !x.id ||
      typeof x.expiry !== 'string' ||
      ids.has(x.id) ||
      !isSymbol(x.underlying) ||
      !Number.isSafeInteger(x.opened) ||
      x.opened <= 0 ||
      !(expirationTime(x.expiry) > x.opened)
    )
      return false
    const legs = decodeDraft(JSON.stringify({ legs: x.legs, key: 'ledger' }), 'ledger')
    if (!legs.length || legs.some((l) => l.assumedMultiplier || !Number.isSafeInteger(l.multiplier)))
      return false
    if (
      x.exit !== undefined &&
      (!x.exit ||
        !Number.isSafeInteger(x.exit.at) ||
        x.exit.at < x.opened ||
        x.exit.at >= expirationTime(x.expiry) ||
        !Number.isFinite(x.exit.net))
    )
      return false
    ids.add(x.id)
    return true
  })
}
export function quoteSpread(
  legs: Leg[],
  contracts: Map<string, OptionContract>,
  symbol: string,
  expiry: string,
  source: Source,
  at: number,
  closing = false,
) {
  if (
    !legs.length ||
    legs.length > MAX_LEGS ||
    !isSymbol(symbol) ||
    new Set(legs.map((l) => l.symbol)).size !== legs.length ||
    !Number.isSafeInteger(at) ||
    !(at < expirationTime(expiry)) ||
    (source !== 'demo' && sessionLabel(at) !== 'Regular hours')
  )
    return null
  const fills: Leg[] = []
  for (const l of legs) {
    const c = contracts.get(l.symbol)
    if (
      !c ||
      !['call', 'put'].includes(l.type) ||
      !['buy', 'sell'].includes(l.side) ||
      !l.symbol.trim() ||
      !positive(l.strike) ||
      c.symbol !== l.symbol ||
      c.underlying !== symbol ||
      c.expiration !== expiry ||
      l.type !== c.type ||
      l.strike !== c.strike ||
      c.multiplier !== l.multiplier ||
      !positive(c.multiplier) ||
      !Number.isSafeInteger(c.multiplier) ||
      c.multiplier > 1e6 ||
      l.assumedMultiplier ||
      !positive(c.bid) ||
      !positive(c.ask) ||
      c.ask > MAX_ENTRY ||
      c.ask < c.bid
    )
      return null
    if (
      [c.bidTime, c.askTime].some(
        (ts) =>
          !positive(ts) ||
          !Number.isSafeInteger(ts) ||
          ts > at ||
          at - ts > (source === 'demo' ? 0 : 15),
      )
    )
      return null
    const fill = createLeg(c, closing ? (l.side === 'buy' ? 'sell' : 'buy') : l.side, l.quantity)
    if (!fill) return null
    fills.push(fill)
  }
  return { fills, net: profile(fills).outlay }
}
export const lotPnl = (lot: OptionLot, net: number) => -profile(lot.legs).outlay - net

// A fresh quote with unchanged execution terms can still be used. A changed
// deliverable, quantity, side, series or premium always requires another review.
export function fillTerms(offer: ReturnType<typeof quoteSpread>) {
  return offer
    ? JSON.stringify(
        offer.fills.map((l) => [l.symbol, l.type, l.strike, l.multiplier, l.quantity, l.side, l.price]),
      )
    : ''
}
