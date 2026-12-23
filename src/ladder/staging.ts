import { MAX_TIERS } from '../broker/engine.ts'
import { allocate, sizeOK, type ExitFields } from '../broker/templates.ts'
import { SCALE, display, type Side } from './levels.ts'

export type LadderMode = 'limit' | 'stop' | 'market' | 'bracket' | 'bracket2' | 'bracket3' | 'close'
export type PriceLink = 'bid' | 'ask' | 'mark'
export const actions = [
  ['limit', 'Limit'],
  ['stop', 'Stop'],
  ['bracket', '1st trg OCO'],
  ['bracket2', '1st trg 2 OCO'],
  ['bracket3', '1st trg 3 OCO'],
] as const
export const tierCount = (mode: LadderMode) =>
  mode === 'bracket3' ? 3 : mode === 'bracket2' ? 2 : mode === 'bracket' ? 1 : 0
const positive = (n: number | null): n is number => n !== null && Number.isSafeInteger(n) && n > 0
// Dollar inputs stay in exact 1/10,000 share-price units.
function offset(value: string) {
  const data = /^([+-]?)(?:(\d{1,8})(?:\.(\d{0,4}))?|\.(\d{1,4}))$/.exec(value.trim())
  if (!data) return null
  const minor = Number((data[3] ?? data[4] ?? '').padEnd(4, '0'))
  return (data[1] === '-' ? -1 : 1) * (Number(data[2] ?? 0) * SCALE + minor)
}
export function linkedLevel(bid: number | null, ask: number | null, source: PriceLink, amount: string) {
  if (!positive(bid) || !positive(ask) || bid > ask) return null
  const base = source === 'bid' ? bid : source === 'ask' ? ask : bid + Math.round((ask - bid) / 2)
  const delta = offset(amount)
  if (delta === null) return null
  const level = base + delta
  return positive(level) && level < 1e8 * SCALE ? level : null
}
export function stageProblem(
  mode: LadderMode,
  side: Side,
  level: number | null,
  bid: number | null,
  ask: number | null,
  quantity: number,
) {
  if (!positive(level) || level >= 1e8 * SCALE || !positive(bid) || !positive(ask) || bid > ask)
    return 'Choose a positive price with up to four decimals.'
  if (!sizeOK(quantity)) return 'Enter a positive whole share quantity.'
  if (mode === 'stop' && (side === 'buy' ? level <= ask : level >= bid))
    return side === 'buy' ? 'Buy stops go above the ask.' : 'Sell stops go below the bid.'
  if (tierCount(mode)) {
    if (side !== 'buy') return 'Entry brackets require a buy.'
    if (quantity < tierCount(mode)) return 'Each exit needs at least one share.'
  }
  return null
}

export function ladderExits(
  mode: LadderMode,
  quantity: number,
  level: number,
  ask: number | null,
  targetStep?: string,
  stopDistance?: string,
): ExitFields[] | null {
  const count = tierCount(mode)
  if (!count) return []
  if (count > MAX_TIERS || !sizeOK(quantity) || quantity < count || !positive(level) || !positive(ask))
    return null
  const blank = targetStep === undefined && stopDistance === undefined
  const increment = offset(targetStep ?? ''),
    distance = offset(stopDistance ?? '')
  if (
    !blank &&
    (!positive(increment) ||
      !positive(distance) ||
      distance >= level ||
      level - distance >= Math.min(level, ask) ||
      level + count * increment >= 1e8 * SCALE)
  )
    return null
  const tiers = Array.from({ length: count }, (_, i) => ({
    quantity: '',
    target: blank ? '' : display(level + (i + 1) * increment!),
    stop: blank ? '' : display(level - distance!),
  }))
  return allocate(tiers, quantity)
}

export type LadderColumns = {
  orders: boolean
  fills?: boolean
  volume?: boolean
  open?: boolean
  book: 'size' | 'offset' | 'none'
  height: 'compact' | 'standard' | 'large'
}
export function readColumns(raw: unknown): LadderColumns {
  const data = raw && typeof raw === 'object' ? (raw as Partial<LadderColumns>) : {}
  return {
    orders: data.orders !== false,
    ...(data.fills === false ? { fills: false } : {}),
    ...(data.volume === true ? { volume: true } : {}),
    ...(data.open === true ? { open: true } : {}),
    book: data.book === 'offset' || data.book === 'none' ? data.book : 'size',
    height: data.height === 'compact' || data.height === 'large' ? data.height : 'standard',
  }
}
