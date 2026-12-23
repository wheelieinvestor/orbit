import type { Quote, Source } from '../../shared/model.ts'
import { indices, isSymbol } from '../../shared/symbols.ts'
import { completedSession, sessionLabel, tradingDay } from '../../shared/sessions.ts'
import {
  copyRules,
  matchesCondition,
  ruleIssue,
  type ConditionGroup,
  type OrderRules,
  type PriceCondition,
} from './rules.ts'

export interface ExitTier {
  quantity: number
  target: number
  stop: number
}

export const MAX_TIERS = 3
export const MAX_SET_ORDERS = 8
export const SET_LABELS = {
  blast: 'Blast All',
  all: '1st Triggers All',
  sequence: '1st Triggers Sequence',
} as const
export type OrderSetMode = keyof typeof SET_LABELS
interface SetMember {
  id: string
  mode: OrderSetMode
  index: number
  count: number
  after?: string
  eligibleAt?: number
}
interface SetEntry {
  draft: PaperDraft
  reference: number
  quotedAt: number
}
export interface OrderSetReview {
  book: PaperBook
  mode: OrderSetMode
  entries: readonly SetEntry[]
  time: number
  projectedCash: number
  results: PaperOrder[]
}

export interface PaperDraft {
  symbol: string
  side: 'buy' | 'sell'
  type: 'market' | 'limit' | 'stop' | 'stop-limit' | 'trailing' | 'trailing-limit' | 'oco'
  quantity: number
  limitPrice?: number | null
  stopPrice?: number | null
  trailAmount?: number | null
  trailUnit?: 'dollars' | 'percent'
  limitOffset?: number
  tif?: 'day' | 'gtc'
  bracket?: ExitTier[]
  rules?: OrderRules
}
export interface PaperOrder extends PaperDraft {
  id: string
  status: 'queued' | 'working' | 'filled' | 'canceled'
  batch?: SetMember
  createdAt: number
  updatedAt: number
  fillPrice: number | null
  triggeredAt?: number
  trailAnchor?: number
  lastQuoteAt?: number
  filledLeg?: 'target' | 'stop'
  cancelReason?: string
  parentId?: string
  replaces?: string
  fee: number
}
export interface PaperPosition {
  symbol: string
  quantity: number
  averageCost: number
  realized: number
  reserved: number
}
export interface PaperBook {
  source: Source
  cash: number
  reserved: number
  realized: number
  positions: PaperPosition[]
  orders: PaperOrder[]
  revision: number
}
export interface PaperPreview {
  ok: boolean
  error: string | null
  price: number | null
  total: number | null
  willFill: boolean
  initialStop?: number
  initialLimit?: number
  availableCash: number
  availableQuantity: number
  fee: number
}

export const START_CASH = 100_000
const SCALE = 10_000
export const STALE_SECONDS = 15
const units = (n: number) => Math.round(n * SCALE)
const dollars = (n: number) => n / SCALE
const isPrice = (value: unknown): value is number =>
  typeof value === 'number' &&
  value > 0 &&
  Number.isSafeInteger(units(value)) &&
  dollars(units(value)) === value
const isClock = (time: number) => Number.isSafeInteger(time) && time > 0 && time < 10_000_000_000

export function emptyBook(source: Source): PaperBook {
  return { source, cash: START_CASH, reserved: 0, realized: 0, positions: [], orders: [], revision: 0 }
}

// These symbols must remain subscribed even when a trader switches watchlists.
// Once a submit gate fires it is latched. Its cancellation gate remains armed.
export function orderSymbols(order: PaperOrder) {
  const symbols = new Set([order.symbol])
  if (order.status === 'working' && order.rules) {
    if (order.triggeredAt == null) {
      for (const row of order.rules.conditions) symbols.add(row.symbol)
    }
    for (const row of order.rules.cancelWhen?.conditions ?? []) symbols.add(row.symbol)
  }
  return symbols
}

export function paperSymbols(book: PaperBook) {
  const required = new Set(book.positions.map((p) => p.symbol))
  for (const order of book.orders) {
    if (!isPending(order)) continue
    for (const symbol of orderSymbols(order)) required.add(symbol)
  }
  return [...required]
}

export function isPending(order: PaperOrder) {
  return order.status === 'working' || order.status === 'queued'
}

export function needsLimit(draft: PaperDraft) {
  return draft.type === 'limit' || draft.type === 'stop-limit' || draft.type === 'oco'
}

function hasLimit(draft: PaperDraft) {
  return needsLimit(draft) || draft.type === 'trailing-limit'
}

export function fixedStop(draft: PaperDraft) {
  return draft.type === 'stop' || draft.type === 'stop-limit' || draft.type === 'oco'
}

export const isTrailing = (draft: PaperDraft) =>
  draft.type === 'trailing' || draft.type === 'trailing-limit'
export const isStopLimit = (draft: PaperDraft) =>
  draft.type === 'stop-limit' || draft.type === 'trailing-limit'
export const supportsBracket = (draft: PaperDraft) =>
  draft.side === 'buy' && draft.type !== 'oco' && !isTrailing(draft) && !draft.rules

function conditional(draft: PaperDraft) {
  return fixedStop(draft) || isTrailing(draft)
}

// DAY ends at the regular close in New York, including scheduled early closes.
// Demo time stays on the simulated feed's clock. Elapsed wall time is irrelevant.
export function expired(order: PaperOrder, time: number) {
  return (
    isClock(time) &&
    time >= order.createdAt &&
    ((order.rules?.cancelAt !== undefined && time >= order.rules.cancelAt) ||
      (order.tif === 'day' &&
        (tradingDay(order.createdAt) !== tradingDay(time) || sessionLabel(time) !== 'Regular hours')))
  )
}

// Round percentage distances away from the anchor to a whole 1/10,000 USD.
// Integer math keeps the stop strictly above or below even sub-penny quotes.
function trailingPrice(draft: PaperDraft, anchor: number) {
  const base = units(anchor)
  const offset = units(draft.trailAmount!)
  const distance =
    draft.trailUnit === 'percent'
      ? Number((BigInt(base) * BigInt(offset) + 999_999n) / 1_000_000n)
      : offset
  return dollars(base + (draft.side === 'buy' ? distance : -distance))
}

function trailingLimit(draft: PaperDraft, stop: number) {
  return dollars(units(stop) + (draft.side === 'buy' ? 1 : -1) * units(draft.limitOffset!))
}

function bracketIssue(draft: PaperDraft, reference: number) {
  if (!draft.bracket) return null
  const basis =
    draft.type === 'limit' ? Math.min(draft.limitPrice!, reference) : (draft.stopPrice ?? reference)
  const ceiling = draft.type === 'stop-limit' ? draft.limitPrice! : basis
  if (draft.bracket.some((t) => t.stop >= basis || t.target <= ceiling))
    return 'Set exits below and above the entry price. A stop-limit target must exceed its limit.'
  return null
}

