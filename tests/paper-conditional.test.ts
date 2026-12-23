import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Quote, Source } from '../shared/model.ts'
import {
  applyPaperEvent,
  emptyBook,
  orderKey,
  pendingFill,
  preview,
  submission,
  type PaperBook,
  type PaperDraft,
  type PaperEvent,
} from '../src/broker/engine.ts'
import { PaperStore } from '../src/broker/store.ts'

const t = Date.parse('2026-12-17T20:42:00Z') / 1000
const closed = Date.parse('2026-12-17T21:00:00Z') / 1000
const base: PaperDraft = { symbol: 'SPY', side: 'buy', quantity: 10, type: 'market' }
const stop: PaperDraft = { ...base, type: 'stop', stopPrice: 105 }
const buyLimit: PaperDraft = { ...stop, type: 'stop-limit', limitPrice: 107 }
const exit: PaperDraft = { ...base, type: 'oco', side: 'sell', stopPrice: 95, limitPrice: 110 }
const trail: PaperDraft = { ...base, type: 'trailing', trailAmount: 2.25 }
const q = (bid = 99, ask = 100, at = t, other: Partial<Quote> = {}): Quote => ({
  symbol: base.symbol,
  last: 99,
  lastTime: at,
  volume: 543210987,
  previousClose: 98,
  bid,
  ask,
  bidSize: 80,
  askSize: 120,
  bidTime: at,
  askTime: at,
  ...other,
})
const quotes = (quote = q()) => new Map([[quote.symbol, quote]])
const demo = () => emptyBook('demo')
const submit = (book: PaperBook, draft = base, quote = q(), at = t) =>
  submission(book, draft, quote, at, 'id' + book.revision, at * 1000)
const place = (book: PaperBook, draft = base, quote = q(), at = t) =>
  applyPaperEvent(book, submit(book, draft, quote, at))
const pending = (book: PaperBook, quote: Quote, at = t) =>
  pendingFill(book.orders[0], quote, at, book.source)
function observe(book: PaperBook, quote: Quote, at = t) {
  const event = pending(book, quote, at)
  expect(event).toBeTruthy()
  return applyPaperEvent(book, event!)
}
function cancel(book: PaperBook, at = t) {
  return applyPaperEvent(book, { op: 'cancel', id: book.orders[0].id, time: at })
}
function memory(source: Source = 'demo') {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
  }
  const open = () => {
    const store = new PaperStore(source, () => storage)
    store.setWriter(true)
    return store
  }
  const store = open()
  const saved = () => data.get(store.key)!
  return { open, store, data, storage, saved }
}
afterEach(() => vi.useRealTimers())

