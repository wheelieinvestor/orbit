import { describe, expect, it } from 'vitest'
import type { Print, StreamEvent } from '../shared/stream.ts'
import { barLimit, PrintCapture, supported } from '../src/prints/bars.ts'
import { tickCounter } from '../src/prints/counter.ts'
import { brickHeight } from '../src/prints/renko.ts'

const at = Date.parse('2026-12-17T18:00:00.000Z')
function trade(price: number, i: number, size = 1): Print {
  return {
    type: 'print',
    symbol: 'NVDA',
    time: at + i,
    price,
    sequence: String(i),
    exchange: 'XNAS',
    size,
    tick: null,
  }
}
function tape(...prices: number[]) {
  return prices.map((p, i) => trade(p, i))
}
const book = (target = 5) => new PrintCapture('NVDA', { kind: 'renko', target })
describe('fixed-dollar Renko from execution prints', () => {
  it('anchors on the first price and matches the documented Schwab example without filling the last brick', () => {
    const c = book()
    expect(c.get().bars).toEqual([])
    c.receive([trade(95, 0, 2)])
    const start = c.get()
    c.receive([trade(102, 1, 3)])
    const prior = c.get()
    expect(prior).toMatchObject({
      used: 2,
      volume: 5,
      bars: [
        {
          id: 1,
          open: 95,
          high: 100,
          low: 95,
          close: 100,
          complete: true,
          first: at,
          last: at + 1,
          volume: 2,
          trades: 1,
          turnover: 190,
          cumulativeVWAP: 95,
        },
        {
          id: 2,
          open: 100,
          high: 102,
          low: 100,
          close: 102,
          complete: false,
          volume: 3,
          trades: 1,
          turnover: 306,
          cumulativeVWAP: 99.2,
        },
      ],
    })
    c.receive([trade(105, 2, 4)])
    expect(c.get().bars).toHaveLength(2)
    expect(c.get().bars[1]).toMatchObject({
      complete: true,
      open: 100,
      close: 105,
      volume: 7,
      trades: 2,
      turnover: 726,
    })
    expect(c.get().bars[1].cumulativeVWAP).toBeCloseTo(916 / 9)
    expect(start.bars).toMatchObject([{ open: 95, close: 95, complete: false }])
    expect(prior.bars[1]).toMatchObject({ close: 102, trades: 1, complete: false })
    expect(tickCounter(c.get())).toBeNull()
  })
  it('waits for a whole brick beyond the opposite edge, including ties at the boundary', () => {
    const c = book()
    const trades = tape(95, 100, 100, 97, 95, 90.00000001, 90, 85, 90, 95, 100)
    c.receive(trades.slice(0, 5))
    expect(c.get().bars).toMatchObject([
      { open: 95, close: 100, complete: true, trades: 2 },
      { open: 95, close: 95, high: 95, low: 95, complete: false, trades: 3 },
    ])
    c.receive(trades.slice(5, 6))
    expect(c.get().bars[1]).toMatchObject({ open: 95, close: 90.00000001, complete: false })
    c.receive(trades.slice(6))
    expect(c.get().bars.map((b) => [b.open, b.close, b.complete, b.trades])).toEqual([
      [95, 100, true, 2],
      [95, 90, true, 5],
      [90, 85, true, 1],
      [90, 95, true, 2],
      [95, 100, true, 1],
    ])
  })
  it('keeps trades exactly once across exact jumps, overshoots, reversals and empty levels', () => {
    const c = book()
    c.receive([trade(100, 0, 10), trade(115, 1, 20), trade(92, 2, 30)])
    const { bars, volume } = c.get()
    expect(volume).toBe(60)
    expect(bars.map((b) => [b.open, b.close, b.trades, b.volume, b.turnover, b.complete])).toEqual([
      [100, 105, 1, 10, 1000, true],
      [105, 110, 0, 0, 0, true],
      [110, 115, 1, 20, 2300, true],
      [110, 105, 0, 0, 0, true],
      [105, 100, 0, 0, 0, true],
      [100, 95, 0, 0, 0, true],
      [95, 92, 1, 30, 2760, false],
    ])
    expect(bars.map((b) => b.cumulativeVWAP)).toEqual([100, 100, 110, 110, 110, 110, 101])
    expect(bars.map((b) => [b.first - at, b.last - at])).toEqual([
      [0, 1],
      [1, 1],
      [1, 1],
      [2, 2],
      [2, 2],
      [2, 2],
      [2, 2],
    ])
    // The developing down brick vanishes on a retrace, with its trades carried forward.
    c.receive([trade(99, 3, 1), trade(105, 4, 2)])
    expect(c.get().bars.at(-1)).toMatchObject({
      open: 100,
      close: 105,
      high: 105,
      low: 100,
      trades: 3,
      volume: 33,
      complete: true,
    })
  })
  it('preserves the last decimal near the safe upper limit without double rounding', () => {
    const c = book(0.000001)
    c.receive(tape(40000000.00000019, 40000000.00000118))
    expect(brickHeight(c.get().bars[0])).toBe(0.00000099)
    expect(c.get().bars).toMatchObject([
      { open: 40000000.00000019, close: 40000000.00000118, complete: false },
    ])
    c.receive([trade(40000000.00000119, 2)])
    expect(c.get().bars).toMatchObject([
      { open: 40000000.00000019, close: 40000000.00000119, complete: true },
    ])
    expect(brickHeight(c.get().bars[0])).toBe(0.000001)
  })
  it('handles six-place grid steps with eight-place anchors and fractional share sizes', () => {
    const c = book(0.000001)
    c.receive([trade(10.10000001, 0, 0.1), trade(10.100001, 1, 0.1)])
    expect(c.get().bars).toMatchObject([{ open: 10.10000001, close: 10.100001, complete: false }])
    c.receive([trade(10.10000101, 2, 0.1), trade(10.1, 3, 0.1), trade(10.09999901, 4, 0.1)])
    expect(c.get().bars).toMatchObject([
      { open: 10.10000001, close: 10.10000101, complete: true },
      { open: 10.10000001, close: 10.09999901, complete: true },
    ])
    expect(c.get().volume).toBe(0.5)
    expect(c.get().bars[0].volume).toBeCloseTo(0.3, 14)
    const d = book(0.1)
    d.receive(tape(0.2, 0.1 + 0.2, 0.4, 0.1))
    expect(d.get().bars.map((b) => [b.open, b.close])).toEqual([
      [0.2, 0.3],
      [0.3, 0.4],
      [0.3, 0.2],
      [0.2, 0.1],
    ])
  })
  it('does not generate a brick from intrabrick noise, repeated prints or empty events', () => {
    const c = book()
    const trades = tape(100, 104, 96, 104, 96, 100)
    c.receive(trades.map((t) => ({ ...t, time: at })))
    c.receive([
      ...trades,
      { ...trade(1000, 10), symbol: 'AMD' },
      { type: 'auth' },
      {
        type: 'quote',
        channel: 'trade',
        values: { last: 300, volume: 500 },
        snapshot: false,
        at,
        time: at,
        symbol: 'NVDA',
      },
    ])
    c.receive([null, undefined, Symbol('bad'), {}, 1] as unknown as StreamEvent[])
    expect(c.get()).toMatchObject({
      duplicates: 6,
      used: 6,
      volume: 6,
      bars: [{ open: 100, high: 100, low: 100, close: 100, complete: false, trades: 6 }],
    })
    c.receive([{ ...trade(95, 7), time: at - 1 }])
    expect(c.get()).toMatchObject({
      late: 1,
      bars: [{ open: 100, close: 95, complete: true, trades: 7 }],
    })
    c.receive([{ type: 'issue', feed: 'prints', symbol: 'NVDA' }])
    expect(c.get()).toMatchObject({ denied: true, bars: [], used: 0, volume: 0 })
    c.receive(tape(125, 120))
    expect(c.get()).toMatchObject({ denied: false, bars: [{ open: 125, close: 120, complete: true }] })
    c.receive([{ ...trade(999, 0), time: at + 86_400_000 }])
    expect(c.get()).toMatchObject({ used: 1, bars: [{ id: 1, open: 999, close: 999, complete: false }] })
  })
  it('matches a simple level-by-level reference for varying replay batches and reconfiguration', () => {
    const c = book(0.25),
      d = book(0.25)
    const prints = Array.from({ length: 350 }, (_, i) =>
      trade(100 + (((i * 23 + i * i * 7) % 59) - 29) / 20, i, (1 + (i % 7)) / 10),
    )
    let upper = Math.round(prints[0].price * 100),
      lower = upper
    const expected: number[][] = []
    for (const [i, p] of prints.entries()) {
      const value = Math.round(p.price * 100)
      while (value >= upper + 25) {
        lower = upper
        upper += 25
        expected.push([lower / 100, upper / 100])
      }
      while (value <= lower - 25) {
        upper = lower
        lower -= 25
        expected.push([upper / 100, lower / 100])
      }
      if (i % 17 === 0) c.receive(prints.slice(i, i + 17))
    }
    d.receive(prints)
    expect(c.get()).toEqual(d.get())
    const bars = d.get().bars
    expect(bars.filter((b) => b.complete).map((b) => [b.open, b.close])).toEqual(expected)
    expect(bars.reduce((v, b) => v + b.volume, 0)).toBeCloseTo(d.get().volume, 10)
    expect(bars.reduce((v, b) => v + b.trades, 0)).toBe(prints.length)
    expect(bars.reduce((v, b) => v + b.turnover, 0)).toBeCloseTo(
      prints.reduce((v, p) => v + p.price * p.size, 0),
      8,
    )
    c.configure({ kind: 'ticks', target: 20 })
    expect(tickCounter(c.get())).toMatchObject({ up: 10, down: 10 })
    c.configure({ kind: 'renko', target: 0.25 })
    expect(c.get().bars).toEqual(bars)
  })
  it('bounds the displayed tail of trillion-level jumps and carries totals through eviction', () => {
    const c = book(0.000001)
    c.receive(tape(1, 1_000_001))
    const prior = c.get()
    expect(prior.bars).toHaveLength(barLimit)
    expect(prior.bars[0].id).toBe(1e12 - barLimit + 1)
    expect(prior.bars.at(-1)).toMatchObject({
      id: 1e12,
      close: 1_000_001,
      trades: 1,
      cumulativeVWAP: 500_001,
      complete: true,
    })
    c.receive([trade(1_000_001, 2)])
    expect(c.get().bars).toHaveLength(barLimit)
    expect(c.get().bars[0].id).toBe(1e12 - barLimit + 2)
    expect(c.get().bars.at(-1)).toMatchObject({ id: 1e12 + 1, complete: false })
    c.receive([trade(1, 3)])
    expect(c.get().bars.at(-1)).toMatchObject({
      id: 2e12 - 1,
      close: 1,
      complete: true,
      cumulativeVWAP: 500_001,
    })
    expect(c.get().volume).toBe(4)
    expect(prior.bars.at(-1)?.volume).toBe(1)
  })
  it('streams long batches with only the latest 2,000 contiguous IDs retained', () => {
    const c = book(0.01)
    c.receive(Array.from({ length: 10_001 }, (_, i) => trade(1 + i / 100, i)))
    const { bars, volume } = c.get()
    expect(bars).toHaveLength(barLimit)
    expect(bars.every((b, i) => b.id === 8001 + i && b.trades === 1 && b.complete)).toBe(true)
    expect(bars.at(-1)?.cumulativeVWAP).toBeCloseTo(51)
    expect(volume).toBe(10_001)
  })
  it('rejects invalid settings atomically and halts on unrepresentable prices or cumulative size', () => {
    const c = book()
    c.receive(tape(100, 105))
    const prior = c.get()
    for (const target of [NaN, Infinity, 0, -1, 0.0000001, 1_000_001, 1.0000001]) {
      expect(supported('renko', target)).toBe(false)
      expect(() => c.configure({ kind: 'renko', target })).toThrow()
    }
    expect(c.get()).toBe(prior)
    c.receive([trade(NaN, 2), trade(-1, 3), trade(Infinity, 4), trade(1, 5, 0)])
    expect(c.get()).toMatchObject({ ignored: 4, overflow: false, used: 2 })
    for (const price of [1e-10, 10.123456789, Number.MAX_SAFE_INTEGER]) {
      const bad = book()
      bad.receive(tape(100, price, 105))
      expect(bad.get()).toMatchObject({ used: 1, overflow: true, volume: 1 })
      bad.clear()
      bad.receive(tape(100, 105))
      expect(bad.get()).toMatchObject({ used: 2, overflow: false })
    }
    c.receive([trade(115, 7, Number.MAX_SAFE_INTEGER)])
    expect(c.get()).toMatchObject({ used: 2, overflow: true, volume: 2 })
  })
  it('halts before exhausting safe IDs and recovers by regrouping retained trades', () => {
    const c = book(0.000001)
    const prints = Array.from({ length: 301 }, (_, i) => trade(i % 2 ? 40_000_000 : 1, i))
    c.receive(prints)
    expect(c.get().overflow).toBe(true)
    expect(c.get().bars.every((b) => Number.isSafeInteger(b.id))).toBe(true)
    c.configure({ kind: 'renko', target: 1_000_000 })
    expect(c.get()).toMatchObject({ used: 301, volume: 301, overflow: false })
  })
})
