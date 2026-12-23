import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Quote, Source } from '../shared/model.ts'
import { markBook, paperSymbols, type PaperDraft } from '../src/broker/engine.ts'
import {
  defaultColumns,
  readPaperSets,
  readPositionColumns,
  positionCell,
} from '../src/broker/positionColumns.ts'
import { PaperStore } from '../src/broker/store.ts'
import { fillLevels } from '../src/ladder/levels.ts'
import { readColumns } from '../src/ladder/staging.ts'
import { reviewSymbol, type SymbolAction } from '../src/broker/symbolActions.ts'

const time = Date.parse('2026-11-27T17:59:50Z') / 1000 // ten seconds before the scheduled early close
it('reads only unique supported position field IDs and valid custom names', () => {
  const item = { name: 'My exposure', columns: ['available', 'quantity'] }
  expect(
    readPaperSets([
      { ...item, account: 'extra' },
      { ...item, name: 'Standard' },
      { ...item, name: 'MY EXPOSURE' },
      { name: 'Empty', columns: [] },
      { name: 'Invalid', columns: ['unknown'] },
      { name: 'Repeated', columns: ['quantity', 'quantity'] },
      { name: 'Hidden\u202e', columns: ['day'] },
    ]),
  ).toEqual([item])
  expect(
    readPaperSets(Array.from({ length: 26 }, (_, i) => ({ ...item, name: 'Profile ' + i }))),
  ).toHaveLength(24)
})
const entry: PaperDraft = {
  side: 'buy',
  type: 'market',
  symbol: 'SPY',
  quantity: 5,
  tif: 'day',
  bracket: [
    { quantity: 2, target: 110, stop: 95 },
    { quantity: 3, target: 115, stop: 93 },
  ],
}
const buy: PaperDraft = { symbol: 'SPY', side: 'buy', type: 'limit', quantity: 2, limitPrice: 80 }
function feed(changes: Partial<Quote> = {}) {
  const quote: Quote = {
    symbol: 'SPY',
    bid: 99.1234,
    ask: 100,
    last: 99.5,
    volume: 2000,
    bidSize: 100,
    askSize: 100,
    bidTime: time,
    askTime: time,
    lastTime: time,
    previousClose: 99,
    ...changes,
  }
  return new Map([['SPY', quote], ...['IWM', 'QQQ'].map((s) => [s, { ...quote, symbol: s }] as const)])
}
function setup(source: Source = 'demo') {
  vi.useFakeTimers({ now: time * 1000 })
  const memory = new Map<string, string>()
  const storage = {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => {
      memory.set(key, value)
    }),
  }
  const open = () => {
    const store = new PaperStore(source, () => storage)
    store.setWriter(true)
    return store
  }
  const store = open()
  const book = () => store.snapshot().book
  const review = (action: SymbolAction = 'flatten') =>
    reviewSymbol(book(), 'SPY', action, feed().get('SPY'))
  const submit = (order: PaperDraft) => expect(store.submit(order, feed(), time, true)).toBe(true)
  return { open, store, book, review, submit, storage }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('paper review and reservation isolation', () => {
  it('closes the entire bracketed position and cancels only this symbol in a single durable write', () => {
    const { open, book, storage, review, submit, store } = setup()
    submit(entry)
    submit(buy)
    const action = review()
    expect(action.position?.reserved).toBe(5)
    expect(action.orders).toHaveLength(3)
    submit({ ...buy, symbol: 'IWM' })
    storage.setItem.mockClear()
    expect(store.actOnSymbol(action, feed(), time, true)).toBe(true)
    expect(storage.setItem).toHaveBeenCalledTimes(1)
    expect(book()).toMatchObject({ cash: 99995.617, realized: -4.383, reserved: 160, positions: [] })
    expect(book().orders[0]).toMatchObject({
      symbol: 'SPY',
      side: 'sell',
      type: 'market',
      quantity: 5,
      fillPrice: 99.1234,
      status: 'filled',
    })
    expect(
      book()
        .orders.filter((o) => o.status === 'working')
        .map((o) => o.symbol),
    ).toEqual(['IWM'])
    expect(book().orders.filter((o) => o.status === 'canceled')).toHaveLength(3)
    expect(open().snapshot().book).toEqual(book())
    expect(store.actOnSymbol(action, feed(), time, true)).toBe(false)
    expect(storage.setItem).toHaveBeenCalledTimes(1)
  })

  it.each(['buy', 'sell', 'all'] as const)(
    'can cancel %s orders while quotes are unavailable without closing the position',
    (action) => {
      const { store, submit, review, book } = setup()
      submit(entry)
      submit(buy)
      expect(store.actOnSymbol(review(action), new Map(), time, false)).toBe(true)
      expect(book().reserved).toBe(action === 'sell' ? 160 : 0)
      expect(book().positions[0]).toMatchObject({ quantity: 5, reserved: action === 'buy' ? 5 : 0 })
      expect(book().orders.filter((o) => o.status === 'filled')).toHaveLength(1)
      expect(store.actOnSymbol(review(action), new Map(), time, false)).toBe(false)
    },
  )

  it('leaves every exit intact when a save fails, a lease is lost or another tab writes', () => {
    const { store, review, book, submit, storage, open } = setup()
    submit(entry)
    const before = book()
    const action = review()
    storage.setItem.mockImplementationOnce(() => {
      throw new Error('quota')
    })
    expect(store.actOnSymbol(action, feed(), time, true)).toBe(false)
    expect(book()).toBe(before)
    expect(open().snapshot().book).toEqual(before)
    store.setWriter(false)
    expect(store.actOnSymbol(action, feed(), time, true)).toBe(false)
    store.setWriter(true)
    const other = open()
    expect(other.submit(buy, feed(), time, true)).toBe(true)
    expect(store.actOnSymbol(action, feed(), time, true)).toBe(false)
    expect(book()).toEqual(other.snapshot().book)
    expect(book().positions[0].reserved).toBe(5)
  })

  it('rejects a new order or a change in the position after review, even at the same share quantity', () => {
    const { store, review, book, submit } = setup()
    submit({ ...entry, bracket: undefined })
    const first = review()
    submit({ ...entry, bracket: undefined, side: 'sell' })
    vi.advanceTimersByTime(901)
    submit({ ...entry, bracket: undefined })
    expect(store.actOnSymbol(first, feed(), time, true)).toBe(false)
    const after = review()
    submit(buy)
    const original = book()
    expect(store.actOnSymbol(after, feed(), time, true)).toBe(false)
    expect(book()).toBe(original)
    const cancel = review('buy')
    submit({ ...buy, quantity: 3 })
    expect(store.actOnSymbol(cancel, feed(), time, true)).toBe(false)
    expect(book().reserved).toBe(400)
  })

  it('rejects a stale, mismatched, changed, crossed or ineligible quote before releasing shares', () => {
    const { store, review, book, submit } = setup()
    submit(entry)
    const action = review()
    const previous = book()
    for (const patch of [
      { symbol: 'IWM' },
      { bid: 99.1233 },
      { ask: 96 },
      { askSize: 0 },
      { bidTime: time - 1 },
      { closeDate: '2026-11-27' },
    ]) {
      expect(store.actOnSymbol(action, feed(patch), time, true)).toBe(false)
      expect(book()).toBe(previous)
    }
    expect(store.actOnSymbol(action, feed(), time, false)).toBe(false)
    expect(book()).toBe(previous)
  })

  it('rechecks the early close against the wall clock and expires DAY exits even with no feed', () => {
    const { store, review, book, submit } = setup('aries')
    submit(entry)
    const action = review()
    vi.advanceTimersByTime(10000)
    expect(store.actOnSymbol(action, feed(), time, true)).toBe(false)
    expect(book().positions[0].reserved).toBe(5)
    store.match(new Map(), time, false)
    expect(book().positions[0]).toMatchObject({ quantity: 5, reserved: 0 })
    expect(
      book()
        .orders.slice(0, 2)
        .map((o) => o.cancelReason),
    ).toEqual(['DAY expired', 'DAY expired'])
    expect(store.actOnSymbol(review(), feed(), time, true)).toBe(false)
  })

  it('keeps gate and cancellation symbols subscribed only as long as each is needed', () => {
    const { store, book, submit } = setup()
    const row = { symbol: 'IWM', method: 'bid', comparison: 'gte', threshold: 98 } as const
    submit({
      ...buy,
      rules: {
        join: 'all',
        conditions: [row],
        cancelWhen: { join: 'any', conditions: [{ ...row, symbol: 'QQQ', threshold: 109 }] },
      },
    })
    expect(paperSymbols(book())).toEqual(['SPY', 'IWM', 'QQQ'])
    store.match(feed(), time, true)
    expect(book().orders[0].triggeredAt).toBe(time)
    expect(paperSymbols(book())).toEqual(['SPY', 'QQQ'])
    const signal = feed({ bid: 110, ask: 111 })
    signal.delete('SPY')
    store.match(signal, time, true)
    expect(book().orders[0].cancelReason).toEqual('Quote condition met')
    expect(paperSymbols(book())).toEqual([])
  })

  it('cancels both pending triggers and active conditional reservations on flatten', () => {
    const { store, book, review, submit } = setup()
    submit({ ...entry, bracket: undefined })
    const row = { symbol: 'IWM', method: 'bid', comparison: 'gte', threshold: 108 } as const
    submit({ ...buy, rules: { join: 'any', conditions: [row] } })
    submit({
      ...buy,
      side: 'sell',
      limitPrice: 110,
      rules: { join: 'any', conditions: [], cancelWhen: { join: 'any', conditions: [row] } },
    })
    store.match(feed(), time, true)
    expect(book().orders[0].triggeredAt).toBe(time)
    expect(book().orders[1].triggeredAt).toBeUndefined()
    expect(book().reserved).toBe(160)
    expect(book().positions[0].reserved).toBe(2)
    expect(store.actOnSymbol(review(), feed(), time, true)).toBe(true)
    expect(book()).toMatchObject({ reserved: 0, positions: [] })
    expect(paperSymbols(book())).toEqual([])
    expect(book().orders.filter((o) => o.status === 'canceled')).toHaveLength(2)
  })
})