describe('Conditional paper stock orders', () => {
  it('activates at the ask on buys and bid on sells, ignoring trades and the opposite side', () => {
    const working = place(demo(), stop)
    expect(working).toMatchObject({ cash: 100000, reserved: 1050, positions: [] })
    expect(pending(working, q(100, 104, t, { last: 130 }))).toBeNull()
    const filled = observe(working, q(101, 105))
    expect(filled.cash).toBe(98950)
    expect(filled.reserved).toBe(0)
    expect(filled.orders[0]).toMatchObject({ triggeredAt: t, status: 'filled', fillPrice: 105 })
    const selling = place(filled, { ...stop, side: 'sell', stopPrice: 98 })
    expect(selling.positions[0].reserved).toBe(10)
    expect(pending(selling, q(99, 100, t, { last: 90 }))).toBeNull()
    const sold = observe(selling, q(90, 100))
    expect(sold).toMatchObject({ cash: 99850, realized: -150, positions: [], reserved: 0 })
    expect(sold.orders[0].fillPrice).toBe(90)
    expect(selling.positions[0].quantity).toBe(10)
  })

  it('pays for affordable buy gaps and cancels unfunded market stops without using another reserve', () => {
    const affordable = observe(place(demo(), stop), q(110, 112))
    expect(affordable).toMatchObject({ cash: 98880, reserved: 0 })
    const cashHold = place(demo(), { ...base, type: 'limit', quantity: 1000, limitPrice: 98.95 })
    const open = place(cashHold, stop)
    expect(open.reserved).toBe(100000)
    const blocked = observe(open, q(105, 105.0001))
    expect(blocked).toMatchObject({ cash: 100000, reserved: 98950, positions: [] })
    expect(blocked.orders[0]).toMatchObject({
      status: 'canceled',
      triggeredAt: t,
      fillPrice: null,
      cancelReason: expect.stringMatching(/cash/),
    })
    expect(blocked.orders[1].status).toBe('working')
    expect(pending(blocked, q(104, 105))).toBeNull()
  })

  it('reserves the limit, persists the trigger through a gap, then fills even after the stop recedes', () => {
    const working = place(demo(), buyLimit)
    expect(working.reserved).toBe(1070)
    expect(pending(working, q(99, 101))).toBeNull()
    const trigger = observe(working, q(109, 110, t + 1), t + 1)
    expect(trigger.orders[0]).toMatchObject({
      triggeredAt: t + 1,
      updatedAt: t + 1,
      fillPrice: null,
      status: 'working',
    })
    expect(trigger.reserved).toBe(1070)
    expect(pending(trigger, q(108, 109, t + 2), t + 2)).toBeNull()
    expect(cancel(trigger, t + 2).reserved).toBe(0)
    const filled = observe(trigger, q(100, 101, t + 3), t + 3)
    expect(filled.orders[0]).toMatchObject({
      triggeredAt: t + 1,
      updatedAt: t + 3,
      fillPrice: 101,
      status: 'filled',
    })
    expect(filled).toMatchObject({ cash: 98990, reserved: 0 })
    expect(observe(working, q(105, 106)).orders[0].fillPrice).toBe(106)
  })

  it('keeps shares after a gapped sell stop-limit until an eligible bid arrives', () => {
    const open = place(place(demo()), { ...exit, type: 'stop-limit', limitPrice: 94 })
    const gap = observe(open, q(90, 95))
    expect(gap.positions[0].reserved).toBe(10)
    expect(gap.orders[0].triggeredAt).toBe(t)
    expect(pending(gap, q(93.9999, 100))).toBeNull()
    expect(cancel(gap).positions[0].reserved).toBe(0)
    const filled = observe(gap, q(94, 101))
    expect(filled).toMatchObject({ cash: 99940, realized: -60, positions: [] })
  })

  it('ratchets a buy trail down only and releases excess reserved cash in fixed units', () => {
    const open = place(demo(), trail)
    expect(open.orders[0]).toMatchObject({ trailAnchor: 100, stopPrice: 102.25 })
    expect(open.reserved).toBe(1022.5)
    const low = observe(open, q(96, 97.1234))
    expect(low.orders[0]).toMatchObject({ trailAnchor: 97.1234, stopPrice: 99.3734 })
    expect(low.reserved).toBe(993.734)
    expect(pending(low, q(95, 99.3733))).toBeNull()
    expect(pending(low, q(96, 97.1234))).toBeNull()
    expect(cancel(low).reserved).toBe(0)
    const filled = observe(low, q(98, 99.3734))
    expect(filled).toMatchObject({ cash: 99006.266, reserved: 0 })
  })

  it('holds the highest bid and rounds percentage distances outward to a ten-thousandth', () => {
    const draft: PaperDraft = { ...trail, side: 'sell', trailUnit: 'percent', trailAmount: 2 }
    const open = place(place(demo()), draft)
    expect(open.orders[0].stopPrice).toBe(97.02)
    const high = observe(open, q(110.0001, 111))
    expect(high.orders[0]).toMatchObject({ trailAnchor: 110.0001, stopPrice: 107.8 })
    expect(high.positions[0].reserved).toBe(10)
    expect(pending(high, q(108, 120))).toBeNull()
    expect(observe(high, q(107.8, 108))).toMatchObject({ cash: 100078, realized: 78, positions: [] })
    const min = place(demo(), { ...trail, trailUnit: 'percent', trailAmount: 0.0001 }, q(0.0001, 0.0002))
    expect(min.orders[0].stopPrice).toBe(0.0003)
  })

  it.each([
    [110, 'target', 100100],
    [117, 'target', 100170],
    [95, 'stop', 99950],
    [80, 'stop', 99800],
  ] as const)('settles OCO at the observed bid %s through its %s leg exactly once', (bid, leg, cash) => {
    const open = place(place(demo()), exit)
    expect(open.positions[0].reserved).toBe(10)
    expect(pending(open, q(100, 120, t, { last: 120 }))).toBeNull()
    expect(() => place(open, { ...base, side: 'sell', quantity: 1 })).toThrow(/shares/)
    const event = pending(open, q(bid, bid + 1))!
    const filled = applyPaperEvent(open, event)
    expect(filled).toMatchObject({ cash, realized: cash - 100000, positions: [] })
    expect(filled.orders[0]).toMatchObject({ status: 'filled', filledLeg: leg, fillPrice: bid })
    expect(filled.orders[0].triggeredAt).toBe(leg === 'stop' ? t : undefined)
    expect(() => applyPaperEvent(filled, event)).toThrow()
    expect(() => cancel(filled)).toThrow()
    expect(pending(filled, q(120, 121))).toBeNull()
  })

  it('splits a held lot between linked exits and an ordinary sell without double-counting shares', () => {
    const first = place(place(demo()), { ...exit, quantity: 6 })
    expect(first.positions[0].reserved).toBe(6)
    const sibling = place(first, { ...base, type: 'limit', side: 'sell', quantity: 4, limitPrice: 115 })
    expect(sibling.positions[0].reserved).toBe(10)
    const sold = applyPaperEvent(sibling, pendingFill(sibling.orders[1], q(112, 113), t, 'demo')!)
    expect(sold.positions[0]).toMatchObject({ quantity: 4, reserved: 4, averageCost: 100, realized: 72 })
    expect(cancel(sold).positions[0].reserved).toBe(0)
    expect(cancel(first).positions[0].reserved).toBe(0)
  })
})

