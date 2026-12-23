import { describe, expect, it } from 'vitest'
import { applyPaperEvent, emptyBook, markBook, type PaperEvent } from '../src/broker/engine.ts'
import { compareLots, lotHistory, lotHistoryLimit, lotScale } from '../src/desktop/paperLots.ts'
import type { Quote } from '../shared/model.ts'

const t = Date.parse('2026-12-17T04:59:59Z') / 1000
const day1 = '2026-12-16',
  day2 = '2026-12-17'
const u = (n: number) => Math.round(n * lotScale)
const quote = { symbol: 'NVDA', last: 150, lastTime: t + 50 } as Quote
const raw = (events: unknown[]) => JSON.stringify({ v: 1, source: 'demo', events })
const bookOf = (events: PaperEvent[]) => events.reduce(applyPaperEvent, emptyBook('demo'))
const historyOf = (events: PaperEvent[]) => lotHistory(bookOf(events), raw(events))
const fill = (id: string, qty: number, price: number, time = t, symbol = 'NVDA'): PaperEvent => ({
  op: 'submit',
  id,
  time,
  wall: time * 1000,
  draft: { type: 'market', symbol, quantity: Math.abs(qty), side: qty > 0 ? 'buy' : 'sell' },
  price,
})
const resting: PaperEvent = {
  op: 'submit',
  id: 'waiting',
  time: t,
  wall: t * 1000,
  draft: { symbol: 'NVDA', side: 'buy', type: 'limit', quantity: 7, limitPrice: 120 },
  price: null,
}
const events: PaperEvent[] = [
  resting,
  fill('newer', 5, 100),
  { op: 'fill', id: 'waiting', time: t, price: 115 },
  fill('third', 4, 90, t + 1),
  fill('sale', -8, 120, t + 2),
]
const modelOf = (inputs: PaperEvent[], start = '', end = '', mark: Quote = quote) =>
  compareLots(historyOf(inputs), 'NVDA', start, end, t + 50, mark)

