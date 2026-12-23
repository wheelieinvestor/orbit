import type { PaperOrder } from '../broker/engine.ts'
import { quoteIssue, isStopLimit } from '../broker/engine.ts'
import type { Quote, Source } from '../../shared/model.ts'
import { indices, isSymbol } from '../../shared/symbols.ts'
import { tradingDay } from '../../shared/sessions.ts'

// Integers avoid floating-point drift when repeatedly stepping through sub-penny prices.
export const SCALE = 10_000
export const STEPS = [1, 5, 10, 50, 100, 500, 1000, 2500, 5000, 10000, 50000, 100000, 500000, 1000000]
export const RADIUS = 64
export type Side = 'buy' | 'sell'
export interface WorkingLevel {
  buy: number
  sell: number
  count: number
}

export function units(price: number | undefined | null) {
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null
  const result = Math.round(SCALE * price)
  return Number.isSafeInteger(result) && result / SCALE === price ? result : null
}
export function display(u: number | null) {
  if (u === null) return '—'
  return (u / SCALE).toFixed(u % 100 === 0 ? 2 : u % 10 === 0 ? 3 : 4)
}

export function sidesFor(symbol: string, q: Quote | null) {
  const selected = q?.symbol === symbol ? q : null
  const bid = units(selected?.bid)
  const ask = units(selected?.ask)
  const last = units(selected?.last)
  const mid = bid && ask && bid <= ask ? bid + Math.round((ask - bid) / 2) : null
  return { selected, bid, ask, last, center: mid ?? last ?? bid ?? ask }
}

export function defaultStep(bid: number | null, ask: number | null, center: number) {
  const gap = bid && ask && bid <= ask ? ask - bid : 0
  const base = center >= SCALE ? 100 : 1
  if (gap > 0 && gap < base) return STEPS.find((v) => v >= gap / 4) ?? base
  return STEPS.find((v) => v >= base && v >= gap / 4) ?? STEPS[STEPS.length - 1]
}

export function workingLevels(orders: readonly PaperOrder[], symbol: string) {
  const levels = new Map<number, WorkingLevel>()
  for (const o of orders) {
    if (
      o.symbol !== symbol ||
      o.status !== 'working' ||
      (o.rules && o.triggeredAt == null) ||
      !(o.type === 'limit' || o.type === 'oco' || (isStopLimit(o) && o.triggeredAt != null)) ||
      !['buy', 'sell'].includes(o.side) ||
      !Number.isSafeInteger(o.quantity) ||
      o.quantity <= 0
    )
      continue
    const limit = units(o.limitPrice)
    if (limit === null) continue
    const row = levels.get(limit) ?? { buy: 0, sell: 0, count: 0 }
    row[o.side] += o.quantity
    row.count++
    levels.set(limit, row)
  }
  return levels
}

// Stops are separate from working limits. OCO has two price markers, but the
// two sides of one exit never imply two reservations or displayed liquidity.
export function stopLevels(orders: readonly PaperOrder[], symbol: string) {
  const levels = new Map<number, WorkingLevel>()
  for (const o of orders) {
    if (
      o.status !== 'working' ||
      o.symbol !== symbol ||
      o.triggeredAt != null ||
      !(o.type === 'stop' || o.type === 'oco' || isStopLimit(o) || o.type === 'trailing') ||
      (o.side !== 'buy' && o.side !== 'sell') ||
      !Number.isSafeInteger(o.quantity) ||
      o.quantity <= 0
    )
      continue
    const level = units(o.stopPrice)
    if (level === null) continue
    const row = levels.get(level) ?? { buy: 0, sell: 0, count: 0 }
    row[o.side] += o.quantity
    row.count++
    levels.set(level, row)
  }
  return levels
}

/** Extra exact levels are inserted alongside the selected spacing, never rounded to it. */
export function makeLevels(
  center: number,
  step: number,
  marks: readonly (number | null)[],
  radius = RADIUS,
) {
  if (
    !Number.isSafeInteger(center) ||
    center < 1 ||
    !STEPS.includes(step) ||
    !Number.isSafeInteger(radius) ||
    radius < 1 ||
    radius > RADIUS
  )
    return []
  const origin = Math.round(center / step) * step
  const min = Math.max(1, origin - step * radius)
  const max = Math.min(Number.MAX_SAFE_INTEGER, origin + step * radius)
  const rows = new Set<number>()
  for (let i = -radius; i <= radius; i++) {
    const row = origin + i * step
    if (row >= min && row <= max) rows.add(row)
  }
  for (const mark of marks)
    if (mark !== null && Number.isSafeInteger(mark) && mark >= min && mark <= max) rows.add(mark)
  return [...rows].sort((a, b) => b - a)
}

export function closestIndex(levels: number[], anchor: number) {
  let closest = 0
  for (let i = 1; i < levels.length; i++)
    if (Math.abs(levels[i] - anchor) < Math.abs(levels[closest] - anchor)) closest = i
  return closest
}
export function validClock(t: number | null | undefined): t is number {
  return t != null && Number.isSafeInteger(t) && t > 0 && t < 1e10
}

// Paper fills are executions, separate from displayed size, trade volume or
// working quantity. A reserved order and its canceled OCO leg are never fills.
export function fillLevels(orders: readonly PaperOrder[], symbol: string, asOf: number) {
  const levels = new Map<number, PaperOrder[]>()
  if (!validClock(asOf)) return levels
  const today = tradingDay(asOf)
  for (const o of orders) {
    if (
      o.symbol !== symbol ||
      o.status !== 'filled' ||
      !validClock(o.updatedAt) ||
      o.updatedAt > asOf ||
      asOf - o.updatedAt > 25 * 3600 ||
      tradingDay(o.updatedAt) !== today ||
      (o.side !== 'buy' && o.side !== 'sell') ||
      !Number.isSafeInteger(o.quantity) ||
      o.quantity < 1
    )
      continue
    const level = units(o.fillPrice)
    if (level === null) continue
    const bucket = levels.get(level) ?? []
    bucket.push(o)
    levels.set(level, bucket)
  }
  return levels
}

export function stampAge(time: number | null | undefined, asOf: number, source: Source) {
  if (!validClock(time) || !validClock(asOf) || time > asOf) return 'unknown'
  if (source === 'demo' ? time !== asOf : asOf - time > 15) return 'stale'
  return 'current'
}

export function stagingIssue(symbol: string, q: Quote | null, at: number, source: Source) {
  if (!isSymbol(symbol) || indices.has(symbol)) return 'Paper limits require a stock or ETF.'
  if (!q || q.symbol !== symbol) return 'Waiting for a matching quote.'
  if (q.closeDate) return 'Session close only. Staging paused.'
  if (!units(q.bid) || !units(q.ask)) return 'No valid two-sided quote.'
  if (q.bid! > q.ask!) return 'Crossed quote. Staging paused.'
  if ([q.bidSize, q.askSize].some((size) => size != null && (!Number.isFinite(size) || size <= 0)))
    return 'No valid two-sided size.'
  const ages = [stampAge(q.bidTime, at, source), stampAge(q.askTime, at, source)]
  if (ages.includes('unknown')) return 'Check bid and ask timestamps.'
  if (ages.includes('stale')) return 'Stale quote. Staging paused.'
  return quoteIssue(symbol, q, at, source)
}