export function invalidDraft(draft: PaperDraft): string | null {
  if (!draft || !isSymbol(draft.symbol) || indices.has(draft.symbol)) return 'Choose a stock or ETF.'
  if (
    !['buy', 'sell'].includes(draft.side) ||
    !['limit', 'market', 'stop', 'stop-limit', 'trailing', 'trailing-limit', 'oco'].includes(draft.type)
  )
    return 'Choose an order side and type.'
  if (!Number.isSafeInteger(draft.quantity) || draft.quantity <= 0)
    return 'Enter a positive whole number of shares.'
  if (draft.tif !== undefined && draft.tif !== 'day' && draft.tif !== 'gtc') return 'Choose DAY or GTC.'
  if (draft.rules !== undefined) {
    if (draft.type !== 'limit' || draft.bracket !== undefined)
      return 'Order rules require a plain limit without attached exits.'
    const issue = ruleIssue(draft.rules)
    if (issue) return issue
  }
  if (draft.bracket !== undefined) {
    if (
      !supportsBracket(draft) ||
      !Array.isArray(draft.bracket) ||
      !draft.bracket.length ||
      draft.bracket.length > MAX_TIERS
    )
      return 'Choose a market, limit, stop or stop-limit buy with up to three exits.'
    let allocated = 0
    for (const tier of draft.bracket) {
      if (
        !tier ||
        !Number.isSafeInteger(tier.quantity) ||
        tier.quantity <= 0 ||
        !isPrice(tier.target) ||
        !isPrice(tier.stop) ||
        tier.target <= tier.stop ||
        !Number.isSafeInteger(units(tier.target) * tier.quantity)
      )
        return 'Each bracket requires whole shares, a positive stop and a higher target.'
      allocated += tier.quantity
    }
    if (allocated !== draft.quantity) return 'Split all entry shares across your exits.'
  }
  if (needsLimit(draft) && !isPrice(draft.limitPrice))
    return 'Enter a positive limit with up to four decimal places.'
  if (fixedStop(draft) && !isPrice(draft.stopPrice))
    return 'Enter a positive stop with up to four decimal places.'
  if ((!needsLimit(draft) && draft.limitPrice != null) || (!fixedStop(draft) && draft.stopPrice != null))
    return 'Check the prices for this order type.'
  if (draft.type === 'trailing-limit') {
    if (draft.limitOffset !== 0 && !isPrice(draft.limitOffset))
      return 'Enter a nonnegative dollar offset with up to four decimal places.'
  } else if (draft.limitOffset !== undefined) return 'Remove the limit offset.'
  if (isTrailing(draft)) {
    if (!isPrice(draft.trailAmount)) return 'Enter a positive trail with up to four decimal places.'
    if (draft.trailUnit !== undefined && draft.trailUnit !== 'dollars' && draft.trailUnit !== 'percent')
      return 'Choose a dollar or percent trail.'
    if (draft.trailUnit === 'percent' && draft.trailAmount >= 100) return 'Enter a trail below 100%.'
  } else if (draft.trailUnit !== undefined || draft.trailAmount != null)
    return 'Remove the trailing offset.'
  if (draft.type === 'oco' && draft.side !== 'sell') return 'OCO exits require held shares.'
  if (draft.type === 'stop-limit') {
    const buy = draft.side === 'buy'
    if (buy ? draft.limitPrice! < draft.stopPrice! : draft.limitPrice! > draft.stopPrice!)
      return buy ? 'Buy limit must be at or above the stop.' : 'Sell limit must be at or below the stop.'
  }
  return null
}

function stopIssue(draft: PaperDraft, reference: number, stop: number) {
  if (!isPrice(stop)) return 'Choose a trail that leaves a valid positive stop.'
  if (draft.side === 'buy' ? stop <= reference : stop >= reference)
    return draft.side === 'buy' ? 'Set the stop above the ask.' : 'Set the stop below the bid.'
  if (draft.type === 'oco' && draft.limitPrice! <= reference) return 'Set the OCO target above the bid.'
  return null
}

function initialStop(draft: PaperDraft, reference: number) {
  return isTrailing(draft) ? trailingPrice(draft, reference) : draft.stopPrice!
}

function clockIssue(time: number | null, asOf: number, source: Source) {
  if (time === null || !isClock(time) || time > asOf) return 'Waiting for valid bid and ask times.'
  if (
    source !== 'demo'
      ? asOf - time > STALE_SECONDS || sessionLabel(time) !== 'Regular hours'
      : time !== asOf
  )
    return 'The bid or ask is stale. Wait for a fresh quote.'
  return null
}

export function quoteIssue(
  ticker: string,
  quote: Quote | undefined | null,
  asOf: number,
  source: Source,
): string | null {
  if (!isClock(asOf)) return 'Waiting for the market clock.'
  if (source !== 'demo' && sessionLabel(asOf) !== 'Regular hours')
    return 'Paper fills pause outside regular market hours.'
  if (quote?.symbol !== ticker) return 'Waiting for this symbol’s quote.'
  if (quote.closeDate != null) return 'A session close cannot trigger a paper order.'
  if (!isPrice(quote.bid) || !isPrice(quote.ask)) return 'A positive bid and ask are required.'
  if (quote.bid > quote.ask) return 'The bid exceeds the ask. Wait for a new quote.'
  for (const size of [quote.bidSize, quote.askSize]) {
    if (size != null && (!Number.isFinite(size) || size <= 0)) return 'Waiting for a two-sided quote.'
  }
  return clockIssue(quote.bidTime, asOf, source) ?? clockIssue(quote.askTime, asOf, source)
}

function meetsLimit(draft: PaperDraft, price: number) {
  return (
    hasLimit(draft) && (draft.side === 'buy' ? price <= draft.limitPrice! : price >= draft.limitPrice!)
  )
}

function sidePrice(draft: PaperDraft, quote: Quote) {
  return draft.side === 'buy' ? quote.ask! : quote.bid!
}

function sideTime(draft: PaperDraft, quote: Quote) {
  return draft.side === 'buy' ? quote.askTime! : quote.bidTime!
}

function capacity(book: PaperBook, draft: PaperDraft) {
  const pos = book.positions.find((p) => p.symbol === draft.symbol)
  return {
    availableCash: dollars(units(book.cash) - units(book.reserved)),
    availableQuantity: pos ? pos.quantity - pos.reserved : 0,
  }
}

function overLimit(book: PaperBook, draft: PaperDraft, price: number): string | null {
  const { availableCash, availableQuantity } = capacity(book, draft)
  const cost = units(price) * draft.quantity
  if (!Number.isSafeInteger(cost)) return 'Order amount is too large.'
  if (draft.side === 'buy' && cost > units(availableCash)) return 'Insufficient unreserved paper cash.'
  if (draft.side === 'sell') {
    if (draft.quantity > availableQuantity)
      return 'Insufficient unreserved shares. Short selling is off.'
    if (!Number.isSafeInteger(units(book.cash) + cost)) return 'Order amount is too large.'
  }
  return null
}

