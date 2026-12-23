import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import {
  cancel,
  checkOrder,
  place,
  seek,
  startSession,
  totals,
  type Intent,
} from '../src/replay/book.ts'
import { makeTape, replaySessionHours } from '../src/replay/tape.ts'
import { cents, closingClock, dollarShares, exactMoney, proceeds } from '../src/tools/closingMath.ts'

const time = (day: string, start: string) => Date.parse(day + 'T' + start + ':00Z') / 1000
const stamp = (clock: string) => time('2026-12-14', clock)
const candle = (time: number, open = 10, close = open, volume: number | null = 100): Bar => ({
  time,
  open,
  close,
  high: Math.max(open, close),
  low: Math.min(open, close),
  volume,
})
const tape = (bars: Bar[], other?: Bar[]) => {
  const data = new Map([['ABC', bars]])
  if (other) data.set('BBB', other)
  return makeTape('file', 'CSV', data)
}
const buy: Intent = { symbol: 'ABC', side: 'Buy', limit: null, quantity: 1 }
const moc: Intent = { ...buy, onClose: true }
const regular = (price = 16) =>
  tape([
    candle(stamp('20:40')),
    candle(stamp('20:44')),
    candle(stamp('20:45')),
    candle(stamp('20:49')),
    candle(stamp('20:50')),
    candle(stamp('20:55')),
    { ...candle(stamp('21:00'), 8, price), low: 1, high: 99 },
    candle(time('2026-12-15', '14:35'), 12),
  ])
describe('replay closing sessions', () => {
  it.each([
    ['2026-03-06', '21:00'],
    ['2026-03-09', '20:00'],
    ['2026-11-02', '21:00'],
    ['2024-07-03', '17:00'],
    ['2026-11-27', '18:00'],
    ['2026-12-24', '18:00'],
  ])('releases only on the scheduled end of %s', (day, utc) => {
    const close = time(day, utc)
    const t = tape([
      candle(close - 16 * 60, 11),
      candle(close - 15 * 60),
      candle(close - 60),
      candle(close, 21, 20),
    ])
    expect(replaySessionHours(day).close).toBe(close)
    expect(closingClock(t, 0)).toMatchObject({ close, entry: close - 900, freeze: close - 600 })
    const pending = place(startSession(t), moc)
    expect(seek(pending, 2).book.orders[0].status).toBe('Working')
    expect(seek(pending, 3).book.orders[0]).toMatchObject({ status: 'Filled', fill: 20, ended: 3 })
    expect(checkOrder(seek(pending, 1), moc)).toMatch(/before (12|15):45/)
  })
  it('does not leak the close before time, freezes cancellation and rewinds deterministically', () => {
    const create = (price: number) => place(startSession(regular(price), 1), moc)
    const base = create(13)
    const pending = seek(base, 5)
    expect(pending.book).toEqual(seek(create(81), 5).book)
    expect(totals(pending)).toEqual(totals(seek(create(81), 5)))
    expect(checkOrder(seek(base, 2), moc)).toContain('before 15:45')
    expect(cancel(seek(base, 3), 1).book.orders[0].status).toBe('Canceled')
    expect(() => cancel(seek(base, 4), 1)).toThrow('frozen')
    expect(totals(seek(base, 7)).cash).toBe(99987)
    const back = seek(seek(base, 7), 5)
    expect(back.book).toEqual(pending.book)
    expect(seek(back, 6).book).toEqual(seek(base, 6).book)
    expect(seek(back, 0).book.orders).toHaveLength(0)
  })
  it.each(['2026-12-25', '2025-01-09', '2026-12-19', '2029-01-03', '2020-03-19'])(
    'refuses a closed or unsupported day %s',
    (day) => {
      const data = tape([candle(time(day, '16:00')), candle(time(day, '16:05'))])
      expect(() => place(startSession(data), moc)).toThrow()
    },
  )
  it('does not infer cutoff eligibility from a date-only or premarket bar', () => {
    const daily = tape([candle(stamp('00:00')), candle(time('2026-12-15', '00:00'))])
    expect(checkOrder(startSession(daily), moc)).toContain('intraday')
    for (const clock of ['14:29', '14:30', '21:00', '22:30']) {
      const t = tape([candle(stamp(clock)), candle(time('2026-12-15', '14:35'))])
      expect(() => place(startSession(t), moc)).toThrow()
    }
  })
  it.each([null, 0])('requires reported positive closing volume (%s)', (volume) => {
    const s = startSession(tape([candle(stamp('20:44')), candle(stamp('21:00'), 12, 11, volume)]))
    const result = seek(place(s, moc), 1)
    expect(result.book.orders[0].status).toBe('Expired')
    expect(totals(result).available).toBe(100000)
  })
  it('expires rather than borrowing another symbol, an earlier close or the next session', () => {
    const bars = [candle(stamp('20:35')), candle(stamp('20:55'))]
    const next = candle(time('2026-12-15', '14:35'), 9)
    for (const t of [
      tape(bars),
      tape([...bars, next]),
      tape([...bars, next], [candle(stamp('21:00'), 12)]),
    ]) {
      const end = seek(place(startSession(t), moc), t.frames.length - 1)
      expect(end.book.orders[0]).toMatchObject({ status: 'Expired' })
      expect(end.book.holdings.size).toBe(0)
      expect(totals(end).available).toBe(100000)
    }
  })
  it.each([
    ['Buy', 15.99, 'Expired'],
    ['Buy', 16, 'Filled'],
    ['Buy', 17, 'Filled'],
    ['Sell', 16.01, 'Expired'],
    ['Sell', 16, 'Filled'],
    ['Sell', 15, 'Filled'],
  ] as const)('LOC %s at %s uses only the close, including equality', (side, limit, status) => {
    const s = seek(place(startSession(regular()), buy), 1)
    const result = seek(place(s, { ...moc, side, limit }), 7)
    const order = result.book.orders[1]
    expect(order).toMatchObject({ status, ended: 6 })
    expect(order.fill).toBe(status === 'Filled' ? 16 : undefined)
  })
  it('a closing gap cannot take cash reserved for another pending order', () => {
    const s = place(startSession(regular(21)), { ...moc, quantity: 5000 })
    const b = place(s, { ...buy, quantity: 50000, limit: 0.5 })
    const r = seek(b, 6)
    expect(r.book.orders[0].status).toBe('Rejected')
    expect(r.book.orders[1].status).toBe('Working')
    expect(totals(r)).toMatchObject({ cash: 100000, available: 75000 })
  })
})

