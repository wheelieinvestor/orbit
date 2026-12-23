import { maxPrints, type Tape } from '../../shared/stream.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { SCALE, units } from './levels.ts'

export const windowMs = 30_000

type PriceVolume = {
  volume: number | null
  count: number
  last: number
}

export type PaperHolding = { symbol: string; quantity: number; costBasis: number }

// As in markBook, work in ten-thousandths against the residual basis. Include
// reserved shares. An open order doesn't close any part of the position.
export function openAtPrice(position: PaperHolding | undefined, symbol: string, level: number) {
  if (!position || position.symbol !== symbol) return null
  const { quantity, costBasis } = position
  const basis = units(costBasis)
  const value = quantity * level
  if (
    !basis ||
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    !Number.isSafeInteger(level) ||
    level < 1 ||
    !Number.isSafeInteger(value)
  )
    return null
  return (value - basis) / SCALE
}

// Fractional sizes may be reported. If the inputs or sum can't be represented
// at a common decimal scale, leave volume unavailable instead of rounding it.
function addSize(total: number | null, size: number) {
  if (total === null) return null
  for (let scale = 1; scale <= 1e8; scale *= 10) {
    const left = Math.round(total * scale)
    const right = Math.round(size * scale)
    if (left / scale !== total || right / scale !== size) continue
    const sum = left + right
    return Number.isSafeInteger(sum) && Math.round((sum / scale) * scale) === sum ? sum / scale : null
  }
  return null
}

// The retained tape is newest arrival first, not necessarily time-sorted.
// Always recompute from it so expiry, eviction or access loss removes volume.
export function observedVolume(tape: Tape, symbol: string, now: number) {
  const levels = new Map<number, PriceVolume>()
  const blocked = tape.blocked.some((feed) => feed === 'prints' || feed === 'all')
  const result = { levels, blocked, prints: 0, outside: 0, peak: 0 }
  if (blocked || !Number.isSafeInteger(now) || now < windowMs || now >= 1e13) return result
  const today = tradingDay(now / 1000)
  const rollover = tradingDay((now - windowMs) / 1000) !== today
  const seen = new Set<string>()
  for (const p of tape.prints.slice(0, maxPrints)) {
    if (
      p.type !== 'print' ||
      p.symbol !== symbol ||
      !Number.isSafeInteger(p.time) ||
      p.time > now ||
      now - p.time > windowMs ||
      (rollover && tradingDay(p.time / 1000) !== today) ||
      !Number.isFinite(p.size) ||
      p.size <= 0 ||
      p.size > Number.MAX_SAFE_INTEGER ||
      !/^\d{1,22}$/.test(p.sequence) ||
      seen.has(p.sequence)
    )
      continue
    seen.add(p.sequence)
    const price = units(p.price)
    if (!price) {
      result.outside++
      continue
    }
    const row = levels.get(price) ?? { volume: 0, count: 0, last: p.time }
    row.volume = addSize(row.volume, p.size)
    row.count++
    row.last = Math.max(row.last, p.time)
    levels.set(price, row)
    result.prints++
  }
  for (const row of levels.values()) result.peak = Math.max(result.peak, row.volume ?? 0)
  return result
}