export function preview(
  book: PaperBook,
  draft: PaperDraft,
  quote: Quote | undefined | null,
  asOf: number,
  source: Source,
): PaperPreview {
  const state = { ...capacity(book, draft), fee: 0 }
  const reason =
    book.source !== source
      ? 'The paper account and quote source differ.'
      : (invalidDraft(draft) ?? quoteIssue(draft.symbol, quote, asOf, source))
  if (reason || !quote)
    return { ...state, ok: false, error: reason, price: null, total: null, willFill: false }
  const reference = sidePrice(draft, quote)
  const problem =
    draft.tif === 'day' && sessionLabel(asOf) !== 'Regular hours'
      ? 'DAY orders require a regular session.'
      : draft.rules
        ? ruleIssue(draft.rules, asOf, draft.tif)
        : bracketIssue(draft, reference)
  if (problem) return { ...state, ok: false, error: problem, price: null, total: null, willFill: false }
  const stop = conditional(draft) ? initialStop(draft, reference) : undefined
  if (stop !== undefined) {
    const error = stopIssue(draft, reference, stop)
    if (error) return { ...state, ok: false, error, price: null, total: null, willFill: false }
  }
  const willFill =
    draft.type === 'market' || (draft.type === 'limit' && !draft.rules && meetsLimit(draft, reference))
  const limit = draft.type === 'trailing-limit' ? trailingLimit(draft, stop!) : draft.limitPrice
  if (draft.type === 'trailing-limit' && !isPrice(limit))
    return {
      ...state,
      ok: false,
      error: 'Choose a smaller offset to keep a positive limit.',
      price: null,
      total: null,
      willFill: false,
    }
  const price = willFill ? reference : hasLimit(draft) ? limit! : stop!
  const total = units(price) * draft.quantity
  const error = overLimit(book, draft, price)
  return {
    ...state,
    ok: !error,
    ...(stop !== undefined ? { initialStop: stop } : {}),
    ...(draft.type === 'trailing-limit' ? { initialLimit: limit! } : {}),
    error,
    price,
    total: Number.isSafeInteger(total) ? dollars(total) : null,
    willFill: willFill && !error,
  }
}

export function markBook(book: PaperBook, quotes: ReadonlyMap<string, Quote>) {
  const positions = book.positions.map((position) => {
    const quote = quotes.get(position.symbol)
    const last = quote?.symbol === position.symbol && isPrice(quote.last) ? quote.last : null
    const value = last === null ? null : units(last) * position.quantity
    const marketValue = value !== null && Number.isSafeInteger(value) ? dollars(value) : null
    // Use the same residual basis as settle(), including any fractional unit
    // left by proportional sales. Never divide by a rounded display price.
    const basis = units(position.averageCost * position.quantity)
    const unrealized = marketValue === null ? null : dollars(units(marketValue) - basis)
    const openPercent = unrealized == null || basis <= 0 ? null : 100 * (units(unrealized) / basis)
    return {
      ...position,
      last,
      marketValue,
      unrealized,
      openPercent,
      costBasis: dollars(basis),
      available: position.quantity - position.reserved,
    }
  })
  const hasMissing = positions.some((p) => p.marketValue === null)
  const market = positions.reduce((sum, p) => sum + units(p.marketValue ?? 0), 0)
  const pnl = positions.reduce((sum, p) => sum + units(p.unrealized ?? 0), 0)
  const valid = !hasMissing && Number.isSafeInteger(units(book.cash) + market)
  return {
    positions,
    marketValue: valid ? dollars(market) : null,
    equity: valid ? dollars(units(book.cash) + market) : null,
    unrealized: valid ? dollars(pnl) : null,
  }
}

// Today's change on open names includes today's realized sales. Reconstruct
// opening shares from the fill journal instead of repricing today's buys at
// yesterday's close. Use the same integer units as the book.
export function sessionProfit(book: PaperBook, quotes: ReadonlyMap<string, Quote>, asOf: number) {
  const result = new Map<string, number>()
  if (!isClock(asOf)) return result
  const day = tradingDay(asOf),
    closed = completedSession(asOf)
  const flows = new Map<string, { date: string; opening: number; cash: number; valid: boolean }>()
  for (const { symbol, quantity } of book.positions) {
    const q = quotes.get(symbol)
    if (!q || q.symbol !== symbol || !isPrice(q.last) || quantity <= 0) continue
    if (
      q.closeDate
        ? q.closeDate !== closed
        : !q.lastTime || !isClock(q.lastTime) || q.lastTime > asOf || tradingDay(q.lastTime) !== day
    )
      continue
    flows.set(symbol, {
      date: q.closeDate ?? day,
      opening: quantity,
      cash: quantity * units(q.last),
      valid: true,
    })
  }
  for (const order of book.orders) {
    const flow = flows.get(order.symbol)
    if (!flow || order.status !== 'filled') continue
    if (!isClock(order.updatedAt) || order.updatedAt > asOf || !isPrice(order.fillPrice)) {
      flow.valid = false
      continue
    }
    const date = tradingDay(order.updatedAt)
    if (date < flow.date) continue
    if (date > flow.date) {
      flow.valid = false
      continue
    }
    const shares = order.side === 'buy' ? -order.quantity : order.quantity
    flow.opening += shares
    flow.cash += shares * units(order.fillPrice) - units(order.fee)
    if (!Number.isSafeInteger(flow.cash)) flow.valid = false
  }
  for (const [symbol, flow] of flows) {
    if (!flow.valid || flow.opening < 0) continue
    const prev = quotes.get(symbol)?.previousClose
    if (flow.opening && !isPrice(prev)) continue
    const pnl = flow.cash - flow.opening * units(prev ?? 0)
    if (Number.isSafeInteger(pnl)) result.set(symbol, dollars(pnl))
  }
  return result
}

// The local journal only contains simulated instructions and results. No quote snapshots,
// upstream credentials or real account state are needed to reconstruct an account.
export type PaperEvent =
  | {
      op: 'order-set'
      id: string
      time: number
      wall: number
      mode: OrderSetMode
      entries: readonly SetEntry[]
    }
  | { op: 'release'; id: string; time: number; quotedAt: number; price: number }
  | {
      op: 'submit'
      id: string
      time: number
      wall: number
      draft: PaperDraft
      price: number | null
      reference?: number
      quotedAt?: number
      replaceId?: string
    }
  | { op: 'observe'; id: string; time: number; quotedAt: number; price: number }
  | {
      op: 'rule'
      id: string
      time: number
      quotedAt: number
      price: number
      matches: RuleMatch[]
      cancelReadings?: RuleMatch[]
    }
  | { op: 'rule-cancel'; id: string; time: number; matches: RuleMatch[] }
  | { op: 'fill'; id: string; time: number; price: number; quotedAt?: number }
  | { op: 'cancel'; id: string; time: number }
  | { op: 'expire'; id: string; time: number }

