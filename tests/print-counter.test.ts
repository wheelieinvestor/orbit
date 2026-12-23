import { describe, expect, it } from 'vitest'
import type { Print } from '../shared/stream.ts'
import { PrintCapture, barLimit, printLimit } from '../src/prints/bars.ts'
import { printTiming, readCounter, tickCounter } from '../src/prints/counter.ts'

const at = Date.parse('2026-12-17T19:45:00Z')
const print = (i: number): Print => ({
  type: 'print',
  symbol: 'NVDA',
  time: at + i,
  price: 100,
  size: 10,
  exchange: 'XNAS',
  sequence: String(i),
  tick: null,
})
const capture = (target = 3) => new PrintCapture('NVDA', { kind: 'ticks', target })

describe('tick counter on the most recent execution bar', () => {
  it('resets immediately at the boundary, without adding a bar or changing a past snapshot', () => {
    const c = capture()
    expect(tickCounter(c.get())).toBeNull()
    c.receive([print(1), print(2)])
    const earlier = c.get()
    c.receive([print(3)])
    expect(tickCounter(earlier)).toEqual({ id: 1, up: 2, down: 1, time: at + 2 })
    expect(tickCounter(c.get())).toEqual({ id: 2, up: 0, down: 3, time: at + 3 })
    expect(c.get().bars).toMatchObject([{ id: 1, complete: true }])
    c.receive([print(4)])
    expect(tickCounter(c.get())).toEqual({ id: 2, up: 1, down: 2, time: at + 4 })
  })

  it('tracks only executions that reached the bar, across batches, duplicates and late arrivals', () => {
    const c = capture()
    c.receive([
      ...[0, 1, 2, 3, 4, 5, 7, 7].map(print),
      { ...print(8), symbol: 'AMD' },
      { ...print(9), price: -1 },
    ])
    c.receive([print(7), print(6)])
    expect(tickCounter(c.get())).toEqual({ id: 3, up: 2, down: 1, time: at + 6 })
    c.receive([print(86_400_000), print(1)])
    expect(tickCounter(c.get())).toEqual({ id: 1, up: 1, down: 2, time: at + 86_400_000 })
    c.clear()
    expect(tickCounter(c.get())).toBeNull()
  })

  it('uses the active target through regrouping and excludes volume and range charts', () => {
    const c = capture()
    c.receive([0, 1, 2, 3, 4, 5].map(print))
    expect(tickCounter(c.get())).toMatchObject({ id: 3, up: 0, down: 3 })
    for (const kind of ['volume', 'range'] as const) {
      c.configure({ kind, target: 1 })
      expect(tickCounter(c.get())).toBeNull()
    }
    c.configure({ kind: 'ticks', target: 1 })
    expect(tickCounter(c.get())).toMatchObject({ id: 7, up: 0, down: 1 })
    c.configure({ kind: 'ticks', target: printLimit })
    expect(tickCounter(c.get())).toMatchObject({ id: 1, up: 6, down: 99_994 })
  })

  it('keeps the builder sequence as older bars are evicted', () => {
    const c = capture(2)
    c.receive(Array.from({ length: barLimit * 2 + 3 }, (_, i) => print(i)))
    expect(c.get().bars).toHaveLength(barLimit)
    expect(tickCounter(c.get())).toMatchObject({ id: barLimit + 2, up: 1, down: 1 })
  })

  it('hides unavailable or overflowed counts, even if the builder still contains a bar', () => {
    const c = capture()
    c.receive([print(1), { type: 'issue', feed: 'prints', symbol: 'NVDA' }])
    expect(tickCounter(c.get())).toBeNull()
    c.receive([print(2)])
    expect(tickCounter(c.get())).toMatchObject({ id: 1, up: 1 })
    c.receive([{ ...print(3), size: Number.MAX_SAFE_INTEGER }])
    expect(c.get().overflow).toBe(true)
    expect(c.get().bars).toHaveLength(1)
    expect(tickCounter(c.get())).toBeNull()
  })

  it('marks old and future print times at the connected tape boundaries', () => {
    expect(printTiming(at, at + 30_000)).toBe('')
    expect(printTiming(at, at + 30_001)).toBe('Over 30s old')
    expect(printTiming(at, at - 1000)).toBe('')
    expect(printTiming(at, at - 1001)).toBe('Future print')
  })

  it('keeps only valid display preferences and falls back to readable defaults', () => {
    expect(readCounter({ mode: 'Off', location: 'Top', id: 'ignored' })).toEqual({
      mode: 'Off',
      location: 'Top',
    })
    for (const bad of [null, {}, false, 'x', { mode: 'up', location: true }]) {
      expect(readCounter(bad)).toEqual({ mode: 'Detailed', location: 'Bottom' })
    }
  })
})