describe('customized paper position columns', () => {
  it('calculates the percentage from remaining cost after mixed buys, partial sales and a share reservation', () => {
    const { store, book, submit } = setup()
    const first = { ...entry, quantity: 2, bracket: undefined }
    submit(first)
    expect(store.submit({ ...first, quantity: 1 }, feed({ ask: 100.0001 }), time, true)).toBe(true)
    submit({ ...first, side: 'sell', quantity: 1 })
    submit({ ...buy, side: 'sell', quantity: 1, limitPrice: 120 })
    const row = markBook(book(), feed({ last: 110 })).positions[0]
    expect(row).toMatchObject({
      quantity: 2,
      available: 1,
      costBasis: 200.0001,
      marketValue: 220,
      unrealized: 19.9999,
    })
    expect(row.openPercent).toBeCloseTo((100 * 19.9999) / 200.0001, 9)
    expect(positionCell('openPercent', row.openPercent)).toEqual({
      text: '+10.00%',
      className: 'positive',
    })
    const missing = markBook(book(), feed({ symbol: 'QQQ' })).positions[0]
    expect(missing.openPercent).toBeNull()
    expect(positionCell('openPercent', missing.openPercent).text).toBe('—')
  })
  it('rejects damaged column lists and preserves supported field order', () => {
    for (const value of [
      null,
      [],
      ['day', 'day'],
      ['cash'],
      ['__proto__'],
      ['constructor'],
      [1],
      ['quantity', false],
    ]) {
      expect(readPositionColumns(value)).toEqual(defaultColumns)
    }
    expect(readPositionColumns(['openPercent', 'quantity'])).toEqual(['openPercent', 'quantity'])
  })
})

describe('ladder execution prices', () => {
  it('counts each filled order once at the exact fill price in this symbol and New York day', () => {
    const { store, book, submit, review } = setup()
    submit(entry)
    expect(store.actOnSymbol(review(), feed(), time, true)).toBe(true)
    const [sale] = book().orders
    const orders = [
      ...book().orders,
      { ...sale, id: 'another', quantity: 21 },
      { ...sale, id: 'wrong', symbol: 'QQQ' },
      { ...sale, id: 'previous', updatedAt: time - 86400 },
      { ...sale, id: 'future', updatedAt: time + 1 },
      { ...sale, id: 'bad tick', fillPrice: 99.12345 },
    ]
    const levels = fillLevels(orders, 'SPY', time)
    expect([...levels.keys()]).toEqual([991234, 1000000])
    expect(levels.get(991234)?.map((o) => o.quantity)).toEqual([5, 21])
    expect(levels.get(1000000)).toHaveLength(1)
    expect(fillLevels(orders, 'SPY', time + 86400).size).toBe(0)
    expect(fillLevels(orders, 'SPY', NaN).size).toBe(0)
    expect(readColumns({ fills: false }).fills).toBe(false)
    expect(readColumns({ fills: 'false' }).fills).toBeUndefined()
  })
})