export function orderKey(draft: PaperDraft) {
  return [
    draft.symbol,
    draft.side,
    draft.type,
    draft.quantity,
    needsLimit(draft) ? draft.limitPrice : '',
    fixedStop(draft) ? draft.stopPrice : '',
    isTrailing(draft) ? draft.trailAmount : '',
    isTrailing(draft) ? (draft.trailUnit ?? 'dollars') : '',
    draft.limitOffset ?? '',
    draft.tif ?? 'gtc',
    ...(draft.rules ? [JSON.stringify(copyRules(draft.rules))] : []),
    ...(draft.bracket ?? []).flatMap(({ quantity, target, stop }) => [quantity, target, stop]),
  ].join('|')
}

export function canonical(draft: PaperDraft): PaperDraft {
  const { symbol, side, type, quantity } = draft
  return {
    symbol,
    side,
    type,
    quantity,
    limitPrice: needsLimit(draft) ? draft.limitPrice : null,
    ...(fixedStop(draft) ? { stopPrice: draft.stopPrice } : {}),
    ...(isTrailing(draft)
      ? { trailAmount: draft.trailAmount, trailUnit: draft.trailUnit ?? 'dollars' }
      : {}),
    ...(type === 'trailing-limit' ? { limitOffset: draft.limitOffset } : {}),
    ...(draft.tif ? { tif: draft.tif } : {}),
    ...(draft.rules ? { rules: copyRules(draft.rules) } : {}),
    ...(draft.bracket
      ? { bracket: draft.bracket.map(({ quantity, target, stop }) => ({ quantity, target, stop })) }
      : {}),
  }
}

// Once a stop-limit has triggered, only its active limit may be edited.
export function amendDraft(order: PaperOrder): PaperDraft {
  // A price edit retains cancellation rules without rearming a satisfied submit gate.
  if (order.rules && order.triggeredAt !== undefined)
    return canonical({
      ...order,
      rules:
        order.rules.cancelAt || order.rules.cancelWhen
          ? {
              cancelAt: order.rules.cancelAt,
              cancelWhen: order.rules.cancelWhen,
              join: 'any',
              conditions: [],
            }
          : undefined,
    })
  if (isStopLimit(order) && order.triggeredAt !== undefined)
    return canonical({ ...order, type: 'limit' })
  return canonical(order)
}

// Model a release for preview without publishing anything. The submit event
// rechecks and replaces the old order in one immutable ledger transaction.
export function replacementBasis(book: PaperBook, id: string, draft: PaperDraft, time: number) {
  if (draft.rules !== undefined && ruleIssue(draft.rules)) throw new Error('Check the order rules.')
  const old = book.orders.find((o) => o.id === id)
  if (old?.batch) throw new Error('Cancel the order set row before entering new terms.')
  if (!old || old.status !== 'working' || old.updatedAt > time || expired(old, time))
    throw new Error('This order is no longer available to replace.')
  const original = amendDraft(old)
  if (
    old.symbol !== draft.symbol ||
    old.side !== draft.side ||
    original.type !== draft.type ||
    !!old.bracket !== !!draft.bracket ||
    (old.parentId && old.quantity !== draft.quantity)
  )
    throw new Error('Keep the same symbol, side, order type and linked exits.')
  if (orderKey(original) === orderKey(draft)) throw new Error('Change at least one order term.')
  const released = applyPaperEvent(book, { op: 'cancel', id, time })
  return released
}

export function submission(
  book: PaperBook,
  draft: PaperDraft,
  quote: Quote | undefined,
  asOf: number,
  id: string,
  wall: number,
  replaceId?: string,
): PaperEvent {
  const basis = replaceId !== undefined ? replacementBasis(book, replaceId, draft, asOf) : book
  const result = preview(basis, draft, quote, asOf, book.source)
  if (!result.ok) throw new Error(result.error ?? 'Check the order details.')
  return {
    op: 'submit',
    id,
    wall,
    time: asOf,
    draft: canonical(draft),
    ...(replaceId !== undefined ? { replaceId } : {}),
    ...((conditional(draft) || draft.bracket) && quote
      ? { reference: sidePrice(draft, quote), quotedAt: sideTime(draft, quote) }
      : {}),
    price: result.willFill ? result.price : null,
  }
}

// Only record observations that change the order. Replay derives the action again
// from the order and its executable side, never from a client-supplied fill flag.
function transition(order: PaperOrder, price: number) {
  const buy = order.side === 'buy'
  if (order.type === 'oco' && meetsLimit(order, price)) return 'target'
  if (isStopLimit(order) && order.triggeredAt !== undefined)
    return meetsLimit(order, price) ? 'fill' : null
  if (buy ? price >= order.stopPrice! : price <= order.stopPrice!)
    return isStopLimit(order) && !meetsLimit(order, price) ? 'activate' : 'fill'
  if (isTrailing(order) && (buy ? price < order.trailAnchor! : price > order.trailAnchor!)) return 'move'
  return null
}

// For a mark, both sides must postdate the gate. Keep the two extremal
// timestamps and exact half-tick midpoint, without persisting a quote snapshot.
interface RuleMatch {
  index: number
  from: number
  through: number
  price: number
}

export interface RuleFeed {
  quotes?: ReadonlyMap<string, Quote>
  previous: ReadonlyMap<string, number>
  observed: Map<string, number>
}

export function conditionValue(row: PriceCondition, quote: Quote) {
  if (row.method !== 'mark') return quote[row.method]!
  const sum = units(quote.bid!) + units(quote.ask!)
  return Number.isSafeInteger(sum) ? sum / (SCALE * 2) : null
}

// Preserve side-specific watermarks across non-triggering updates, even when
// the limit itself has no eligible quote. Never combine old and new matches.
function ruleReadings(
  order: PaperOrder,
  action: 'submit' | 'cancel',
  quote: Quote | undefined,
  asOf: number,
  source: Source,
  feed?: RuleFeed,
) {
  const matches: RuleMatch[] = []
  const group = action === 'submit' ? order.rules : order.rules?.cancelWhen
  if (!group || (action === 'submit' && order.triggeredAt != null)) return matches
  const start = Math.max(
    order.createdAt,
    action === 'submit' ? (order.rules?.submitAt ?? 0) : (order.triggeredAt ?? 0),
  )
  for (const [index, row] of group.conditions.entries()) {
    const selected = row.symbol === order.symbol ? quote : feed?.quotes?.get(row.symbol)
    const valid = selected && !quoteIssue(row.symbol, selected, asOf, source)
    let fresh = !!valid
    for (const field of ['bidTime', 'askTime'] as const) {
      if ((field === 'bidTime' && row.method === 'ask') || (field === 'askTime' && row.method === 'bid'))
        continue
      const key = order.id + ':' + action + ':' + index + ':' + field
      const minimum = Math.max(start, feed?.previous.get(key) ?? 0)
      const t = valid ? selected[field]! : 0
      if (t < minimum) fresh = false
      feed?.observed.set(key, Math.max(t, minimum))
    }
    if (!fresh || !selected) continue
    const price = conditionValue(row, selected)
    if (price === null) continue
    const a = row.method === 'ask' ? selected.askTime! : selected.bidTime!
    const b = row.method === 'bid' ? selected.bidTime! : selected.askTime!
    matches.push({ index, from: Math.min(a, b), through: Math.max(a, b), price })
  }
  return matches
}

