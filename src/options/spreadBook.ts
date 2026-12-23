import type { OptionContract, Source } from '../../shared/model.ts'
import { decodeDraft, MAX_LEGS, seriesRows } from './chain.ts'
import { expirationTime } from './payoff.ts'
import { quotedLeg, netCost, type DatedLeg } from './termModel.ts'

export interface SavedSpread {
  name: string
  legs: DatedLeg[]
  symbol: string
  source: Source
}
export const spreadLimit = 16
export const validSpreadName = (name: string) => /^[\p{L}\p{N}][\p{L}\p{N} ._+%&()/-]{0,39}$/u.test(name)
export function readSpreads(raw: unknown, source: Source, symbol: string): SavedSpread[] {
  if (!Array.isArray(raw)) return []
  const list: SavedSpread[] = []
  for (const row of raw.slice(0, spreadLimit)) {
    if (
      !row ||
      row.symbol !== symbol ||
      row.source !== source ||
      typeof row.name !== 'string' ||
      !validSpreadName(row.name) ||
      row.name.trim() !== row.name ||
      list.some((x) => x.name.toLowerCase() === row.name.toLowerCase()) ||
      !Array.isArray(row.legs) ||
      !row.legs.length ||
      row.legs.length > MAX_LEGS
    )
      continue
    try {
      const legs = decodeDraft(JSON.stringify({ key: symbol, legs: row.legs }), symbol)
      if (
        legs.length !== row.legs.length ||
        legs.some(
          (l, i) =>
            l.assumedMultiplier ||
            typeof row.legs[i].expiration !== 'string' ||
            !Number.isFinite(expirationTime(row.legs[i].expiration)),
        )
      )
        continue
      list.push({
        name: row.name,
        source,
        symbol,
        legs: legs.map((l, i) => ({
          symbol: l.symbol,
          side: l.side,
          quantity: l.quantity,
          price: l.price,
          iv: l.iv,
          quotedAt: l.quotedAt,
          multiplier: l.multiplier,
          assumedMultiplier: false,
          strike: l.strike,
          type: l.type,
          expiration: row.legs[i].expiration,
        })),
      })
    } catch {
      continue
    }
  }
  return list
}
export type SpreadAction =
  { kind: 'restore' | 'reprice' | 'reverse' } | { kind: 'roll'; from: string; to: string }
export type SpreadProposal = {
  legs: DatedLeg[]
  closing: DatedLeg[]
  entry: number
  cost: number
  realized: number | null
}
export function planSpread(
  symbol: string,
  base: DatedLeg[],
  chains: Map<string, OptionContract[]>,
  asOf: number,
  action: SpreadAction,
): SpreadProposal | null {
  if (
    !base.length ||
    base.length > MAX_LEGS ||
    !Number.isFinite(asOf) ||
    new Set(base.map((l) => l.symbol)).size !== base.length
  )
    return null
  const rolling = action.kind === 'roll' ? action : null
  if (
    rolling &&
    (!(expirationTime(rolling.to) > expirationTime(rolling.from)) ||
      !base.some((l) => l.expiration === rolling.from))
  )
    return null
  const listed = new Map([...chains].map(([d, items]) => [d, seriesRows(items, symbol, d).rows]))
  function find(date: string, leg: DatedLeg) {
    const c = listed.get(date)?.find((x) => x.strike === leg.strike)?.[leg.type]
    return c &&
      !leg.assumedMultiplier &&
      c.multiplier === leg.multiplier &&
      (date !== leg.expiration || c.symbol === leg.symbol)
      ? c
      : null
  }
  const next: DatedLeg[] = [],
    closing: DatedLeg[] = [],
    opened: DatedLeg[] = [],
    original: DatedLeg[] = []
  for (const l of base) {
    const current = find(l.expiration, l)
    if (!current || expirationTime(l.expiration) <= asOf) return null
    const inverse = l.side === 'buy' ? 'sell' : 'buy'
    if (rolling && l.expiration === rolling.from) {
      const back = find(rolling.to, l)
      const close = quotedLeg(current, inverse, l.quantity, asOf)
      const replacement = back && quotedLeg(back, l.side, l.quantity, asOf)
      if (!close || !replacement || replacement.symbol === l.symbol) return null
      closing.push(close)
      opened.push(replacement)
      original.push(l)
      next.push(replacement)
    } else if (action.kind === 'restore' || rolling) {
      // Preserve manually entered premiums and timestamps when restoring.
      if (l.quotedAt !== null && l.quotedAt > asOf + 5) return null
      next.push({ ...l })
    } else {
      const refreshed = quotedLeg(
        current,
        action.kind === 'reverse' ? inverse : l.side,
        l.quantity,
        asOf,
      )
      if (!refreshed) return null
      next.push(refreshed)
    }
  }
  if (new Set(next.map((l) => l.symbol)).size !== next.length) return null
  return {
    legs: next,
    closing,
    entry: netCost(next),
    cost: rolling ? netCost(closing) + netCost(opened) : netCost(next),
    realized: rolling ? -netCost(closing) - netCost(original) : null,
  }
}
