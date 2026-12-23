import { describe, expect, it } from 'vitest'
import type { Quote } from '../shared/model.ts'
import {
  START_CASH,
  applyPaperEvent,
  emptyBook,
  markBook,
  pendingFill,
  preview,
  submission,
  type PaperBook,
  type PaperDraft,
} from '../src/broker/engine.ts'

const stamp = (iso: string) => Date.parse(iso) / 1000
const asOf = stamp('2026-12-17T20:42:00Z')
const draft: PaperDraft = { symbol: 'NVDA', quantity: 10, side: 'buy', type: 'market' }
const quote = (changes: Partial<Quote> = {}): Quote => ({
  symbol: 'NVDA',
  bid: 99,
  ask: 100,
  last: 99.5,
  bidTime: asOf,
  askTime: asOf,
  lastTime: asOf,
  previousClose: 98,
  bidSize: 120,
  askSize: 130,
  volume: 100,
  ...changes,
})
const prices = (ask: number, bid: number) => quote({ ask, bid })
function place(book: PaperBook, fields: Partial<PaperDraft> = {}, q = quote()) {
  const event = submission(
    book,
    { ...draft, ...fields },
    q,
    asOf,
    'i' + book.revision,
    1 + book.revision,
  )
  return applyPaperEvent(book, event)
}
const demo = () => emptyBook('demo')

describe('Local equity paper account', () => {
  it('starts flat, buys at ask, sells at bid, and tracks average cost across partial closes', () => {
    const initial = demo()
    expect(markBook(initial, new Map())).toMatchObject({
      equity: 100000,
      marketValue: 0,
      unrealized: 0,
      positions: [],
    })
    const first = place(initial)
    expect(first).toMatchObject({ cash: 99000, realized: 0, reserved: 0, revision: 1 })
    expect(first.orders[0]).toMatchObject({
      fee: 0,
      fillPrice: 100,
      quantity: 10,
      status: 'filled',
      createdAt: asOf,
      updatedAt: asOf,
    })
    expect(initial).toEqual(demo())
    const second = place(first, { quantity: 5 }, prices(106, 105))
    expect(second.positions[0]).toMatchObject({ quantity: 15, averageCost: 102, reserved: 0 })
    const partial = place(second, { quantity: 3, side: 'sell' }, prices(111, 110))
    expect(partial).toMatchObject({ cash: 98800, realized: 24 })
    expect(partial.positions[0]).toMatchObject({ quantity: 12, averageCost: 102, realized: 24 })
    const marked = markBook(partial, new Map([['NVDA', quote({ last: 105 })]]))
    expect(marked).toMatchObject({ equity: 100060, marketValue: 1260, unrealized: 36 })
    expect(second.positions[0].quantity).toBe(15)
    const closed = place(partial, { quantity: 12, side: 'sell' }, prices(91, 90))
    expect(closed).toMatchObject({ cash: 99880, realized: -120, positions: [] })
    expect(closed.orders.map((o) => o.fillPrice)).toEqual([90, 110, 106, 100])
  })
  it('uses the available side for a favorable immediate limit execution', () => {
    const buy = place(demo(), { type: 'limit', limitPrice: 105 })
    expect(buy.orders[0]).toMatchObject({ fillPrice: 100, status: 'filled', limitPrice: 105 })
    const sold = place(buy, { type: 'limit', limitPrice: 98, side: 'sell' })
    expect(sold.cash).toEqual(99990)
    expect(sold.orders[0].fillPrice).toBe(99)
  })
  it('reserves a buy limit at its limit and releases the full reserve on a favorable fill', () => {
    const open = place(demo(), { type: 'limit', quantity: 1000, limitPrice: 99 })
    const order = open.orders[0]
    expect(open).toMatchObject({ cash: START_CASH, reserved: 99000, positions: [] })
    expect(order).toMatchObject({ status: 'working', fillPrice: null })
    const tooLarge = preview(open, { ...draft, quantity: 11 }, quote(), asOf, 'demo')
    expect(tooLarge).toMatchObject({ ok: false, availableCash: 1000, willFill: false })
    expect(place(open).cash).toBe(99000)
    expect(pendingFill(order, quote(), asOf, 'demo')).toBeNull()
    const fill = pendingFill(order, prices(98.5, 98), asOf, 'demo')!
    const filled = applyPaperEvent(open, fill)
    expect(filled).toMatchObject({ cash: 1500, reserved: 0 })
    expect(filled.positions[0]).toMatchObject({ quantity: 1000, averageCost: 98.5 })
    expect(() => applyPaperEvent(filled, fill)).toThrow()
    expect(() => applyPaperEvent(filled, { op: 'cancel', id: order.id, time: asOf })).toThrow()
  })
  it('reserves shares, blocks shorts and releases canceled sell limits', () => {
    const purchased = place(demo())
    const pending = place(purchased, { type: 'limit', side: 'sell', quantity: 8, limitPrice: 110 })
    expect(pending.positions[0].reserved).toBe(8)
    expect(
      preview(pending, { ...draft, side: 'sell', quantity: 3 }, quote(), asOf, 'demo'),
    ).toMatchObject({ ok: false, availableQuantity: 2 })
    const sold = place(pending, { side: 'sell', quantity: 2 })
    expect(sold.positions[0]).toMatchObject({ quantity: 8, reserved: 8 })
    const canceled = applyPaperEvent(sold, { op: 'cancel', id: pending.orders[0].id, time: asOf })
    expect(canceled.positions[0].reserved).toBe(0)
    expect(canceled.orders[1].status).toBe('canceled')
    expect(place(canceled, { side: 'sell', quantity: 8 }).positions).toEqual([])
    expect(() => place(demo(), { side: 'sell' })).toThrow()
  })
  it('preserves exact cost basis over repeated one-share exits, including fractional average cents', () => {
    let book = place(demo(), { quantity: 3 }, prices(1.0101, 0.9899))
    book = place(book, { quantity: 4 }, prices(1.1234, 1.11))
    for (let i = 0; i < 7; i++) book = place(book, { quantity: 1, side: 'sell' }, prices(1.3001, 1.2001))
    expect(book.cash).toBe(100000.8768)
    expect(book.realized).toBe(0.8768)
    expect(book.positions).toEqual([])
  })
  it('does not publish misleading totals when a held symbol lacks a mark', () => {
    const first = place(demo())
    const book = place(first, { symbol: 'AAPL' }, quote({ symbol: 'AAPL' }))
    const marked = markBook(
      book,
      new Map([
        ['NVDA', quote()],
        ['AAPL', quote({ symbol: 'SPY' })],
      ]),
    )
    expect(marked).toMatchObject({ marketValue: null, equity: null, unrealized: null })
    expect(marked.positions[0].unrealized).toBe(-5)
    expect(marked.positions[1].marketValue).toBeNull()
  })
  it.each<Partial<PaperDraft>>([
    { quantity: 0 },
    { quantity: -10 },
    { quantity: 1.5 },
    { quantity: Infinity },
    { quantity: NaN },
    { type: 'limit', limitPrice: 0 },
    { type: 'limit', limitPrice: 0.00001 },
    { type: 'limit', limitPrice: NaN },
    { type: 'limit' },
    { symbol: 'SPX' },
    { symbol: 'NVDA261218C00200000' },
    { symbol: 'aapl' },
    { quantity: Number.MAX_SAFE_INTEGER },
  ])('rejects invalid order input %j', (changes) => {
    const d = { ...draft, ...changes }
    expect(preview(demo(), d, quote({ symbol: d.symbol }), asOf, 'demo').ok).toBe(false)
  })
  it('rejects invalid instruments, retargeted quotes, clocks and sources', () => {
    expect(preview(demo(), draft, quote({ symbol: 'AAPL' }), asOf, 'demo').ok).toBe(false)
    expect(preview(demo(), draft, quote(), asOf, 'aries').ok).toBe(false)
    expect(preview(demo(), draft, quote(), asOf + 1, 'demo').ok).toBe(false)
    expect(preview(demo(), draft, undefined, asOf, 'demo').ok).toBe(false)
  })
})

