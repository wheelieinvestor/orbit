import type { Quote } from '../../shared/model.ts'
import { activeRule } from './criteria.ts'
import {
  canCompare,
  canEvaluate,
  coverage,
  scan,
  usesRatios,
  type DiscoveryProps,
  type Query,
  type Saved,
} from './market.ts'

type Sample = { times: number[]; match: boolean }
export type Baselines = Map<string, { at: number; samples: Map<string, Sample> }>
export type ScanChange = { name: string; at: number; added: string[]; removed: string[] }

export function relevantTimes(q: Quote, query: Query, at: number) {
  if (q.closeDate || !Number.isSafeInteger(at) || at <= 0) return null
  const needed = query.rules.filter(activeRule).map((r) => r.field)
  if (query.spreadMax) needed.push('spread')
  const book = needed.some((k) => k === 'spread' || k === 'dollars' || k === 'imbalance' || k === 'mark')
  const stamps = [q.lastTime]
  if (book || needed.includes('bid') || needed.includes('bidSize')) stamps.push(q.bidTime)
  if (book || needed.includes('ask') || needed.includes('askSize')) stamps.push(q.askTime)
  return stamps.every(
    (v): v is number => v !== null && Number.isSafeInteger(v) && v > 0 && v <= at && at - v <= 90,
  )
    ? stamps
    : null
}

// A missing measurement, hidden tab, stale side or removed symbol breaks the
// chain. A first observation cannot prove that the instrument crossed a rule.
export function scanChanges(
  previous: Baselines,
  saved: Saved[],
  feed: Pick<DiscoveryProps, 'asOf' | 'universe' | 'lists' | 'quotes'>,
) {
  const at = feed.asOf
  const next: Baselines = new Map()
  const events: ScanChange[] = []
  for (const { name, query, sort, alert, study } of saved) {
    if (!alert || alert === 'Off' || study !== undefined || usesRatios(query)) continue
    const key = JSON.stringify([name, alert, query])
    const prev = previous.get(key)
    if (prev && at <= prev.at) {
      next.set(key, prev)
      continue
    }
    const { rows, missingList } = coverage(feed, query.scope, query.intersect, query.exclude)
    if (missingList) continue
    const matches = new Set(scan(rows, query, sort).map((r) => r.symbol))
    const samples = new Map<string, Sample>()
    const event: ScanChange = { name, at, added: [], removed: [] }
    for (const row of rows) {
      if (!canEvaluate(row, query)) continue
      const q = feed.quotes.get(row.symbol)!
      const times = relevantTimes(q, query, at)
      if (!times) continue
      const prior = prev && at - prev.at <= 90 ? prev.samples.get(row.symbol) : undefined
      const match = matches.has(row.symbol)
      if (prior && !canCompare(prior.times, times, match !== prior.match)) continue
      samples.set(row.symbol, { times, match })
      if (!prior || match === prior.match) continue
      if (match && alert !== 'Removed') event.added.push(row.symbol)
      if (!match && alert !== 'Added') event.removed.push(row.symbol)
    }
    if (event.added.length || event.removed.length) events.push(event)
    next.set(key, { at, samples })
  }
  return { next, events }
}