function requiredMatches(rules: ConditionGroup) {
  return rules.join === 'all' ? rules.conditions.length : Math.min(1, rules.conditions.length)
}

function matchingReadings(group: ConditionGroup, readings: RuleMatch[]) {
  return readings
    .filter((m) => matchesCondition(group.conditions[m.index], m.price))
    .slice(0, requiredMatches(group))
}

export function evaluateQuote(
  order: PaperOrder,
  quote: Quote | undefined,
  asOf: number,
  source: Source,
  latest = 0,
  feed?: RuleFeed,
): { quotedAt: number; event: PaperEvent | null } | null {
  if (!isPending(order) || asOf < order.updatedAt) return null
  if (expired(order, asOf))
    return { quotedAt: latest, event: { op: 'expire', id: order.id, time: asOf } }
  if (order.status === 'queued' && order.batch?.eligibleAt === undefined) return null
  // A cancel signal remains armed before the submit time and after activation.
  // It can release the order even if the stock itself has no current quote.
  const cancel = order.rules?.cancelWhen
  const cancelReadings = cancel ? ruleReadings(order, 'cancel', quote, asOf, source, feed) : []
  if (cancel) {
    const matches = matchingReadings(cancel, cancelReadings)
    if (matches.length === requiredMatches(cancel))
      return { quotedAt: latest, event: { op: 'rule-cancel', id: order.id, time: asOf, matches } }
  }
  const readings = order.rules ? ruleReadings(order, 'submit', quote, asOf, source, feed) : []
  if (!quote || quoteIssue(order.symbol, quote, asOf, source)) return null
  const price = sidePrice(order, quote)
  const quotedAt = sideTime(order, quote)
  if (quotedAt < Math.max(order.createdAt, order.lastQuoteAt ?? 0, order.batch?.eligibleAt ?? 0, latest))
    return null
  if (order.status === 'queued')
    return { quotedAt, event: { op: 'release', id: order.id, time: asOf, price, quotedAt } }
  let event: PaperEvent | null = null
  if (order.rules) {
    const active = order.triggeredAt !== undefined
    const gate = order.triggeredAt ?? order.rules.submitAt ?? order.createdAt
    const required = active ? 0 : requiredMatches(order.rules)
    // Missing cancellation inputs block activation and execution. Every
    // observation must be available by the time of the executable quote.
    const allowed =
      !cancel ||
      (cancelReadings.length === cancel.conditions.length &&
        cancelReadings.every((m) => m.through <= quotedAt))
    const proof = matchingReadings(
      order.rules,
      readings.filter((m) => m.through <= quotedAt),
    )
    if (
      allowed &&
      quotedAt >= gate &&
      proof.length === required &&
      (!active || meetsLimit(order, price))
    )
      event = {
        op: 'rule',
        id: order.id,
        time: asOf,
        price,
        quotedAt,
        matches: proof,
        ...(cancel ? { cancelReadings } : {}),
      }
  } else if (order.type === 'limit') {
    if (meetsLimit(order, price))
      event = { op: 'fill', id: order.id, time: asOf, price, ...(order.batch ? { quotedAt } : {}) }
  } else if (transition(order, price))
    event = { op: 'observe', id: order.id, time: asOf, price, quotedAt }
  return { quotedAt, event }
}

export function pendingFill(
  order: PaperOrder,
  quote: Quote | undefined,
  asOf: number,
  source: Source,
): PaperEvent | null {
  return evaluateQuote(order, quote, asOf, source)?.event ?? null
}

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('Invalid paper ledger entry.')
}

// Cash and cost basis use integer 1/10,000 USD units. When shares are sold, release
// proportional basis, carrying any rounding residue into the remaining shares.
function settle(book: PaperBook, order: PaperOrder) {
  const existing = book.positions.find((p) => p.symbol === order.symbol)
  const pos = existing ?? { symbol: order.symbol, quantity: 0, averageCost: 0, realized: 0, reserved: 0 }
  const isBuy = order.side === 'buy'
  const amount = units(order.fillPrice!) * order.quantity
  const basis = units(pos.averageCost * pos.quantity)
  const nextQuantity = pos.quantity + (isBuy ? order.quantity : -order.quantity)
  const released = isBuy
    ? 0
    : nextQuantity === 0
      ? basis
      : Math.round(basis * (order.quantity / pos.quantity))
  const nextBasis = basis + (isBuy ? amount : -released)
  const gain = isBuy ? 0 : amount - released
  check(
    Number.isSafeInteger(nextBasis) &&
      nextBasis >= 0 &&
      Number.isSafeInteger(nextQuantity) &&
      nextQuantity >= pos.reserved,
  )
  book.cash = dollars(units(book.cash) + (isBuy ? -amount : amount))
  book.realized = dollars(units(book.realized) + gain)
  pos.quantity = nextQuantity
  pos.realized = dollars(units(pos.realized) + gain)
  pos.averageCost = nextQuantity ? dollars(nextBasis) / nextQuantity : 0
  if (!existing) book.positions.push(pos)
  if (nextQuantity === 0) book.positions = book.positions.filter((p) => p !== pos)
}

function reserve(book: PaperBook, order: PaperOrder, sign: 1 | -1) {
  const price = hasLimit(order) ? order.limitPrice : order.stopPrice
  check(order.type !== 'market' && isPrice(price))
  if (order.side === 'buy') {
    book.reserved = dollars(units(book.reserved) + sign * units(price) * order.quantity)
    check(book.reserved >= 0 && book.reserved <= book.cash)
  } else {
    const position = book.positions.find((p) => p.symbol === order.symbol)
    check(position)
    position.reserved += sign * order.quantity
    check(position.reserved >= 0 && position.reserved <= position.quantity)
  }
}

function reserveWorking(book: PaperBook, order: PaperOrder) {
  const price = hasLimit(order) ? order.limitPrice : order.stopPrice
  check(isPrice(price) && !overLimit(book, order, price))
  reserve(book, order, 1)
}

