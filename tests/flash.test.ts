import { describe, it, expect } from 'vitest'
import type { Quote } from '../shared/model.ts'
import type { Print } from '../shared/stream.ts'
import { defaults, largePrints, mergeFlashes, quoteFlash, readFilters } from '../src/desktop/flash.ts'
const now = 1783600000
const q: Quote = {
  symbol: 'SPY',
  bid: 100.9,
  ask: 101.1,
  bidTime: now,
  askTime: now,
  bidSize: 30,
  askSize: 10,
  lastTime: now,
  last: 101,
  previousClose: 100,
  high: 101,
  low: 99,
  volume: 1000,
}
const quote = (updates: Partial<Quote> = {}) => quoteFlash('SPY', { ...q, ...updates }, now, defaults)
const p: Print = {
  symbol: 'SPY',
  type: 'print',
  price: 101,
  time: now * 1000,
  size: 1000,
  sequence: '3',
  tick: 'down',
  exchange: 'DEMO',
}
describe('Market events', () => {
  it('identifies price and size observations independently without inferring trade direction', () => {
    expect(quote().map((row) => [row.kind, row.direction])).toEqual([
      ['Day move', 1],
      ['At high/low', 1],
      ['Size imbalance', 0],
    ])
    expect(quote({ last: 99 }).map((row) => row.direction)).toEqual([-1, -1, 0])
    expect(quote({ lastTime: now - 91 }).map((row) => row.kind)).toEqual(['Size imbalance'])
    expect(quote({ previousClose: null, high: 99, low: 99, ask: null })).toEqual([])
    expect(quote({ symbol: 'QQQ' })).toEqual([])
    expect(quote({ closeDate: '2026-01-01' })).toEqual([])
    expect(quote({ lastTime: now + 3, bidTime: now + 3, askTime: now + 3 })).toEqual([])
  })
  it.each([
    { bidSize: 0 },
    { bid: 104 },
    { bid: 101.1 },
    { ask: -1 },
    { askTime: now - 3 },
    { bidTime: null },
    { askTime: now - 16, bidTime: now - 16 },
    { askSize: Infinity },
    { bidSize: 29 },
  ])('omits unconfirmed imbalances for %o', (updates) => {
    expect(quote(updates).some((row) => row.kind === 'Size imbalance')).toBe(false)
  })
  it('keeps qualifying unique prints within the selected clock and instrument', () => {
    const raw = [
      p,
      p,
      { ...p, symbol: 'QQQ' },
      { ...p, time: now },
      { ...p, price: NaN },
      { ...p, sequence: '4' },
      { ...p, time: (now + 3) * 1000 },
      { ...p, size: 999 },
      { ...p, time: (now - 901) * 1000 },
    ]
    const result = largePrints('SPY', raw, now, defaults)
    expect(result.map((r) => r.direction)).toEqual([0, 0])
    expect(largePrints('SPY', raw, now, { ...defaults, kinds: [] })).toEqual([])
    expect(largePrints('SPY', raw, now, { ...defaults, shares: 5000 })).toEqual([])
  })
  it('limits output to 100 newest snapshots and accepts only known filter values', () => {
    const f = readFilters({
      move: 0,
      shares: '5000',
      ratio: 5,
      extra: {},
      kinds: ['Day move', 'Day move', 'Future'],
    })
    expect(f).toEqual({ move: 1, ratio: 5, shares: 1000, kinds: ['Day move'] })
    const prints = largePrints(
      'SPY',
      Array.from({ length: 150 }, (_, i) => ({ ...p, time: (now - i) * 1000 })).reverse(),
      now,
      defaults,
    )
    const all = mergeFlashes([], prints)
    expect(all.length).toBe(100)
    expect(all[0].at).toBe(now)
    expect(all.at(-1)?.at).toBe(now - 99)
  })
})
