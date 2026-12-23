import { deviceStorage } from '../lib/deviceStorage.ts'
import {
  cancellationImpact,
  cancellations,
  symbolActionPlan,
  type SymbolReview,
} from './symbolActions.ts'
import type { Quote, Source } from '../../shared/model.ts'
import {
  applyPaperEvent,
  confirmOrderSet,
  emptyBook,
  invalidDraft,
  isPending,
  orderKey,
  evaluateQuote,
  submission,
  type PaperBook,
  type PaperDraft,
  type PaperEvent,
  type PaperOrder,
  type OrderSetReview,
} from './engine.ts'

type StorageAccess = Pick<Storage, 'getItem' | 'setItem'>
interface Snapshot {
  book: PaperBook
  error: string | null
  writable: boolean
}

const DUPLICATE_MS = 900
const STORAGE_ERROR = 'Could not save this paper account. Check browser storage.'
const UNREADABLE =
  'Saved paper records could not be verified. Resolve the storage problem or explicitly reset this paper account.'
const CHANGED = 'Paper records changed in another tab. Review the updated account and try again.'
const LOCKED = 'Another tab is using this paper account. Close it or switch to that tab.'

function parse(raw: string | null, source: Source) {
  if (raw === null) return { events: [] as PaperEvent[], book: emptyBook(source) }
  const data = JSON.parse(raw)
  if (!data || data.v !== 1 || data.source !== source || !Array.isArray(data.events))
    throw new Error(UNREADABLE)
  const events: PaperEvent[] = data.events
  const book = events.reduce(applyPaperEvent, emptyBook(source))
  return { events, book }
}

function clock(source: Source, asOf: number) {
  return source !== 'demo' ? Math.floor(Date.now() / 1000) : asOf
}

function orderId() {
  return crypto.randomUUID()
}

// Books put newer sets first, but each set's rows are in entry order.
// Keep older sets first for contested collateral and preserve row priority
// within a set. Release never inserts or removes orders, so indices stay valid.
function releaseOrder(orders: PaperOrder[]) {
  const groups = new Map<string, number[]>()
  for (const [i, row] of orders.entries()) {
    if (row.status !== 'queued' || !row.batch) continue
    const members = groups.get(row.batch.id) ?? []
    members.push(i)
    groups.set(row.batch.id, members)
  }
  return [...groups.values()].reverse().flat()
}

// One instance per source. The browser hook owns the writer lease. A storage change is
// checked again at commit time so an obsolete tab cannot overwrite a newer journal.
export class PaperStore {
  readonly key: string
  private events: PaperEvent[] = []
  // Keep even non-triggering quote times while this writer is active. A late
  // response must not retroactively trip a stop. No price history is retained.
  private observed = new Map<string, number>()
  private raw: string | null = null
  private valid = false
  private writer = false
  private problem: string | null = null
  private view: Snapshot
  private listeners = new Set<() => void>()
  constructor(
    readonly source: Source,
    private readonly storage: () => StorageAccess = () => deviceStorage(),
  ) {
    this.key = 'current.paper.v1.' + source
    this.view = { book: emptyBook(source), error: null, writable: false }
    this.reload()
  }

