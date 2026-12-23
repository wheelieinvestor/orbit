import {
  applyPaperEvent,
  emptyBook,
  START_CASH,
  type PaperBook,
  type PaperEvent,
} from '../broker/engine.ts'
import { tradingDay } from '../../shared/sessions.ts'
import type { Quote } from '../../shared/model.ts'

// Every amount below is in integer ten-thousandths of USD, like the paper engine.
// Reject an unsafe operation or amount instead of silently rounding a share lot.
export const lotScale = 10_000
export const lotMethods = ['FIFO', 'LIFO', 'High cost', 'Low cost'] as const
export type LotMethod = (typeof lotMethods)[number]
export const lotHistoryLimit = 5000

function integer(n: number) {
  if (!Number.isSafeInteger(n)) throw Error()
  return n
}

function amount(dollars: number) {
  const n = integer(Math.round(dollars * lotScale))
  if (n / lotScale !== dollars) throw Error()
  return n
}

interface Execution {
  n: number
  symbol: string
  day: string
  at: number
  side: 'buy' | 'sell'
  qty: number
  price: number
  cash: number
}

export type LotHistory = {
  error: string | null
  fills: Execution[]
  source: PaperBook['source']
}

const hasFee = (value: object) => 'fee' in value && value.fee !== 0

// The order list records submission priority. Only journal order establishes
// which fills actually happened first, including on a frozen same-second feed.
export function lotHistory(book: PaperBook, raw: string | null | undefined): LotHistory {
  const source = book.source
  const unavailable = (error: string): LotHistory => ({ error, fills: [], source })
  const mismatch = 'The paper history and statement do not match. Reopen the statement after they sync.'
  const fees = 'This model requires zero-fee paper executions. It cannot allocate fees.'
  const limit =
    'Lot comparison supports up to 5,000 paper events and orders. No partial result is shown.'
  try {
    if (source !== 'demo' && source !== 'aries' && source !== 'public') return unavailable(mismatch)
    if (raw === undefined) return unavailable('The paper journal cannot be read on this device.')
    if (raw === null && book.revision)
      return unavailable('The ordered paper execution history is missing.')
    const data = raw === null ? { v: 1, source, events: [] } : JSON.parse(raw)
    if (!data || data.v !== 1 || data.source !== source || !Array.isArray(data.events))
      return unavailable('The current paper journal could not be verified.')
    if (data.events.length > lotHistoryLimit || book.orders.length > lotHistoryLimit)
      return unavailable(limit)
    if (data.events.length !== book.revision) return unavailable(mismatch)
    if (book.orders.some((o) => o.fee !== 0)) return unavailable(fees)
    let replay = emptyBook(source)
    const fills: Execution[] = []
    const used = new Set<string>()
    const shares = new Map<string, number>()
    let cash = amount(START_CASH)
    for (const event of data.events as PaperEvent[]) {
      if (
        hasFee(event) ||
        (event.op === 'submit' && hasFee(event.draft)) ||
        (event.op === 'order-set' && event.entries.some((e) => hasFee(e) || hasFee(e.draft)))
      )
        return unavailable(fees)
      replay = applyPaperEvent(replay, event)
      if (replay.orders.length > lotHistoryLimit) return unavailable(limit)
      // applySet visits the newly inserted members in entry order. Every
      // subsequent release, fill, rule or observation has its own event.
      const changed =
        event.op === 'order-set'
          ? replay.orders.slice(0, event.entries.length)
          : [replay.orders.find((o) => o.id === event.id)]
      for (const [i, order] of changed.entries()) {
        if (
          !order ||
          (event.op === 'order-set' && (order.batch?.id !== event.id || order.batch.index !== i + 1))
        )
          return unavailable(mismatch)
        if (order.status !== 'filled') continue
        const { id, symbol, quantity: qty, fillPrice, side, updatedAt: at } = order
        if (used.has(id) || fillPrice === null || fillPrice <= 0 || at !== event.time)
          return unavailable(mismatch)
        if (at < (fills.at(-1)?.at ?? 0))
          return unavailable('Fill times run backward. The execution timeline cannot be verified.')
        if (order.fee !== 0) return unavailable(fees)
        const price = amount(fillPrice)
        const flow = integer((side === 'buy' ? -1 : 1) * qty * price)
        const held = integer((shares.get(symbol) ?? 0) + (side === 'buy' ? qty : -qty))
        if (held < 0) return unavailable(mismatch)
        shares.set(symbol, held)
        cash = integer(cash + flow)
        if (cash < 0) return unavailable(mismatch)
        used.add(id)
        fills.push({
          n: fills.length + 1,
          symbol,
          day: tradingDay(at),
          at,
          side,
          qty,
          price,
          cash: flow,
        })
      }
      if (cash !== amount(replay.cash)) return unavailable(mismatch)
    }
    // Require the complete current reducer snapshot, including reservations
    // and canceled orders. Equal aggregate cash alone cannot prove lot order.
    if (
      JSON.stringify(replay) !== JSON.stringify(book) ||
      fills.length !== book.orders.filter((o) => o.status === 'filled').length ||
      cash !== amount(book.cash)
    )
      return unavailable(mismatch)
    let basis = 0
    for (const pos of book.positions) {
      if (shares.get(pos.symbol) !== pos.quantity) return unavailable(mismatch)
      shares.delete(pos.symbol)
      basis = integer(basis + integer(Math.round(pos.averageCost * pos.quantity * lotScale)))
    }
    if (
      [...shares.values()].some(Boolean) ||
      integer(cash - amount(START_CASH) + basis) !== amount(book.realized)
    )
      return unavailable(mismatch)
    return { fills, source, error: null }
  } catch {
    return unavailable(
      'The ordered paper journal is incomplete, invalid or outside supported precision.',
    )
  }
}

