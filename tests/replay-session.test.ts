import { describe, expect, it, vi } from 'vitest'
import { demoBars } from '../src/fixtures/demo.ts'
import type { Bar } from '../shared/model.ts'
import {
  displayFrame,
  fileTape,
  jump,
  knownBars,
  loadBasket,
  makeTape,
  periods,
  symbolsFor,
} from '../src/replay/tape.ts'
import {
  cancel,
  checkOrder,
  place,
  seek,
  startSession,
  totals,
  type Intent,
} from '../src/replay/book.ts'
const stamp = (text: string) => Date.parse(text + 'Z') / 1000
const origin = stamp('2026-12-14T14:31')
const candle = (i: number, p: number): Bar => ({
  time: origin + i * 60,
  open: p,
  high: p + 1,
  low: p - 1,
  close: p + 0.5,
  volume: 100,
})
const daily = (day: string) => ({ ...candle(0, 20), time: Date.parse(day + 'T00:00Z') / 1000 })
const raw = () =>
  new Map([
    ['AAA', [candle(0, 10), candle(2, 12), candle(3, 7), candle(4, 9), candle(5, 15)]],
    ['BBB', [candle(1, 90), candle(2, 100), candle(4, 125)]],
  ])
const tape = () => makeTape('file', 'CSV', raw())
const buy: Intent = { symbol: 'AAA', quantity: 5, side: 'Buy', limit: null }
describe('historical replay clock', () => {
  it.each(periods)(
    'maps the demo %s bars onto one sorted clock without sharing object references',
    (period) => {
      const bars = demoBars('AAPL', period, 'regular')
      const data = makeTape('demo', period, new Map([['AAPL', bars]]))
      const initial = knownBars(data, 'AAPL', 0)[0].close
      bars[0].close = 99999
      expect(data.frames).toHaveLength(bars.length)
      expect(knownBars(data, 'AAPL', 0)[0].close).toBe(initial)
      expect(knownBars(data, 'AAPL', -1)).toEqual([])
    },
  )
  it('seeks by Eastern date and completed-bar time across DST and half days', () => {
    const series = ['2026-03-06T14:30', '2026-03-09T13:30', '2026-11-27T17:30'].map((t) => ({
      ...candle(0, 10),
      time: stamp(t),
    }))
    const data = makeTape('aries', '1h', new Map([['AAA', series]]))
    expect(data.frames.map((t) => displayFrame(t, false))).toEqual([
      '2026-03-06 · 10:30 ET',
      '2026-03-09 · 10:30 ET',
      '2026-11-27 · 13:00 ET',
    ])
    expect(jump(data, '2026-11-27', '12:45')).toBe(-1)
    expect(jump(data, '2026-11-27', '13:00')).toBe(2)
    expect(jump(data, '2026-03-09', '10:29')).toBe(-1)
    expect(jump(data, '2026-03-09', '11:00')).toBe(1)
  })
  it('keeps daily labels calendar aligned and rejects invalid dates', () => {
    const t = makeTape('aries', '1d', new Map([['AAPL', [daily('2026-03-06'), daily('2026-03-09')]]]))
    expect(displayFrame(t.frames[0], true)).toBe('2026-03-06')
    expect(jump(t, '2026-03-09', '')).toBe(1)
    expect(jump(t, '2026-03-08', '')).toBe(-1)
    expect(jump(t, '2026-02-31', '')).toBe(-1)
  })
  it('keeps prices, order status and portfolio value independent of a future change', () => {
    const a = raw(),
      b = raw()
    b.get('AAA')![2] = candle(3, 9999)
    b.get('BBB')!.push(candle(6, 50))
    const run = (series: Map<string, Bar[]>) => {
      const t = makeTape('file', 'CSV', series)
      const s = seek(place(startSession(t), buy), 2)
      return { book: s.book, head: knownBars(t, 'AAA', s.at), totals: totals(s) }
    }
    expect(run(a)).toEqual(run(b))
  })
  it('rejects duplicate times, impossible prices, invalid volume and ambiguous CSV clocks', () => {
    const invalid = [
      { time: origin },
      { time: 0 },
      { low: 0 },
      { high: 1 },
      { volume: Infinity },
      { volume: -1 },
      { high: NaN },
    ]
    for (const piece of invalid)
      expect(() =>
        makeTape('file', 'CSV', new Map([['AAA', [candle(0, 10), { ...candle(1, 10), ...piece }]]])),
      ).toThrow()
    expect(() => makeTape('aries', '1h', raw())).toThrow()
    expect(() =>
      fileTape(
        'symbol,time,open,high,low,close,volume\nAAA,2026-02-06,10,12,8,9,100\nAAA,2026-02-07T15:33:00Z,10,12,8,9,100',
      ),
    ).toThrow()
    expect(() => symbolsFor('A B C D E F G')).toThrow()
    expect(() => symbolsFor('~/x')).toThrow()
    expect(symbolsFor('A,a, b B')).toEqual(['A', 'B'])
  })
  it('excludes the unfinished last demo bar and stops loading on a malformed first symbol', async () => {
    const rows = [daily('2026-03-06'), daily('2026-03-09'), daily('2026-03-10')]
    const read = vi.fn(async () => rows)
    const result = await loadBasket('demo', 'AAA', '1d', new AbortController().signal, read, vi.fn())
    expect(result.frames).toEqual(rows.slice(0, 2).map((b) => b.time))
    expect(rows).toHaveLength(3)
    const malformed = vi.fn(async () => [rows[0], { ...rows[1], volume: -1 }])
    await expect(
      loadBasket('aries', 'AAA BBB', '1d', new AbortController().signal, malformed, vi.fn()),
    ).rejects.toThrow('volume')
    expect(malformed).toHaveBeenCalledTimes(1)
  })
  it('pauses between provider reads and aborts before another call, with no retries after throttling', async () => {
    const job = new AbortController()
    const get = vi.fn(async () => [daily('2026-03-06'), daily('2026-03-09')])
    const pause = vi.fn(async () => {
      job.abort()
    })
    await expect(loadBasket('aries', 'AA BB', '1d', job.signal, get, vi.fn(), pause)).rejects.toThrow()
    expect(get).toHaveBeenCalledTimes(1)
    expect(pause).toHaveBeenCalledTimes(1)
    const denied = vi.fn(async () => {
      throw Error('429 budget')
    })
    await expect(
      loadBasket('aries', 'AA BB', '1d', new AbortController().signal, denied, vi.fn()),
    ).rejects.toThrow('data limit')
    expect(denied).toHaveBeenCalledTimes(1)
  })
})
describe('isolated historical orders', () => {
  it('only fills on a later bar for the requested symbol and marks stale positions', () => {
    const initial = startSession(tape())
    const order = place(initial, buy)
    expect(initial.book.orders).toHaveLength(0)
    expect(totals(order).available).toBe(100000 - 10.5 * 5)
    const held = seek(order, 1)
    expect(held.book.orders[0].status).toBe('Working')
    expect(checkOrder(held, buy)).toContain('print a bar')
    const filled = seek(held, 2)
    expect(filled.book.orders[0]).toMatchObject({ fill: 12, ended: 2, status: 'Filled' })
    expect(totals(filled).equity).toBe(100002.5)
    expect(totals(seek(place(filled, { ...buy, symbol: 'BBB' }), 5)).delayed).toBe(true)
  })
  it('enforces limits and price improvement, refuses overselling reserved shares, and computes P/L', () => {
    const pending = place(startSession(tape()), { ...buy, limit: 9 })
    const s = seek(pending, 3)
    expect(s.book.orders[0]).toMatchObject({ fill: 7, ended: 3 })
    const out = place(s, { ...buy, side: 'Sell', quantity: 2, limit: 10 })
    expect(() => place(out, { ...buy, side: 'Sell', quantity: 4 })).toThrow('available')
    const closed = seek(out, 4)
    expect(closed.book.orders[1].fill).toBe(10)
    expect(totals(closed).realized).toBe(6)
    expect(totals(closed).unrealized).toBe(7.5)
    expect(totals(closed).equity).toBe(100013.5)
  })
  it('keeps a gap from consuming another order’s cash', () => {
    const a = place(startSession(tape()), { ...buy, quantity: 8000 })
    expect(() => place(a, { ...buy, quantity: 2000 })).toThrow('unreserved')
    const b = place(a, { ...buy, quantity: 1000, limit: 10 })
    const result = seek(b, 2)
    expect(result.book.orders[0].status).toBe('Rejected')
    expect(totals(result).available).toBe(90000)
    expect(totals(seek(result, 3)).cash).toBe(93000)
  })
  it('rebuilds the order stream on rewind, with no future cancels, trades, or holdings', () => {
    const first = place(startSession(tape()), { ...buy, limit: 8 })
    const canceled = cancel(seek(first, 2), 1)
    const next = place(canceled, buy)
    const forward = seek(next, 5)
    expect(forward.book.orders.map((o) => o.status)).toEqual(['Canceled', 'Filled'])
    const back = seek(forward, 1)
    expect(back.book).toEqual(first.book)
    expect(back.actions).toEqual(first.actions)
    const branch = seek(back, 3)
    expect(branch.book.orders).toHaveLength(1)
    expect(branch.book.orders[0].status).toBe('Filled')
    expect(() => cancel(branch, 1)).toThrow()
    expect(knownBars(first.tape, 'BBB', 0)).toEqual([])
    expect(totals(startSession(tape())).cash).toBe(100000)
  })
  it('rejects unknown symbols, invalid order fields, index orders, and trading after replay ends', () => {
    const s = startSession(tape())
    for (const change of [
      { side: 'Sell' as const },
      { symbol: 'ZZZ' },
      { symbol: 'SPX' },
      { quantity: 0 },
      { quantity: 1.5 },
      { quantity: Infinity },
      { limit: 1.00001 },
      { limit: -1 },
      { limit: NaN },
    ])
      expect(() => place(s, { ...buy, ...change })).toThrow()
    expect(() => place(seek(s, 5), buy)).toThrow('ended')
  })
})