  snapshot = () => this.view
  // A paper-options action can consult coverage but may never change the
  // share journal. Check both the active writer and its persisted revision.
  isCurrent = (book: PaperBook) => {
    if (!this.writer || !this.valid || this.view.book !== book) return false
    try {
      return this.storage().getItem(this.key) === this.raw
    } catch {
      return false
    }
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private announce(book: PaperBook, error: string | null) {
    const writable = this.writer && this.valid
    if (book === this.view.book && error === this.view.error && writable === this.view.writable) return
    this.view = { book, error, writable }
    for (const notify of this.listeners) notify()
  }
  private reject(message: string) {
    this.announce(this.view.book, message)
    return false
  }

  reload() {
    try {
      const raw = this.storage().getItem(this.key)
      if (this.valid && raw === this.raw) {
        this.announce(this.view.book, this.problem)
        return
      }
      this.raw = raw
      const { book, events } = parse(this.raw, this.source)
      this.events = events
      this.valid = true
      this.announce(book, this.problem)
    } catch {
      this.valid = false
      this.reject(UNREADABLE)
    }
  }

  setWriter(granted: boolean, reason: string | null = granted ? null : LOCKED) {
    this.writer = granted
    this.problem = reason
    this.reload()
  }

  private permitted() {
    if (!this.writer) return this.reject(this.problem ?? 'Waiting for paper account access.')
    if (!this.valid) return this.reject(UNREADABLE)
    return true
  }

  private commit(next: PaperEvent[], reset = false) {
    if (!this.writer || (!reset && !this.valid)) return this.permitted()
    let book: PaperBook
    try {
      book = reset ? emptyBook(this.source) : next.reduce(applyPaperEvent, this.view.book)
    } catch {
      return this.reject('The paper account changed. Check the order and available funds.')
    }
    const events = reset ? [] : [...this.events, ...next]
    try {
      const storage = this.storage()
      const raw = JSON.stringify({ v: 1, source: this.source, events })
      if (storage.getItem(this.key) !== this.raw) {
        this.reload()
        return this.reject(this.valid ? CHANGED : UNREADABLE)
      }
      storage.setItem(this.key, raw)
      this.events = events
      this.raw = raw
      this.valid = true
    } catch {
      return this.reject(STORAGE_ERROR)
    }
    this.announce(book, null)
    return true
  }

  submit(
    draft: PaperDraft,
    quotes: ReadonlyMap<string, Quote>,
    asOf: number,
    available: boolean,
    replace?: PaperOrder,
  ) {
    if (!this.permitted()) return false
    if (!available) return this.reject('Quotes are unavailable. Paper fills are paused.')
    const issue = invalidDraft(draft)
    if (issue) return this.reject(issue)
    // A ratchet, activation, fill, cancellation or reload changes the order
    // object. Do not silently replace terms the user has not reviewed.
    if (replace && !this.view.book.orders.includes(replace))
      return this.reject('This paper order changed. Open it again to review the latest terms.')
    const wall = Date.now()
    if (this.duplicate(draft, wall)) return false
    try {
      const event = submission(
        this.view.book,
        draft,
        quotes.get(draft.symbol),
        clock(this.source, asOf),
        orderId(),
        wall,
        replace?.id,
      )
      return this.commit([event])
    } catch (error) {
      return this.reject(error instanceof Error ? error.message : 'Check this paper order.')
    }
  }

  submitSet(
    review: OrderSetReview,
    quotes: ReadonlyMap<string, Quote>,
    asOf: number,
    available: boolean,
  ) {
    if (!this.permitted()) return false
    try {
      const wall = Date.now()
      const event = confirmOrderSet(
        this.view.book,
        review,
        quotes,
        clock(this.source, asOf),
        available,
        orderId(),
        wall,
      )
      if (event.entries.some((row) => this.duplicate(row.draft, wall))) return false
      return this.commit([event])
    } catch (error) {
      return this.reject(error instanceof Error ? error.message : 'Check this paper order set.')
    }
  }

  private duplicate(draft: PaperDraft, wall: number) {
    const key = orderKey(draft)
    const last = this.events.findLast(
      (event) =>
        (event.op === 'submit' && orderKey(event.draft) === key) ||
        (event.op === 'order-set' && event.entries.some((row) => orderKey(row.draft) === key)),
    )
    if (
      (last?.op === 'submit' || last?.op === 'order-set') &&
      wall >= last.wall &&
      wall - last.wall < DUPLICATE_MS
    ) {
      this.reject('Duplicate paper order blocked. Review the last order before submitting again.')
      return true
    }
    return false
  }

  // Prepare the closing sale against a private copy with reservations released.
  // All cancellations and the fill are replayed and saved in a single commit.
  actOnSymbol(
    review: SymbolReview,
    quotes: ReadonlyMap<string, Quote>,
    asOf: number,
    available: boolean,
  ) {
    if (!this.permitted()) return false
    const quote = quotes.get(review.symbol)
    const time = clock(this.source, asOf)
    try {
      const plan = symbolActionPlan(this.view.book, review, quote, time, available)
      if (plan.draft) {
        const wall = Date.now()
        if (this.duplicate(plan.draft, wall)) return false
        plan.events.push(submission(plan.basis, plan.draft, quote, time, orderId(), wall))
      }
      return this.commit(plan.events)
    } catch (error) {
      return this.reject(error instanceof Error ? error.message : 'Check the paper position.')
    }
  }

  cancel(id: string, asOf: number) {
    if (!this.permitted()) return false
    const order = this.view.book.orders.find((item) => item.id === id)
    if (!order || !isPending(order)) return this.reject('This order is no longer working.')
    return this.commit(cancellations([order], clock(this.source, asOf)))
  }

  cancelGroup(reviewed: PaperOrder[], asOf: number) {
    if (!this.permitted()) return false
    const current = this.view.book.orders
    if (
      !reviewed.length ||
      new Set(reviewed.map((o) => o.id)).size !== reviewed.length ||
      cancellationImpact(current, reviewed).length !== reviewed.length ||
      reviewed.some((o) => !isPending(o) || !current.includes(o))
    )
      return this.reject('The selected paper orders changed. Review them again.')
    return this.commit(cancellations(reviewed, clock(this.source, asOf)))
  }

  match(quotes: ReadonlyMap<string, Quote>, asOf: number, available: boolean) {
    if (!this.view.writable) return
    const pending: PaperEvent[] = []
    const observed = new Map<string, number>()
    const time = clock(this.source, asOf)
    let setChanged = false
    for (const order of this.view.book.orders) {
      if (!isPending(order)) continue
      const prior = this.observed.get(order.id) ?? 0
      // Eligibility can pause, but neither a DAY nor a rule deadline extends.
      const result = evaluateQuote(
        order,
        available ? quotes.get(order.symbol) : undefined,
        time,
        this.source,
        prior,
        order.rules
          ? { quotes: available ? quotes : undefined, previous: this.observed, observed }
          : undefined,
      )
      observed.set(order.id, result?.quotedAt ?? prior)
      if (result?.event) {
        // A queued row has no collateral yet. Match active orders first,
        // then give eligible rows their original set order for funding.
        if (result.event.op !== 'release') pending.push(result.event)
        if (order.batch) setChanged = true
      }
    }
    this.observed = observed
    if (!pending.length && !setChanged) return
    pending.reverse()
    if (setChanged && available) {
      // Set rows are in dependency order. Apply the matching tick privately,
      // then let newly eligible successors use only quotes at/after the fill.
      // Publish the whole tick once, including a same-tick sequence.
      try {
        let basis = pending.reduce(applyPaperEvent, this.view.book)
        for (const index of releaseOrder(basis.orders)) {
          const row = basis.orders[index]
          if (row.status !== 'queued' || row.batch?.eligibleAt === undefined) continue
          const next = evaluateQuote(
            row,
            quotes.get(row.symbol),
            time,
            this.source,
            observed.get(row.id),
          )
          if (!next?.event) continue
          basis = applyPaperEvent(basis, next.event)
          pending.push(next.event)
          observed.set(row.id, next.quotedAt)
        }
      } catch {
        this.reject('The order set changed. Check the paper account and quotes.')
        return
      }
    }
    if (pending.length) this.commit(pending)
  }

  reset = () => this.commit([], true)
}