describe('Paper guards and event verification', () => {
  it.each<Partial<PaperDraft>>([
    { stopPrice: 0 },
    { stopPrice: -10 },
    { stopPrice: 100 },
    { stopPrice: 99.9999 },
    { stopPrice: 105.00001 },
    { stopPrice: NaN },
    { stopPrice: Infinity },
    { type: 'stop-limit', limitPrice: 104 },
    { type: 'stop-limit', limitPrice: 0 },
    { type: 'stop-limit', side: 'sell', stopPrice: 95, limitPrice: 96 },
    { type: 'oco', stopPrice: 95, limitPrice: 110 },
    { type: 'oco', side: 'sell', stopPrice: 95, limitPrice: 99 },
    { type: 'oco', side: 'sell', stopPrice: 99, limitPrice: 120 },
    { type: 'trailing', trailAmount: 2 },
    { ...trail, stopPrice: null, trailAmount: 0 },
    { ...trail, stopPrice: null, trailUnit: 'percent', trailAmount: 100 },
    { ...trail, side: 'sell', stopPrice: null, trailAmount: 99 },
    { type: 'market' },
    { type: 'limit', limitPrice: 80 },
    { type: 'stop', limitPrice: 100 },
    { quantity: 1000 },
  ])('blocks invalid or unsupported conditional fields %j', (changes) => {
    const held = place(demo())
    expect(() => place(held, { ...stop, ...changes })).toThrow()
  })

  it.each<Partial<Quote>>([
    { bidTime: t - 16 },
    { askTime: t + 1 },
    { askTime: null },
    { bidSize: 0 },
    { askSize: -1 },
    { bid: 111 },
    { bid: null },
    { ask: NaN },
    { ask: 0 },
    { symbol: 'QQQ' },
    { closeDate: '2026-12-17' },
  ])('rejects stale, mismatched or invalid submissions and triggers %j', (other) => {
    const fresh = emptyBook('aries')
    const open = place(fresh, stop)
    const candidate = q(101, 110, t, other)
    expect(pending(open, candidate)).toBeNull()
    expect(preview(fresh, { ...stop, stopPrice: 120 }, candidate, t, 'aries').ok).toBe(false)
  })

  it('ignores delayed quotes before creation or the most recent journaled transition', () => {
    const open = place(emptyBook('aries'), trail)
    const low = observe(open, q(89, 90, t + 4), t + 6)
    expect(pending(low, q(95, 96, t + 3), t + 7)).toBeNull()
    expect(pending(low, q(95, 96, t + 5), t + 5)).toBeNull()
    expect(pending(open, q(105, 106, t - 1), t + 3)).toBeNull()
    expect(pending(low, q(99, 100, closed), closed)).toBeNull()
    expect(pending(low, q(95, 96, t + 5), t + 7)).toMatchObject({ quotedAt: t + 5, time: t + 7 })
  })

  it('rejects fabricated fills, premature stops, stale observations and backward timestamps on replay', () => {
    const book = emptyBook('aries')
    const event = submit(book, stop)
    if (event.op !== 'submit') throw Error('Expected submit')
    const open = applyPaperEvent(book, event)
    const observation: PaperEvent = {
      op: 'observe',
      id: event.id,
      time: t + 1,
      quotedAt: t + 1,
      price: 110,
    }
    for (const bad of [
      { ...event, reference: undefined },
      { ...event, reference: 105 },
      { ...event, quotedAt: t - 16 },
      { ...event, price: 110 },
      { ...event, quotedAt: t + 1 },
    ])
      expect(() => applyPaperEvent(book, bad)).toThrow()
    for (const bad of [
      { ...observation, price: 100 },
      { ...observation, time: t - 1 },
      { ...observation, quotedAt: t + 3 },
      { ...observation, quotedAt: t - 1 },
      { ...observation, price: 0 },
      { ...observation, time: closed, quotedAt: closed },
      { ...observation, op: 'fill' as const },
    ])
      expect(() => applyPaperEvent(open, bad)).toThrow()
    const triggered = observe(place(book, buyLimit), q(108, 109, t + 5), t + 5)
    expect(() => cancel(triggered, t + 4)).toThrow()
    expect(open.reserved).toBe(1050)
    expect(open.orders[0].status).toBe('working')
  })

  it('includes trigger, target and trail terms in duplicate identity and treats default dollars consistently', () => {
    const keys = [
      stop,
      { ...stop, stopPrice: 106 },
      buyLimit,
      { ...buyLimit, limitPrice: 108 },
      exit,
      { ...exit, limitPrice: 111 },
      trail,
      { ...trail, trailAmount: 4 },
      { ...trail, trailUnit: 'percent' as const },
    ].map(orderKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(orderKey(trail)).toBe(orderKey({ ...trail, trailUnit: 'dollars' }))
  })
})

describe('Conditional paper journal', () => {
  it('keeps advanced terms and anchor updates across reload and records only meaningful changes', () => {
    vi.useFakeTimers({ now: t * 1000 })
    const { store, open, saved } = memory()
    expect(store.submit(trail, quotes(), t, true)).toBe(true)
    expect(store.submit(stop, quotes(), t, true)).toBe(true)
    expect(store.submit(trail, quotes(), t, true)).toBe(false)
    expect(store.snapshot().error).toMatch(/Duplicate/)
    store.match(quotes(q(96, 97)), t, true)
    const first = saved()
    expect(first).not.toContain('543210987')
    expect(first).not.toContain('bidSize')
    store.match(quotes(q(96, 97)), t, true)
    store.match(quotes(q(97, 98)), t, true)
    expect(saved()).toEqual(first)
    const restored = open()
    expect(restored.snapshot().book).toEqual(store.snapshot().book)
    expect(restored.snapshot().book.orders[1]).toMatchObject({ trailAnchor: 97, stopPrice: 99.25 })
    expect(restored.submit(trail, quotes(), t, true)).toBe(false)
    restored.match(quotes(q(99, 100)), t, true)
    expect(restored.snapshot().book).toMatchObject({ cash: 99000, reserved: 1050, revision: 4 })
    expect(restored.cancel(restored.snapshot().book.orders[0].id, t)).toBe(true)
    expect(open().snapshot().book.reserved).toBe(0)
  })

  it('processes simultaneous gapped stops oldest first without exhausting other reservations', () => {
    const { store, open } = memory()
    expect(store.submit({ ...stop, quantity: 500 }, quotes(), t, true)).toBe(true)
    expect(store.submit({ ...stop, quantity: 450 }, quotes(), t, true)).toBe(true)
    expect(store.snapshot().book.reserved).toBe(99750)
    store.match(quotes(q(105, 105.5)), t, true)
    const { book } = store.snapshot()
    expect(book.orders.map((o) => o.status)).toEqual(['canceled', 'filled'])
    expect(book).toMatchObject({ cash: 47250, reserved: 0 })
    expect(book.positions[0].quantity).toBe(500)
    expect(open().snapshot().book).toEqual(book)
  })

  it('discards late responses even after a non-triggering quote and respects availability and writer loss', () => {
    vi.useFakeTimers({ now: t * 1000 })
    const { store } = memory('aries')
    expect(store.submit(stop, quotes(), t, true)).toBe(true)
    vi.advanceTimersByTime(10000)
    store.match(quotes(q(102, 103, t + 8)), t, true)
    store.match(quotes(q(109, 110, t + 7)), t, true)
    store.match(quotes(q(109, 110, t + 9)), t, false)
    store.setWriter(false)
    store.match(quotes(q(109, 110, t + 9)), t, true)
    expect(store.snapshot().book.revision).toBe(1)
    store.setWriter(true)
    store.match(quotes(q(109, 110, t + 10)), t, true)
    expect(store.snapshot().book.orders[0].fillPrice).toBe(110)
  })

  it('does not publish a failed OCO exit write, retries safely and verifies the exact reconstructed balance', () => {
    const { store, open, storage, saved } = memory()
    store.submit(base, quotes(), t, true)
    store.submit(exit, quotes(), t, true)
    const prior = saved()
    vi.spyOn(storage, 'setItem').mockImplementationOnce(() => {
      throw new Error('quota')
    })
    store.match(quotes(q(90, 91)), t, true)
    expect(store.snapshot().error).toMatch(/save/)
    expect(saved()).toEqual(prior)
    expect(store.snapshot().book.positions[0].reserved).toBe(10)
    store.match(quotes(q(90, 91)), t, true)
    const final = store.snapshot().book
    expect(final).toMatchObject({ realized: -100, cash: 99900, positions: [], revision: 3 })
    expect(open().snapshot().book).toEqual(final)
    expect(store.cancel(final.orders[0].id, t)).toBe(false)
  })

  it('locks a corrupt stop journal without overwriting it and keeps cancellation timestamps monotonic', () => {
    const { store, open, saved, data } = memory()
    store.submit(buyLimit, quotes(), t, true)
    store.match(quotes(q(111, 112, t + 2)), t + 2, true)
    expect(store.cancel(store.snapshot().book.orders[0].id, t)).toBe(true)
    expect(open().snapshot().book.orders[0]).toMatchObject({ status: 'canceled', updatedAt: t + 2 })
    const corrupt = JSON.parse(saved())
    corrupt.events[1].price = 99
    const raw = JSON.stringify(corrupt)
    data.set(store.key, raw)
    const locked = open()
    expect(locked.snapshot().writable).toBe(false)
    expect(locked.submit(stop, quotes(), t, true)).toBe(false)
    expect(saved()).toBe(raw)
  })
})