describe('ordered paper execution history', () => {
  it('takes release order from the journal even when submission priority and timestamps disagree', () => {
    const book = bookOf(events)
    const before = structuredClone(book)
    const h = lotHistory(book, raw(events))
    expect(h.error).toBeNull()
    expect(h.fills.map((f) => f.price)).toEqual([100, 115, 90, 120].map(u))
    expect(h.fills.map((f) => f.day)).toEqual([day1, day1, day2, day2])
    expect(lotHistory(book, null).error).toMatch(/missing/)
    expect(lotHistory(book, undefined).error).toMatch(/read/)
    expect(book).toEqual(before)
  })

  it('matches a queued limit released after a later market order, and same-event immediate rows', () => {
    const set: PaperEvent = {
      op: 'order-set',
      mode: 'sequence',
      id: 'set',
      time: t,
      wall: t * 1000,
      entries: [
        {
          draft: { type: 'limit', symbol: 'NVDA', side: 'buy', quantity: 1, limitPrice: 95 },
          reference: 105,
          quotedAt: t,
        },
        {
          draft: { type: 'limit', symbol: 'NVDA', side: 'buy', quantity: 2, limitPrice: 110 },
          reference: 105,
          quotedAt: t,
        },
      ],
    }
    const start = [set, fill('newer', 1, 100)]
    expect(historyOf(start).fills).toHaveLength(1)
    const released = historyOf([
      ...start,
      { op: 'fill', id: 'set_s1', price: 94, time: t + 1, quotedAt: t + 1 },
      { op: 'release', id: 'set_s2', price: 104, time: t + 1, quotedAt: t + 1 },
      fill('sale', -3, 110, t + 1),
    ])
    expect(released.fills.map((f) => f.price)).toEqual([100, 94, 104, 110].map(u))
    const buys = compareLots(released, 'NVDA', '', '', t + 50).models[0].disposals
    expect(buys.map((d) => [d.buy.n, d.qty])).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
    ])
    const immediate = historyOf([
      { ...set, entries: set.entries.map((r, i) => ({ ...r, reference: i ? 101 : 94 })) },
    ])
    expect(immediate.fills.map((f) => f.price)).toEqual([94, 101].map(u))
  })

  it('excludes working, canceled and reserved orders without dropping held shares', () => {
    const inputs: PaperEvent[] = [
      resting,
      { op: 'cancel', id: 'waiting', time: t + 1 },
      fill('buy', 4, 110, t + 2),
      { ...resting, id: 'sale', time: t + 3, draft: { ...resting.draft, side: 'sell', quantity: 3 } },
    ]
    const book = bookOf(inputs)
    expect(book.positions[0].reserved).toBe(3)
    const m = modelOf(inputs).models[0]
    expect(m.held).toBe(4)
    expect(m.timeline).toHaveLength(1)
    expect(m.disposals).toEqual([])
    expect(lotHistory(emptyBook('demo'), null)).toMatchObject({ fills: [], error: null })
    expect(lotHistory(emptyBook('demo'), raw(events)).error).toBeTruthy()
    expect(lotHistory(book, raw([])).fills).toEqual([])
  })

  it('suppresses stale, malformed, incomplete, inconsistent, reverse-time and over-limit histories', () => {
    const book = bookOf(events)
    const cases: [string, typeof book][] = [
      ['', book],
      ['{', book],
      ['null', book],
      [raw([{}]), book],
      [raw(events.slice(1)), book],
      [raw(events), { ...book, cash: book.cash + 0.0001 }],
      [raw(events), { ...book, realized: book.realized - 0.0001 }],
      [raw(events), { ...book, positions: [{ ...book.positions[0], quantity: 9 }] }],
      [raw(events), { ...book, orders: [...book.orders].reverse() }],
      [raw(events), { ...book, source: 'aries' }],
      [raw([...events.slice(0, -1), fill('sale', -8, 121, t + 2)]), book],
      [raw(Array(lotHistoryLimit + 1).fill({})), book],
    ]
    for (const [record, active] of cases) {
      const result = lotHistory(active, record)
      expect(result.error).toBeTruthy()
      expect(result.fills).toHaveLength(0)
    }
    expect(historyOf([fill('n1', 1, 1, t + 1), fill('n2', 1, 2, t)]).error).toMatch(/backward/)
  })

  it('rejects alleged fees the zero-fee engine cannot account for', () => {
    const book = bookOf(events)
    expect(lotHistory(book, raw([{ ...events[0], fee: 12 }, ...events.slice(1)])).error).toMatch(/fee/)
    book.orders[0].fee = 0.01
    expect(lotHistory(book, raw(events)).error).toMatch(/fee/)
  })
})