const market = (...prices: number[]) =>
  startSession(tape(prices.map((p, i) => candle(stamp('14:31') + i * 60, p))))
const dollars: Intent = { symbol: 'ABC', side: 'Buy', limit: null, dollars: 50 }
const sellUSD: Intent = { symbol: 'ABC', side: 'Sell', limit: null, dollars: 10 }
const sellAll: Intent = { symbol: 'ABC', side: 'Sell', limit: null, sellAll: true }

describe('replay dollar orders', () => {
  it('reserves the full buy target and calculates size only when the next open is revealed', () => {
    const s = place(market(20, 30, 60, 70), dollars)
    expect(s.book.orders[0]).toMatchObject({ quantity: 2.5, reserve: cents(50) })
    expect(totals(s).available).toBe(99950)
    expect(s.book).toEqual(place(market(20, 101, 102, 103), dollars).book)
    const held = seek(s, 1)
    expect(held.book.orders[0]).toMatchObject({ quantity: 1.6666, settled: proceeds(30, 1.6666) })
    expect(exactMoney(held.book.cashUnits)).toBe('$99,950.002')
    expect(totals(held).equity).toBe(100000)
    const sell = place(held, sellUSD)
    expect(sell.book.orders[1].reservedShares).toBe(1.6666)
    expect(() => place(sell, { ...buy, side: 'Sell' })).toThrow('available')
    const reduced = seek(sell, 2)
    expect(reduced.book.orders[1]).toMatchObject({ quantity: 0.16666, settled: proceeds(60, 0.16666) })
    expect(reduced.book.holdings.get('ABC')?.quantity).toBe(1.49994)
    const closed = seek(place(reduced, sellAll), 3)
    expect(closed.book.holdings.size).toBe(0)
    expect(exactMoney(closed.book.cashUnits)).toBe('$100,064.9974')
    expect(closed.book.cashUnits - cents(100000)).toBe(closed.book.realizedUnits)
    expect(seek(closed, 0).book).toEqual(s.book)
  })
  it('rejects a falling sale price rather than consuming another order’s shares or shorting', () => {
    const held = seek(place(market(5, 5, 2, 5), { ...dollars, dollars: 20 }), 1)
    const limited = place(held, { ...buy, side: 'Sell', quantity: 1, limit: 8 })
    const working = place(limited, { ...sellUSD, dollars: 12 })
    expect(working.book.orders[2].reservedShares).toBe(3)
    const result = seek(working, 2)
    expect(result.book.orders[2].status).toBe('Rejected')
    expect(result.book.orders[1].status).toBe('Working')
    expect(result.book.holdings.get('ABC')?.quantity).toBe(4)
    expect(place(result, sellAll).book.orders[3].quantity).toBe(3)
  })
  it('reserves a rounded legacy limit in whole shares and shows favorable opens', () => {
    const s = market(20, 30, 60)
    const order = place(s, { ...dollars, limit: 31 })
    expect(order.book.orders[0]).toMatchObject({ reserve: cents(62), quantity: 2 })
    expect(totals(order).available).toBe(99938)
    expect(seek(order, 1).book.orders[0]).toMatchObject({ quantity: 2, fill: 30, settled: cents(60) })
    expect(() => place(s, { ...dollars, limit: 200 })).toThrow('whole share')
    expect(dollarShares(50, 100, true, true)).toBe(1)
  })
  it('rejects a fill that shrinks below minimum, leaves all funds available and allows cancellation before match', () => {
    const s = place(market(50, 20000, 100), { ...dollars, dollars: 1 })
    const end = seek(s, 1)
    expect(end.book.orders[0].status).toBe('Rejected')
    expect(totals(end).available).toBe(100000)
    expect(seek(cancel(s, 1), 1).book.holdings.size).toBe(0)
    expect(place(end, { ...dollars, dollars: 2 }).book.orders[1].quantity).toBe(0.0001)
  })
  it('does not round a minimum sale up or accept a subminimum sell amount', () => {
    const s = seek(place(market(100, 100, 100), buy), 1)
    expect(place(s, { ...sellUSD, dollars: 0.01 }).book.orders[1].quantity).toBe(0.0001)
    expect(() => place(s, { ...sellUSD, dollars: 0.009 })).toThrow('whole cents')
    const high = seek(place(market(100, 101, 101), buy), 1)
    expect(() => place(high, { ...sellUSD, dollars: 0.01 })).toThrow('0.0001')
  })
  it('reconciles basis through mixed prices and many exact partial sales', () => {
    let s = market(...Array.from({ length: 58 }, (_, i) => 18.13579999 + i * 0.037))
    for (let i = 1; i <= 55; i++) {
      s = seek(place(s, i <= 2 ? { ...dollars, dollars: 500.01 } : { ...sellUSD, dollars: 3.49 }), i)
      expect(s.book.orders[i - 1].status).toBe('Filled')
      const holding = s.book.holdings.get('ABC')!
      expect(s.book.cashUnits + holding.basis - cents(100000)).toBe(s.book.realizedUnits)
    }
    s = seek(place(s, sellAll), 56)
    expect(s.book.cashUnits - cents(100000)).toBe(s.book.realizedUnits)
    expect(s.book.holdings.size).toBe(0)
  })
  it('never exceeds a market target and always leaves less than one representable share increment', () => {
    for (const buy of [false, true])
      for (const p of [0.01234567, 0.1, 1.25, 49.99, 1001.01, 38532.55, 99999.99999999])
        for (const t of [1, 10.01, 399.99, 5999]) {
          const qty = dollarShares(t, p, buy, false)
          const left = cents(t) - proceeds(p, qty)
          expect(left).toBeGreaterThanOrEqual(0n)
          expect(left).toBeLessThan(proceeds(p, buy ? 0.0001 : 0.00001))
        }
  })
  it.each([NaN, Infinity, -1, 0, 0.99, 1.001, 100000000.01])(
    'rejects invalid dollar targets %s',
    (value) => {
      expect(() => place(market(10, 11), { ...dollars, dollars: value })).toThrow('whole cents')
    },
  )
  it('does not accept ambiguous quantity units, close-by-dollar, indexes or a malformed mode', () => {
    const s = market(10, 11)
    for (const bad of [
      { ...dollars, quantity: 1 },
      { ...dollars, onClose: true },
      { ...buy, sellAll: true },
      { ...dollars, sellAll: true },
      { ...sellAll, side: 'Buy' },
      { ...sellAll, limit: 3 },
      { ...sellAll, onClose: true },
      { ...buy, onClose: 'yes' },
      { ...dollars, symbol: 'SPX' },
      { ...dollars, dollars: '10' },
    ])
      expect(() => place(s, bad as Intent)).toThrow()
  })
})
