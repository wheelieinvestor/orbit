import { indices } from '../../shared/symbols.ts'
import type { Bar } from '../../shared/model.ts'
import { knownBars, type ReplayTape } from './tape.ts'
import {
  amount,
  cents,
  closingClock,
  dollarShares,
  proceeds,
  shares,
  ticks,
  units,
} from '../tools/closingMath.ts'

export const startCash = 100000
const maxOrders = 128
interface Terms {
  symbol: string
  side: 'Buy' | 'Sell'
  limit: number | null
  onClose?: boolean
}
export type Intent = Terms &
  (
    | { quantity: number; dollars?: never; sellAll?: never }
    | { quantity?: never; dollars: number; sellAll?: never }
    | { quantity?: never; dollars?: never; sellAll: true }
  )
export type FillState = 'Working' | 'Filled' | 'Canceled' | 'Rejected' | 'Expired'
export interface Order extends Terms {
  id: number
  placed: number
  status: FillState
  quantity: number
  dollars?: number
  sellAll?: boolean
  reserve: bigint
  reservedShares: number
  closeAt?: number
  freezeAt?: number
  fill?: number
  ended?: number
  settled?: bigint
  reason?: string
}
interface Holding {
  quantity: number
  average: number
  basis: bigint
}
interface Account {
  cashUnits: bigint
  realizedUnits: bigint
  holdings: Map<string, Holding>
  orders: Order[]
}
type Action = { at: number; request: Intent } | { at: number; cancel: number }
export interface Session {
  tape: ReplayTape
  at: number
  actions: Action[]
  book: Account
}
const blank = (): Account => ({
  cashUnits: cents(startCash),
  realizedUnits: 0n,
  holdings: new Map(),
  orders: [],
})
export function startSession(tape: ReplayTape, at = 0): Session {
  if (!Number.isInteger(at) || at < 0 || at >= tape.frames.length)
    throw Error('Choose a frame in the loaded range.')
  return { tape, at, actions: [], book: blank() }
}
function availableCash(book: Account) {
  return book.orders.reduce((n, o) => (o.status === 'Working' ? n - o.reserve : n), book.cashUnits)
}
function unlocked(book: Account, symbol: string) {
  return shares(
    book.orders.reduce(
      (n, o) => (o.status === 'Working' && o.symbol === symbol ? n - units(o.reservedShares) : n),
      units(book.holdings.get(symbol)?.quantity ?? 0),
    ),
  )
}
export function totals({ book, tape, at }: Session) {
  let value = 0n,
    unrealized = 0n,
    delayed = false
  for (const [symbol, position] of book.holdings) {
    const bar = knownBars(tape, symbol, at, 1)[0]
    if (!bar) throw Error('Position does not have a historical mark.')
    if (bar.time !== tape.frames[at]) delayed = true
    const worth = proceeds(bar.close, position.quantity)
    value += worth
    unrealized += worth - position.basis
  }
  return {
    cash: amount(book.cashUnits),
    available: amount(availableCash(book)),
    equity: amount(value + book.cashUnits),
    unrealized: amount(unrealized),
    realized: amount(book.realizedUnits),
    delayed,
  }
}
type Snapshot = Pick<Session, 'book' | 'tape' | 'at'>
export function planOrder({ book, tape, at }: Snapshot, request: Intent): Order | string {
  const { side, symbol, limit, dollars, sellAll, onClose } = request
  if (at >= tape.frames.length - 1) return 'Replay has ended. Rewind to place an order.'
  if (book.orders.length >= maxOrders) return 'This replay has reached 128 orders.'
  if (indices.has(symbol)) return 'Index levels are view-only.'
  if (side !== 'Buy' && side !== 'Sell') return 'Choose Buy or Sell.'
  const b = knownBars(tape, symbol, at, 1)[0]
  if (!b || b.time !== tape.frames[at]) return 'Wait for this symbol to print a bar.'
  if (
    limit !== null &&
    (!Number.isFinite(limit) || limit <= 0 || limit > 1e8 || !/^\d+(?:\.\d{1,4})?$/.test(String(limit)))
  )
    return 'Enter a positive limit with up to four decimals.'
  if (onClose !== undefined && typeof onClose !== 'boolean') return 'Choose a valid order type.'
  const schedule = onClose ? closingClock(tape, at) : undefined
  if (schedule?.error) return schedule.error
  if (onClose && (dollars !== undefined || sellAll !== undefined))
    return 'Use whole shares for closing orders.'
  if (ticks(b.close) <= 0n) return 'Replay prices require at least $0.00000001.'
  const buy = side === 'Buy'
  const free = buy ? 0 : unlocked(book, symbol)
  let quantity: number
  if (dollars !== undefined) {
    if (request.quantity !== undefined || sellAll !== undefined)
      return 'Choose either shares or dollars.'
    if (
      !Number.isFinite(dollars) ||
      dollars > 1e8 ||
      dollars < (buy ? 1 : 0.01) ||
      !/^\d+(?:\.\d{1,2})?$/.test(String(dollars))
    )
      return 'Enter ' + (buy ? '$1.00' : '$0.01') + ' to $100,000,000 in whole cents.'
    quantity = dollarShares(dollars, limit ?? b.close, buy, limit !== null)
    if (quantity < 0.0001)
      return limit === null
        ? 'Estimated size is below 0.0001 share.'
        : 'A dollar limit must round to at least one whole share.'
  } else if (sellAll !== undefined) {
    if (request.quantity !== undefined || sellAll !== true || buy || limit !== null)
      return 'Sell available shares with a market order.'
    quantity = free
    if (!quantity) return 'No unreserved shares to sell.'
    if (quantity < 0.0001) return 'The free position is below the 0.0001 share minimum.'
  } else {
    quantity = request.quantity
    if (!Number.isInteger(quantity) || quantity <= 0) return 'Enter 1 to 1,000,000 whole shares.'
  }
  if (quantity > 1_000_000) return 'Each replay order is limited to 1,000,000 shares.'
  const marketDollars = dollars !== undefined && limit === null
  const reserve = !buy ? 0n : marketDollars ? cents(dollars) : proceeds(limit ?? b.close, quantity)
  if (reserve > availableCash(book)) return 'Insufficient unreserved replay cash.'
  if (!buy && quantity > free) return 'Sell only shares held and available in this replay.'
  return {
    symbol,
    side,
    limit,
    quantity,
    dollars,
    onClose,
    sellAll,
    id: book.orders.length + 1,
    placed: at,
    status: 'Working',
    reserve,
    // A dollar sale can require more shares after a price drop. It may use
    // only the pool explicitly reserved at review, never later purchases.
    reservedShares: buy ? 0 : marketDollars ? free : quantity,
    closeAt: schedule?.close,
    freezeAt: schedule?.freeze,
  }
}
export function checkOrder(s: Session, request: Intent) {
  const plan = planOrder(s, request)
  return typeof plan === 'string' ? plan : ''
}
function price(order: Order, b: Bar) {
  if (order.onClose)
    return order.limit === null ||
      (order.side === 'Buy' ? b.close <= order.limit : b.close >= order.limit)
      ? b.close
      : null
  if (order.limit === null) return b.open
  if (order.side === 'Buy') return b.low <= order.limit ? Math.min(order.limit, b.open) : null
  return b.high >= order.limit ? Math.max(order.limit, b.open) : null
}
function stop(o: Order, at: number, status: 'Expired' | 'Rejected', reason: string) {
  o.status = status
  o.ended = at
  o.reason = reason
}
function settle(book: Account, o: Order, bar: Bar, at: number) {
  const p = price(o, bar)
  if (p === null) {
    if (o.onClose) stop(o, at, 'Expired', 'Close missed the limit.')
    return
  }
  if (ticks(p) <= 0n) return stop(o, at, 'Rejected', 'Price outside replay precision.')
  const previous = book.holdings.get(o.symbol)
  const prior = units(previous?.quantity ?? 0)
  const buy = o.side === 'Buy'
  const filled =
    o.dollars !== undefined && o.limit === null ? dollarShares(o.dollars, p, buy, false) : o.quantity
  if (filled < 0.0001 || filled > 1_000_000)
    return stop(o, at, 'Rejected', 'Fill size outside replay bounds.')
  const paid = proceeds(p, filled)
  if (buy) {
    if (paid > availableCash(book) + o.reserve)
      return stop(o, at, 'Rejected', 'Price exceeded unreserved cash.')
    const quantity = shares(prior + units(filled))
    const basis = (previous?.basis ?? 0n) + paid
    book.holdings.set(o.symbol, { quantity, basis, average: amount(basis) / quantity })
    book.cashUnits -= paid
  } else {
    if (!previous || filled > o.reservedShares || units(filled) > prior)
      return stop(o, at, 'Rejected', 'Price move exceeded reserved shares.')
    const quantity = shares(prior - units(filled))
    // Carry every residual unit of basis forward until the position closes.
    const released = (previous.basis * BigInt(units(filled))) / BigInt(prior)
    if (quantity) {
      const basis = previous.basis - released
      book.holdings.set(o.symbol, { quantity, basis, average: amount(basis) / quantity })
    } else book.holdings.delete(o.symbol)
    book.realizedUnits += paid - released
    book.cashUnits += paid
  }
  o.ended = at
  o.quantity = filled
  o.status = 'Filled'
  o.fill = p
  o.settled = paid
}
function advance(book: Account, tape: ReplayTape, from: number, to: number) {
  // Open and touch orders process before close-only orders on the same bar.
  let pending = book.orders
    .filter((o) => o.status === 'Working')
    .sort((a, b) => Number(!!a.onClose) - Number(!!b.onClose))
  for (let at = from + 1; at <= to && pending.length; at++) {
    const updated = new Map<string, Bar | undefined>()
    const time = tape.frames[at]
    for (const o of pending) {
      if (o.closeAt !== undefined && time < o.closeAt) {
        if (at === tape.frames.length - 1) stop(o, at, 'Expired', 'Replay ended before the close.')
        continue
      }
      if (!updated.has(o.symbol)) updated.set(o.symbol, knownBars(tape, o.symbol, at, 1)[0])
      const b = updated.get(o.symbol)
      const current = b && b.time === time ? b : undefined
      if (o.closeAt !== undefined && (o.closeAt !== time || !current?.volume)) {
        stop(o, at, 'Expired', 'No closing bar with reported volume.')
      } else if (current) settle(book, o, current, at)
    }
    pending = pending.filter((o) => o.status === 'Working')
  }
}
export function cancelLocked(order: Order, time: number) {
  return order.freezeAt !== undefined && time >= order.freezeAt
}
function apply(book: Account, action: Action, tape: ReplayTape) {
  if ('cancel' in action) {
    const o = book.orders.find((o) => o.id === action.cancel && o.status === 'Working')
    if (!o) throw Error('That order is no longer working.')
    if (cancelLocked(o, tape.frames[action.at])) throw Error('Closing-order cancellation is frozen.')
    o.status = 'Canceled'
    o.ended = action.at
  } else {
    const plan = planOrder({ book, tape, at: action.at }, action.request)
    if (typeof plan === 'string') throw Error(plan)
    book.orders.push(plan)
  }
}
const copy = (book: Account): Account => ({
  ...book,
  holdings: new Map(book.holdings),
  orders: book.orders.map((o) => ({ ...o })),
})
function record(s: Session, action: Action): Session {
  const book = copy(s.book)
  apply(book, action, s.tape)
  return { ...s, book, actions: [...s.actions, action] }
}
export function place(s: Session, request: Intent) {
  return record(s, { at: s.at, request: { ...request } })
}
export function cancel(s: Session, id: number) {
  return record(s, { at: s.at, cancel: id })
}
// Future orders and cancellations are discarded on a rewind. Fills are
// derived only from commands issued on or before the new playhead.
export function seek(s: Session, to: number): Session {
  if (!Number.isInteger(to) || to < 0 || to >= s.tape.frames.length) return s
  if (to === s.at) return s
  if (to > s.at) {
    const book = copy(s.book)
    advance(book, s.tape, s.at, to)
    return { ...s, at: to, book }
  }
  const retained = s.actions.filter((a) => a.at <= to)
  const book = blank()
  let from = 0
  for (const command of retained) {
    advance(book, s.tape, from, command.at)
    apply(book, command, s.tape)
    from = command.at
  }
  advance(book, s.tape, from, to)
  return { ...s, at: to, book, actions: retained }
}