describe('hypothetical lot allocation', () => {
  it('accounts for every share, sale and four-place dollar across many partial exits', () => {
    const inputs = Array.from({ length: 180 }, (_, i) =>
      fill(
        'n' + i,
        [7, 4, -3, 2, -5, -4][i % 6],
        (10231 + ((i * 73) % 987)) / lotScale,
        t + Math.floor(i / 3),
      ),
    )
    const book = bookOf(inputs)
    const h = lotHistory(book, raw(inputs))
    const q = { ...quote, last: 1.0554, lastTime: t + 60 }
    const balance = markBook(book, new Map([['NVDA', q]]))
    const result = compareLots(h, 'NVDA', '', '', t + 60, q)
    expect(result.models).toHaveLength(4)
    for (const m of result.models) {
      const seen = new Map<number, number>()
      for (const d of m.disposals) {
        expect(d.buy.n).toBeLessThan(d.sale.n)
        expect(d.gain).toBe(d.qty * (d.sale.price - d.buy.price))
        seen.set(d.buy.n, (seen.get(d.buy.n) ?? 0) + d.qty)
        seen.set(d.sale.n, (seen.get(d.sale.n) ?? 0) + d.qty)
      }
      for (const o of m.open) seen.set(o.buy.n, (seen.get(o.buy.n) ?? 0) + o.remaining)
      expect(h.fills.map((f) => seen.get(f.n))).toEqual(h.fills.map((f) => f.qty))
      expect(m.held).toBe(book.positions[0].quantity)
      expect(m.total).toBe(u(balance.equity! - 100000))
    }
  })

  it('separates methods, traces exact partial quantities and ties total P/L to the untouched account', () => {
    const book = bookOf(events)
    const h = lotHistory(book, raw(events))
    const before = structuredClone(h)
    const { models } = compareLots(h, 'NVDA', '', '', t + 50, quote)
    expect(models.map((m) => [m.method, m.realized, m.basis])).toEqual([
      ['FIFO', u(115), u(820)],
      ['LIFO', u(140), u(845)],
      ['High cost', u(55), u(760)],
      ['Low cost', u(200), u(905)],
    ])
    expect(models.map((m) => m.disposals.map((d) => [d.buy.n, d.qty]))).toEqual([
      [
        [1, 5],
        [2, 3],
      ],
      [
        [3, 4],
        [2, 4],
      ],
      [
        [2, 7],
        [1, 1],
      ],
      [
        [3, 4],
        [1, 4],
      ],
    ])
    const balance = markBook(book, new Map([['NVDA', quote]]))
    for (const m of models) {
      expect(m.total).toBe(u(495))
      expect(m.total).toBe(u(book.realized + balance.unrealized!))
      expect(m.held).toBe(book.positions[0].quantity)
      expect(m.cash).toBe(u(book.cash - 100000))
      expect(m.disposals.reduce((s, d) => s + d.proceeds - d.basis, 0)).toBe(m.realized)
    }
    expect(h).toEqual(before)
  })

  it('retains earlier entries, clips later executions and withholds future marks', () => {
    const inputs = [...events, fill('later', -1, 140, t + 86402)]
    const prior = modelOf(inputs, '', day1)
    expect(prior.mark).toBeNull()
    expect(prior.models[0]).toMatchObject({ held: 12, basis: u(1305), realized: 0, unrealized: null })
    const day = modelOf(inputs, day2, day2)
    expect(day.mark).toBeNull()
    expect(day.models[0].timeline.map((t) => t.fill.n)).toEqual([3, 4])
    expect(day.models[0].disposals[0].buy.day).toBe(day1)
    expect(day.models[0]).toMatchObject({ range: u(115), realized: u(115) })
    const future = modelOf(inputs, '2026-12-18')
    expect(future.models[0]).toMatchObject({ range: u(25), realized: u(140), held: 7 })
    for (const [a, b] of [
      [day2, day1],
      ['invalid', ''],
      ['', '2025-02-29'],
      ['', '2020-01-01'],
    ])
      expect(modelOf(inputs, a, b).models).toEqual([])
  })

  it('allocates repeated tied costs to the older buy, respects tiny prices, closes and reopens cleanly', () => {
    const inputs = [fill('a', 3, 0.0001), fill('b', 3, 0.0001), fill('x', -2, 0.0003)]
    for (const m of modelOf(inputs).models) {
      expect(m.disposals[0].buy.n).toBe(m.method === 'LIFO' ? 2 : 1)
      expect(m.realized).toBe(4)
      expect(m.basis).toBe(4)
    }
    const closed = [...inputs, fill('y', -4, 0.0002)]
    for (const m of modelOf(closed).models)
      expect(m).toMatchObject({ open: [], held: 0, realized: 8, total: 8, unrealized: 0, basis: 0 })
    const reopened = modelOf([...closed, fill('second', 2, 120), fill('other', 1, 130, t, 'AAPL')])
    expect(reopened.models[0]).toMatchObject({ held: 2, basis: u(240), realized: 8 })
    expect(reopened.models[0].open[0].buy.n).toBe(5)
  })

  it('withholds unsafe, zero, future, older and mismatched marks and ignores connected quotes', () => {
    const h = historyOf(events)
    for (const values of [
      { last: 0 },
      { last: null },
      { last: -1 },
      { last: NaN },
      { last: Infinity },
      { last: 0.00001 },
      { lastTime: t + 51 },
      { lastTime: t },
      { lastTime: null },
      { symbol: 'OTHER' },
    ]) {
      const result = compareLots(h, 'NVDA', '', '', t + 50, { ...quote, ...values })
      expect(result.mark).toBeNull()
      expect(result.models[0]).toMatchObject({ realized: u(115), total: null, unrealized: null })
    }
    expect(compareLots({ ...h, source: 'aries' }, 'NVDA', '', '', t + 50, quote).mark).toBeNull()
  })
})