describe('Aries-backed paper fill conditions', () => {
  const previewAt = (time: number, changes: Partial<Quote> = {}) =>
    preview(
      emptyBook('aries'),
      draft,
      quote({ askTime: time, bidTime: time, ...changes }),
      time,
      'aries',
    )
  it.each([
    ['2026-12-18T14:29:59Z', false],
    ['2026-12-18T14:30:00Z', true],
    ['2026-12-18T20:59:59Z', true],
    ['2026-12-18T21:00:00Z', false],
    ['2026-12-19T15:00:00Z', false],
    ['2026-12-24T17:59:59Z', true],
    ['2026-12-24T18:00:00Z', false],
    ['2026-12-25T15:30:00Z', false],
    ['2027-06-01T13:29:59Z', false],
    ['2027-06-01T13:30:00Z', true],
    ['2030-06-03T13:30:00Z', false],
  ])('evaluates market calendar at %s', (date, allowed) => {
    expect(previewAt(stamp(date)).ok).toBe(allowed)
  })
  it.each<Partial<Quote>>([
    { askTime: null },
    { bidTime: null },
    { bidTime: asOf - 16 },
    { askTime: asOf + 1 },
    { askTime: asOf - 9999 },
    { ask: 98 },
    { bid: 0 },
    { ask: null },
    { ask: Infinity },
    { bid: -10 },
    { askSize: 0 },
    { bidSize: -5 },
    { bid: NaN },
  ])('rejects invalid or stale top of book %j', (overrides) => {
    expect(previewAt(asOf, overrides).ok).toBe(false)
  })
  it('checks both quote timestamps against market open and ignores old last trade time', () => {
    const open = stamp('2026-12-18T14:30:00Z')
    expect(previewAt(open + 2, { bidTime: open - 1 }).ok).toBe(false)
    expect(previewAt(asOf, { lastTime: asOf - 2000, askTime: asOf - 15 }).ok).toBe(true)
  })
  it('requires a new enough quote for a working order and preserves the submitted symbol', () => {
    const book = place(emptyBook('aries'), { type: 'limit', limitPrice: 98 })
    const order = book.orders[0]
    const match = (changes: Partial<Quote>) =>
      pendingFill(order, quote({ ask: 97, bid: 96, ...changes }), asOf + 1, 'aries')
    expect(match({ askTime: asOf - 1 })).toBeNull()
    expect(match({ symbol: 'SPY' })).toBeNull()
    expect(match({ askTime: asOf + 1 })).toMatchObject({ id: order.id, price: 97 })
  })
})