function armExits(book: PaperBook, parent: PaperOrder) {
  if (parent.status !== 'filled' || !parent.bracket) return
  const fillTime = parent.updatedAt
  for (const [i, tier] of parent.bracket.entries()) {
    const exit: PaperOrder = {
      id: parent.id + '_exit_' + (i + 1),
      parentId: parent.id,
      symbol: parent.symbol,
      quantity: tier.quantity,
      type: 'oco',
      side: 'sell',
      limitPrice: tier.target,
      stopPrice: tier.stop,
      tif: parent.tif ?? 'gtc',
      createdAt: fillTime,
      updatedAt: fillTime,
      fee: 0,
      fillPrice: null,
      status: 'working',
    }
    check(!book.orders.some((o) => o.id === exit.id))
    // The entry can gap through a reviewed exit. Keep the original prices.
    // Only a bid observed after activation may settle the new linked exit.
    reserve(book, exit, 1)
    book.orders.unshift(exit)
  }
}

function observe(book: PaperBook, order: PaperOrder, event: Extract<PaperEvent, { op: 'observe' }>) {
  check(
    conditional(order) &&
      isPrice(event.price) &&
      event.quotedAt >= Math.max(order.createdAt, order.lastQuoteAt ?? 0) &&
      !clockIssue(event.quotedAt, event.time, book.source),
  )
  const action = transition(order, event.price)
  check(action)
  order.lastQuoteAt = event.quotedAt
  if (action === 'move') {
    order.trailAnchor = event.price
    order.stopPrice = trailingPrice(order, event.price)
    if (order.type === 'trailing-limit') order.limitPrice = trailingLimit(order, order.stopPrice)
    reserveWorking(book, order)
    return
  }
  if (action !== 'target') order.triggeredAt ??= event.time
  if (action === 'activate') {
    reserveWorking(book, order)
    return
  }
  // A stop-market can gap past its reservation. Never spend another order's
  // collateral or leave an unfunded market instruction waiting for a better price.
  const reason = overLimit(book, order, event.price)
  if (reason) {
    order.status = 'canceled'
    order.cancelReason = reason
    return
  }
  if (order.type === 'oco') order.filledLeg = action === 'target' ? 'target' : 'stop'
  order.status = 'filled'
  order.fillPrice = event.price
  settle(book, order)
}

type RuleEvent = Extract<PaperEvent, { op: 'rule' | 'rule-cancel' }>

// Replay derives both outcomes from the observations. The same symbol and
// method cannot supply contradictory readings to the two independent groups.
function verifyReadings(
  source: Source,
  order: PaperOrder,
  event: RuleEvent,
  group: ConditionGroup,
  readings: RuleMatch[],
  start: number,
  seen: Map<string, RuleMatch>,
) {
  const used = new Set<number>()
  for (const m of readings) {
    check(m && Number.isInteger(m.index) && !used.has(m.index))
    used.add(m.index)
    const row = group.conditions[m.index]
    check(
      row &&
        m.from >= start &&
        m.from <= m.through &&
        !clockIssue(m.from, event.time, source) &&
        !clockIssue(m.through, event.time, source),
    )
    const halfTicks = Math.round(m.price * SCALE * 2)
    check(
      typeof m.price === 'number' &&
        m.price > 0 &&
        (row.method === 'mark'
          ? Number.isSafeInteger(halfTicks) && halfTicks / (SCALE * 2) === m.price
          : m.from === m.through && isPrice(m.price)),
    )
    const key = row.symbol + ':' + row.method
    const prior = seen.get(key)
    if (prior) check(prior.price === m.price && prior.from === m.from && prior.through === m.through)
    seen.set(key, m)
    if (event.op === 'rule') {
      check(m.through <= event.quotedAt)
      if (row.symbol === order.symbol) {
        const buy = order.side === 'buy'
        check(buy ? m.price <= event.price : m.price >= event.price)
        if (row.method === (buy ? 'ask' : 'bid'))
          check(m.price === event.price && m.through === event.quotedAt)
        if (row.method === 'mark') check(m.through === event.quotedAt)
      }
    }
  }
  return matchingReadings(group, readings).length === requiredMatches(group)
}

function applyRule(book: PaperBook, order: PaperOrder, event: RuleEvent) {
  const rules = order.rules
  check(rules && order.type === 'limit' && Array.isArray(event.matches))
  const cancel = rules.cancelWhen
  const cancelStart = order.triggeredAt ?? order.createdAt
  const seen = new Map<string, RuleMatch>()
  if (event.op === 'rule-cancel') {
    check(cancel && event.matches.length === requiredMatches(cancel))
    check(verifyReadings(book.source, order, event, cancel, event.matches, cancelStart, seen))
    order.status = 'canceled'
    order.cancelReason = 'Quote condition met'
    return
  }
  if (cancel) {
    const readings = event.cancelReadings
    check(Array.isArray(readings) && readings.length === cancel.conditions.length)
    check(!verifyReadings(book.source, order, event, cancel, readings, cancelStart, seen))
  } else check(event.cancelReadings === undefined)
  const start = Math.max(
    order.createdAt,
    rules.submitAt ?? 0,
    order.triggeredAt ?? 0,
    order.lastQuoteAt ?? 0,
  )
  check(
    isPrice(event.price) &&
      event.quotedAt >= start &&
      !clockIssue(event.quotedAt, event.time, book.source),
  )
  if (order.triggeredAt === undefined) {
    check(event.matches.length === requiredMatches(rules))
    check(verifyReadings(book.source, order, event, rules, event.matches, start, seen))
    order.triggeredAt = event.time
  } else check(!event.matches.length && meetsLimit(order, event.price))
  order.lastQuoteAt = event.quotedAt
  if (!meetsLimit(order, event.price)) {
    reserveWorking(book, order)
    return
  }
  check(!overLimit(book, order, event.price))
  order.status = 'filled'
  order.fillPrice = event.price
  settle(book, order)
}

type SetEvent = Extract<PaperEvent, { op: 'order-set' }>

function checkSetShape(mode: OrderSetMode, entries: readonly unknown[]) {
  if (typeof mode !== 'string' || !Object.hasOwn(SET_LABELS, mode))
    throw new Error('Choose an order set type.')
  if (!Array.isArray(entries) || entries.length < 2 || entries.length > MAX_SET_ORDERS)
    throw new Error('An order set needs two to eight orders.')
}

