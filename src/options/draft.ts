import { deviceStorage, ephemeral } from '../lib/deviceStorage.ts'
import { decodeDraft } from './chain.ts'
import { supportsShares, validShares } from './mixedRisk.ts'
import type { Leg, Shares } from './payoff.ts'
export const optionKey = (source: string, symbol: string, expiration: string) =>
  'current.sim.options.v1.' + JSON.stringify([source, symbol, expiration])
const scratch = new Map<string, string>()

export interface Simulation {
  legs: Leg[]
  shares: Shares | null
}

export function decodeSimulation(saved: string | null, key: string, symbol: string): Simulation {
  const empty: Simulation = { legs: [], shares: null }
  if (!saved || saved.length > 8192) return empty
  try {
    const data = JSON.parse(saved)
    if (data?.key !== key) return empty
    if ('legs' in data && !('shares' in data) && !('contracts' in data))
      return { legs: decodeDraft(saved, key), shares: null }
    // Deliberately omit a top-level "legs" property from mixed scenarios.
    // A reader that knows only the old format must reject the entire position.
    if ('legs' in data || !supportsShares(symbol) || !validShares(data.shares)) return empty
    const legs = decodeDraft(JSON.stringify({ key, legs: data.contracts }), key)
    const { quantity, basis } = data.shares
    return legs.length ? { legs, shares: { quantity, basis } } : empty
  } catch {
    return empty
  }
}

export function loadSimulation(key: string, symbol: string): Simulation {
  let saved = scratch.get(key)
  if (saved === undefined) {
    try {
      saved = deviceStorage(true).getItem(key) ?? undefined
    } catch {
      return { legs: [], shares: null }
    }
  }
  return decodeSimulation(saved ?? null, key, symbol)
}

export function saveDraft(key: string, legs: Leg[], shares: Shares | null = null) {
  const snapshot = JSON.stringify(shares ? { key, contracts: legs, shares } : { key, legs })
  // Connected tabs already have an in-memory store. Keep one copy so
  if (!ephemeral) {
    scratch.delete(key)
    if (scratch.size >= 36) scratch.delete(scratch.keys().next().value!)
    scratch.set(key, snapshot)
  }
  try {
    if (legs.length === 0) deviceStorage(true).removeItem(key)
    else deviceStorage(true).setItem(key, snapshot)
  } catch {
    // Private windows and storage quotas may disable persistence. Retain in memory.
  }
}