interface OpenLot {
  buy: Execution
  remaining: number
}

function allocate(fills: Execution[], method: LotMethod, start: string, mark: number | null) {
  const lots: OpenLot[] = []
  const disposals: {
    buy: Execution
    sale: Execution
    qty: number
    basis: number
    proceeds: number
    gain: number
  }[] = []
  const timeline: { fill: Execution; held: number; gain: number; basis: number }[] = []
  let held = 0,
    cash = 0,
    basis = 0,
    realized = 0,
    range = 0
  for (const fill of fills) {
    const inRange = fill.day >= start
    let gain = 0
    cash = integer(cash + fill.cash)
    if (fill.side === 'buy') {
      lots.push({ buy: fill, remaining: fill.qty })
      held = integer(held + fill.qty)
      basis = integer(basis - fill.cash)
    } else {
      let remaining = fill.qty
      while (remaining > 0) {
        if (!lots.length) throw Error()
        // Tied unit prices keep the earlier execution. Only buys already
        // encountered are eligible, including when all times are identical.
        let index = method === 'LIFO' ? lots.length - 1 : 0
        if (method === 'High cost' || method === 'Low cost') {
          for (let i = 1; i < lots.length; i++) {
            const delta = lots[i].buy.price - lots[index].buy.price
            if (method === 'High cost' ? delta > 0 : delta < 0) index = i
          }
        }
        const lot = lots[index]
        const qty = Math.min(lot.remaining, remaining)
        const released = integer(qty * lot.buy.price)
        const proceeds = integer(qty * fill.price)
        const pnl = integer(proceeds - released)
        lot.remaining -= qty
        remaining -= qty
        held -= qty
        basis -= released
        gain = integer(gain + pnl)
        if (inRange)
          disposals.push({ buy: lot.buy, sale: fill, qty, basis: released, proceeds, gain: pnl })
        if (!lot.remaining) lots.splice(index, 1)
      }
    }
    realized = integer(realized + gain)
    if (held < 0 || basis < 0 || integer(cash + basis) !== realized) throw Error()
    if (inRange) {
      range = integer(range + gain)
      timeline.push({ fill, held, gain, basis })
    }
  }
  const open = lots.map((lot) => {
    const cost = integer(lot.buy.price * lot.remaining)
    const value = mark === null ? null : integer(mark * lot.remaining)
    return { ...lot, cost, value, gain: value === null ? null : integer(value - cost) }
  })
  if (
    open.reduce((sum, o) => integer(sum + o.remaining), 0) !== held ||
    open.reduce((sum, o) => integer(sum + o.cost), 0) !== basis
  )
    throw Error()
  const value = held === 0 ? 0 : mark === null ? null : integer(mark * held)
  const unrealized = value === null ? null : integer(value - basis)
  const total = value === null ? null : integer(cash + value)
  if (unrealized !== null && integer(realized + unrealized) !== total) throw Error()
  return { method, open, disposals, timeline, range, held, basis, realized, unrealized, total, cash }
}

export type LotModel = ReturnType<typeof allocate>
function validDate(s: string) {
  if (!s) return true
  if (!/^\d{4}-\d\d-\d\d$/.test(s)) return false
  const t = Date.parse(s + 'T00:00Z')
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === s
}

function lastPrice(quote: Quote | undefined, symbol: string, clock: number, last: number) {
  if (
    !quote ||
    quote.symbol !== symbol ||
    quote.last === null ||
    quote.last <= 0 ||
    !Number.isSafeInteger(clock) ||
    !quote.lastTime ||
    !Number.isSafeInteger(quote.lastTime) ||
    quote.lastTime < last ||
    quote.lastTime > clock
  )
    return null
  try {
    return amount(quote.last)
  } catch {
    return null
  }
}

export function compareLots(
  history: LotHistory,
  symbol: string,
  start: string,
  end: string,
  clock: number,
  quote?: Quote,
) {
  const fail = (error: string) => ({ error, models: [] as LotModel[], mark: null })
  if (history.error) return fail(history.error)
  if (!validDate(start) || !validDate(end) || (start && end && start > end))
    return fail('Choose valid dates with From on or before Through.')
  const all = history.fills.filter((f) => f.symbol === symbol)
  const entries = end ? all.filter((f) => f.day <= end) : all
  if (!entries.length) return fail('No fills for this symbol through the selected date.')
  try {
    // Never backfill a historical view with the latest quote.
    const historical = entries.length !== all.length || (end && end < tradingDay(clock))
    const candidate =
      history.source === 'demo' && !historical
        ? lastPrice(quote, symbol, clock, entries.at(-1)!.at)
        : null
    const quantity = entries.reduce((n, f) => n + (f.side === 'buy' ? f.qty : -f.qty), 0)
    const mark =
      candidate !== null && quantity > 0 && Number.isSafeInteger(candidate * quantity) ? candidate : null
    const models = lotMethods.map((method) => allocate(entries, method, start, mark))
    return { error: null, models, mark }
  } catch {
    return fail('The lot allocations could not be reconciled at paper precision.')
  }
}