// Project in release order. Siblings need their own collateral before any
// proceeds from that wave become available. Only active rows reserve assets.
function projectSet(book: PaperBook, { mode, entries, time }: SetEvent) {
  checkSetShape(mode, entries)
  const seen = new Set<string>()
  const shares = new Map(book.positions.map((p) => [p.symbol, p.quantity - p.reserved]))
  let cash = units(book.cash) - units(book.reserved)
  let predecessorFilled = false
  for (let start = 0; start < entries.length;) {
    const end = mode === 'sequence' || (mode === 'all' && start === 0) ? start + 1 : entries.length
    const incoming = new Map<string, number>()
    let proceeds = 0
    for (let i = start; i < end; i++) {
      const { draft, reference, quotedAt } = entries[i]
      const fail = (message: string): never => {
        throw new Error('Row ' + (i + 1) + ' · ' + message)
      }
      const issue = invalidDraft(draft)
      if (issue) fail(issue)
      if (
        !['market', 'limit', 'stop', 'stop-limit'].includes(draft.type) ||
        draft.rules ||
        draft.bracket
      )
        fail('Choose a market, limit, stop or stop-limit without attached orders.')
      if (draft.tif === 'day' && sessionLabel(time) !== 'Regular hours')
        fail('DAY orders require a regular session.')
      check(isPrice(reference) && !clockIssue(quotedAt, time, book.source))
      if (fixedStop(draft)) {
        const problem = stopIssue(draft, reference, draft.stopPrice!)
        if (problem) fail(problem)
      }
      const key = orderKey(draft)
      if (seen.has(key)) fail('Duplicate order. Combine identical quantities or change the terms.')
      seen.add(key)
      const active: boolean = i === 0 || mode === 'blast' || (predecessorFilled && quotedAt >= time)
      const fillsNow: boolean =
        active && (draft.type === 'market' || (draft.type === 'limit' && meetsLimit(draft, reference)))
      if (i === 0 || mode === 'sequence') predecessorFilled = fillsNow
      // A delayed limit cannot rely on a price improvement seen before
      // its gate opens. Project its own price, even if it crosses today.
      const price =
        fillsNow || draft.type === 'market' ? reference : (draft.limitPrice ?? draft.stopPrice!)
      const amount = units(price) * draft.quantity
      if (!Number.isSafeInteger(amount)) fail('Order amount is too large.')
      if (draft.side === 'buy') {
        if (cash < amount) fail('Insufficient unreserved paper cash at this step.')
        cash -= amount
        incoming.set(draft.symbol, (incoming.get(draft.symbol) ?? 0) + draft.quantity)
      } else {
        const held = shares.get(draft.symbol) ?? 0
        if (held < draft.quantity)
          fail('Insufficient unreserved shares at this step. Short selling is off.')
        shares.set(draft.symbol, held - draft.quantity)
        proceeds += amount
      }
    }
    cash += proceeds
    if (!Number.isSafeInteger(cash + units(book.reserved)))
      throw new Error('Order set amount is too large.')
    for (const [symbol, quantity] of incoming) shares.set(symbol, (shares.get(symbol) ?? 0) + quantity)
    start = end
  }
  return dollars(cash)
}

// A predecessor's fill opens the gate. A quote from before that fill can
// never release a child. Cancellation propagates only down unmet dependencies.
function advanceSet(book: PaperBook, parent: PaperOrder) {
  if (!parent.batch || isPending(parent)) return
  for (const [index, row] of book.orders.entries()) {
    if (row.status !== 'queued' || row.batch?.after !== parent.id) continue
    const next: PaperOrder = { ...row, updatedAt: parent.updatedAt }
    book.orders[index] = next
    if (parent.status === 'filled') {
      next.batch = { ...row.batch, eligibleAt: parent.updatedAt }
    } else {
      next.status = 'canceled'
      next.cancelReason = 'Predecessor canceled'
      advanceSet(book, next)
    }
  }
}

function activateMember(book: PaperBook, order: PaperOrder, price: number, quotedAt: number) {
  check(
    order.status === 'queued' &&
      order.batch &&
      isPrice(price) &&
      !clockIssue(quotedAt, order.updatedAt, book.source),
  )
  if (order.batch.after)
    check(order.batch.eligibleAt !== undefined && quotedAt >= order.batch.eligibleAt)
  order.status = 'working'
  order.lastQuoteAt = quotedAt
  const action = fixedStop(order) ? transition(order, price) : null
  const fill =
    order.type === 'market' || (order.type === 'limit' && meetsLimit(order, price)) || action === 'fill'
  const reason = overLimit(book, order, fill ? price : (order.limitPrice ?? order.stopPrice!))
  if (reason) {
    // A waiting row can lose its funding before release. Never consume an
    // unrelated reservation. Independent orders remain valid.
    check(order.batch.after)
    order.status = 'canceled'
    order.cancelReason = reason
  } else if (action) {
    observe(book, order, { op: 'observe', id: order.id, time: order.updatedAt, quotedAt, price })
  } else if (fill) {
    order.status = 'filled'
    order.fillPrice = price
    settle(book, order)
  } else reserveWorking(book, order)
  advanceSet(book, order)
}

function applySet(book: PaperBook, event: SetEvent) {
  check(event.id.length <= 76 && Number.isSafeInteger(event.wall) && event.wall > 0)
  const projection = projectSet(book, event)
  const { mode, entries, id, time } = event
  const memberId = (n: number) => id + '_s' + n
  const rows = entries.map(({ draft }, i): PaperOrder => {
    const index = i + 1
    const after = i === 0 || mode === 'blast' ? undefined : memberId(mode === 'all' ? 1 : i)
    check(!book.orders.some((o) => o.id === memberId(index) || o.id === id || o.batch?.id === id))
    return {
      ...canonical(draft),
      id: memberId(index),
      status: 'queued',
      createdAt: time,
      updatedAt: time,
      fillPrice: null,
      fee: 0,
      batch: { id, mode, index, count: entries.length, ...(after ? { after } : {}) },
    }
  })
  book.orders.unshift(...rows)
  // Earlier rows may open the next gate on this same tick, including on
  // the frozen demo feed. Always read the newly derived member from the book.
  for (const [i, { reference, quotedAt }] of entries.entries()) {
    const order = book.orders[i]
    if (order.status !== 'queued') continue
    if (
      order.batch?.after &&
      (order.batch.eligibleAt === undefined || quotedAt < order.batch.eligibleAt)
    )
      continue
    activateMember(book, order, reference, quotedAt)
  }
  return projection
}

function copyBook(book: PaperBook): PaperBook {
  return { ...book, orders: [...book.orders], positions: book.positions.map((p) => ({ ...p })) }
}

// The review captures only immutable order terms and the executable side.
// No account, authorization or raw feed payload enters the paper journal.
export function reviewOrderSet(
  book: PaperBook,
  mode: OrderSetMode,
  drafts: readonly PaperDraft[],
  quotes: ReadonlyMap<string, Quote>,
  time: number,
  available: boolean,
): OrderSetReview {
  checkSetShape(mode, drafts)
  if (!available) throw new Error('Quotes are unavailable. Paper fills are paused.')
  const entries = Object.freeze(
    drafts.map((draft, index) => {
      const quote = quotes.get(draft?.symbol)
      const issue = invalidDraft(draft) ?? quoteIssue(draft.symbol, quote, time, book.source)
      if (issue || !quote)
        throw new Error('Row ' + (index + 1) + ' · ' + (issue ?? 'Waiting for a quote.'))
      return Object.freeze({
        draft: Object.freeze(canonical(draft)),
        reference: sidePrice(draft, quote),
        quotedAt: sideTime(draft, quote),
      })
    }),
  )
  const result = copyBook(book)
  const projectedCash = applySet(result, {
    op: 'order-set',
    id: 'review_' + book.revision,
    time,
    wall: 1,
    entries,
    mode,
  })
  return Object.freeze({
    book,
    time,
    entries,
    mode,
    projectedCash,
    results: result.orders.slice(0, entries.length),
  })
}

export function confirmOrderSet(
  book: PaperBook,
  review: OrderSetReview,
  quotes: ReadonlyMap<string, Quote>,
  time: number,
  available: boolean,
  id: string,
  wall: number,
): SetEvent {
  if (book !== review.book) throw new Error('The paper account changed. Review the order set again.')
  if (clockIssue(review.time, time, book.source))
    throw new Error('This review expired. Check the latest quotes.')
  const fresh = reviewOrderSet(
    book,
    review.mode,
    review.entries.map((row) => row.draft),
    quotes,
    time,
    available,
  )
  if (
    fresh.entries.some(
      ({ reference, quotedAt }, i) =>
        reference !== review.entries[i].reference ||
        quotedAt < review.entries[i].quotedAt ||
        fresh.results[i].status !== review.results[i].status,
    )
  )
    throw new Error('The executable quotes or release timing changed. Review the order set again.')
  return { op: 'order-set', id, time, wall, mode: fresh.mode, entries: fresh.entries }
}

// The same reducer applies fresh events and verifies a saved ledger. It never modifies the prior book.
export function applyPaperEvent(previous: PaperBook, event: PaperEvent): PaperBook {
  check(
    event &&
      typeof event.id === 'string' &&
      /^[A-Za-z0-9_-]{1,80}$/.test(event.id) &&
      isClock(event.time),
  )
  check(
    event.op === 'submit' ||
      event.op === 'order-set' ||
      event.op === 'release' ||
      event.op === 'fill' ||
      event.op === 'cancel' ||
      event.op === 'observe' ||
      event.op === 'rule' ||
      event.op === 'rule-cancel' ||
      event.op === 'expire',
  )
  if (previous.source !== 'demo' && event.op !== 'cancel' && event.op !== 'expire')
    check(sessionLabel(event.time) === 'Regular hours')
  const replaced = event.op === 'submit' && event.replaceId !== undefined ? event.replaceId : undefined
  const base =
    event.op === 'submit' && replaced !== undefined
      ? replacementBasis(previous, replaced, event.draft, event.time)
      : previous
  const book = copyBook(base)
  book.revision = previous.revision + 1
  if (event.op === 'order-set') {
    applySet(book, event)
    return book
  }
  const i = book.orders.findIndex((o) => o.id === event.id)
  let order: PaperOrder
  if (event.op === 'submit') {
    check(
      i < 0 &&
        !book.orders.some((o) => o.batch?.id === event.id) &&
        Number.isSafeInteger(event.wall) &&
        event.wall > 0 &&
        !invalidDraft(event.draft),
    )
    // Exit IDs are deterministic on replay. Keep them reserved while the
    // entry waits, as well as after activation, to avoid blocking a later fill.
    const child = /^(.+)_exit_([1-3])$/.exec(event.id)
    if (child)
      check(
        !book.orders.some(
          (o) =>
            o.id === child[1] && o.status === 'working' && (o.bracket?.length ?? 0) >= Number(child[2]),
        ),
      )
    check(event.draft.tif !== 'day' || sessionLabel(event.time) === 'Regular hours')
    if (event.draft.rules)
      check(event.price === null && !ruleIssue(event.draft.rules, event.time, event.draft.tif))
    if (event.draft.bracket) {
      check(
        event.id.length <= 73 &&
          isPrice(event.reference) &&
          event.quotedAt !== undefined &&
          !clockIssue(event.quotedAt, event.time, book.source) &&
          !bracketIssue(event.draft, event.reference),
      )
      for (let n = 1; n <= event.draft.bracket.length; n++)
        check(!book.orders.some((o) => o.id === event.id + '_exit_' + n))
      if (!conditional(event.draft))
        check(
          event.price ===
            (event.draft.type === 'market' || meetsLimit(event.draft, event.reference)
              ? event.reference
              : null),
        )
    }
    order = {
      ...canonical(event.draft),
      id: event.id,
      status: 'working',
      createdAt: event.time,
      updatedAt: event.time,
      fee: 0,
      fillPrice: null,
    }
    if (replaced !== undefined) {
      const canceled = book.orders.find((o) => o.id === replaced)!
      canceled.cancelReason = 'Replaced'
      order.replaces = replaced
      if (canceled.parentId) order.parentId = canceled.parentId
    }
    if (conditional(order)) {
      check(
        event.price === null &&
          isPrice(event.reference) &&
          event.quotedAt !== undefined &&
          !clockIssue(event.quotedAt, event.time, book.source),
      )
      const stop = initialStop(order, event.reference)
      check(!stopIssue(order, event.reference, stop))
      order.stopPrice = stop
      if (isTrailing(order)) order.trailAnchor = event.reference
      if (order.type === 'trailing-limit') order.limitPrice = trailingLimit(order, stop)
      order.lastQuoteAt = event.quotedAt
    } else if (!order.bracket) check(event.quotedAt === undefined && event.reference === undefined)
    book.orders.unshift(order)
  } else {
    const previousOrder = book.orders[i]
    check(previousOrder && isPending(previousOrder) && event.time >= previousOrder.updatedAt)
    if (event.op !== 'cancel') check(expired(previousOrder, event.time) === (event.op === 'expire'))
    order = { ...previousOrder, updatedAt: event.time }
    book.orders[i] = order
    if (event.op === 'release') {
      check(order.batch?.after)
      activateMember(book, order, event.price, event.quotedAt)
      return book
    }
    if (order.status === 'queued') check(event.op === 'cancel' || event.op === 'expire')
    else reserve(book, order, -1)
  }
  if (event.op === 'cancel' || event.op === 'expire') {
    order.status = 'canceled'
    if (event.op === 'expire')
      order.cancelReason =
        order.rules?.cancelAt && event.time >= order.rules.cancelAt ? 'Rule expired' : 'DAY expired'
  } else if (event.op === 'rule' || event.op === 'rule-cancel') {
    applyRule(book, order, event)
  } else if (event.op === 'observe') {
    observe(book, order, event)
  } else if (event.price === null) {
    check(event.op === 'submit')
    reserveWorking(book, order)
  } else {
    check(!order.rules && isPrice(event.price) && !overLimit(book, order, event.price))
    check(order.type === 'market' || (order.type === 'limit' && meetsLimit(order, event.price)))
    if (order.batch) {
      check(
        event.op === 'fill' &&
          event.quotedAt !== undefined &&
          event.quotedAt >= Math.max(order.createdAt, order.lastQuoteAt ?? 0) &&
          !clockIssue(event.quotedAt, event.time, book.source),
      )
      order.lastQuoteAt = event.quotedAt
    }
    order.status = 'filled'
    order.fillPrice = event.price
    settle(book, order)
  }
  armExits(book, order)
  advanceSet(book, order)
  return book
}
