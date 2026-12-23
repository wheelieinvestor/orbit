import { describe, expect, it } from 'vitest'
import {
  closestIndex,
  defaultStep,
  display,
  makeLevels,
  RADIUS,
  sidesFor,
  stampAge,
  stagingIssue,
  STEPS,
  units,
  workingLevels,
} from '../src/ladder/levels.ts'
import type { Quote } from '../shared/model.ts'
import type { PaperOrder } from '../src/broker/engine.ts'

const at = Date.parse('2026-12-17T20:42:00Z') / 1000
const q: Quote = {
  symbol: 'XYZ',
  bid: 79.9715,
  ask: 80.0125,
  last: 79.99,
  lastTime: at,
  previousClose: 77.21,
  volume: 6500,
  bidSize: 148,
  askSize: 25,
  bidTime: at,
  askTime: at,
}
const order: PaperOrder = {
  id: '1',
  symbol: 'XYZ',
  side: 'buy',
  status: 'working',
  quantity: 5,
  limitPrice: 79.9125,
  type: 'limit',
  fee: 0,
  createdAt: at,
  updatedAt: at,
  fillPrice: null,
}
describe('price ladder', () => {
  it('plots only active limit legs of conditional orders', () => {
    const active = workingLevels(
      [
        { ...order, type: 'oco', side: 'sell', stopPrice: 55 },
        { ...order, type: 'stop-limit', stopPrice: 70 },
        { ...order, type: 'stop-limit', triggeredAt: at },
        { ...order, type: 'stop' },
        { ...order, type: 'trailing' },
      ],
      'XYZ',
    )
    expect([...active.values()]).toEqual([{ count: 2, buy: 5, sell: 5 }])
  })
  it('preserves exact levels, custom spacing, quote sides and working prices without rounding', () => {
    const { bid, ask, last, center } = sidesFor('XYZ', q)
    expect([bid, ask, last]).toEqual([799715, 800125, 799900])
    const limit = units(order.limitPrice)
    const ladder = makeLevels(center!, 10000, [bid, ask, last, limit, last, ask, null])
    for (const m of [bid, ask, last, limit]) expect(ladder.filter((r) => r === m)).toHaveLength(1)
    expect(ladder.every((v, i) => v > 0 && (i === 0 || v < ladder[i - 1]))).toBe(true)
    expect(ladder).not.toContain(center)
    expect(display(limit)).toBe('79.9125')
    expect(display(units(0.034))).toBe('0.034')
    expect(display(units(0.2))).toBe('0.20')
    expect(display(null)).toBe('—')
  })
  it('bounds low and very wide ranges, retaining an off-screen level after a jump', () => {
    const low = makeLevels(1, 1, [1, 2, 3, 4])
    expect(low.at(-1)).toBe(1)
    expect(low[0]).toBe(1 + RADIUS)
    const level = 5000000
    const near = makeLevels(2000000, 1, [level])
    expect(near.includes(level)).toBe(false)
    expect(makeLevels(level, 1, [level])).toContain(level)
    expect(closestIndex([100, 95, 80], 92)).toBe(1)
    expect(makeLevels(20, -1, [])).toEqual([])
    expect(makeLevels(-1, 1, [])).toEqual([])
    expect(makeLevels(1, 1, [], Number.MAX_SAFE_INTEGER)).toEqual([])
  })
  it('uses the nearest display increment for narrow spreads and conventional spacing for regular prices', () => {
    expect(defaultStep(10000, 10002, 10001)).toBe(1)
    expect(defaultStep(12, 16, 14)).toBe(1)
    expect(defaultStep(1847100, 1847300, 1847200)).toBe(100)
    expect(STEPS).toContain(defaultStep(10, 5_000_000, 2_500_005))
    expect(units(0)).toBeNull()
    expect(units(0.00001)).toBeNull()
    expect(units(23.00001)).toBeNull()
    expect(units(Infinity)).toBeNull()
  })
  it('discards other-symbol quotes and never manufactures a missing side', () => {
    expect(sidesFor('ABC', q)).toEqual({
      selected: null,
      bid: null,
      ask: null,
      last: null,
      center: null,
    })
    const noAsk = sidesFor('XYZ', { ...q, ask: null })
    expect(noAsk.ask).toBeNull()
    expect(noAsk.center).toBe(799900)
    expect(sidesFor('XYZ', { ...q, bid: null, ask: null, last: null }).center).toBeNull()
  })
  it('aggregates only working same-symbol paper limits by price and direction', () => {
    const levels = workingLevels(
      [
        order,
        { ...order, id: '2', quantity: 10 },
        { ...order, id: '3', side: 'sell', quantity: 4 },
        { ...order, id: '4', status: 'filled' },
        { ...order, id: '5', status: 'canceled' },
        { ...order, id: '6', symbol: 'ABC' },
        { ...order, id: '7', type: 'market' },
        { ...order, id: '8', quantity: 0 },
        { ...order, id: '9', limitPrice: 78.215 },
        { ...order, id: '10', limitPrice: null },
      ],
      'XYZ',
    )
    expect(levels.size).toBe(2)
    expect(levels.get(799125)).toEqual({ buy: 15, sell: 4, count: 3 })
    expect(levels.get(782150)).toEqual({ buy: 5, sell: 0, count: 1 })
  })
})
describe('paper limit staging gate', () => {
  it('requires authorized instruments, correct identity and two valid prices at the matching clock', () => {
    expect(stagingIssue('XYZ', q, at, 'demo')).toBeNull()
    expect(stagingIssue('XYZ', { ...q, bid: q.ask }, at, 'demo')).toBeNull()
    expect(stagingIssue('XYZ', { ...q, bidSize: null }, at, 'demo')).toBeNull()
    for (const patch of [
      { symbol: 'ABC' },
      { closeDate: '2026-12-16' },
      { bid: 90 },
      { ask: null },
      { bid: 0 },
      { ask: Infinity },
      { bid: 40.12345 },
      { bidTime: null },
      { askTime: at - 1 },
      { askTime: at + 1 },
      { bidSize: 0 },
      { askSize: -2 },
      { askSize: NaN },
    ]) {
      expect(stagingIssue('XYZ', { ...q, ...patch }, at, 'demo')).toBeTruthy()
    }
    expect(stagingIssue('XYZ', null, at, 'demo')).toBeTruthy()
    expect(stagingIssue('SPX', { ...q, symbol: 'SPX' }, at, 'demo')).toBeTruthy()
  })
  it('matches the shared paper engine clock and session rules on synthetic Aries snapshots', () => {
    expect(stagingIssue('XYZ', q, at + 15, 'aries')).toBeNull()
    expect(stagingIssue('XYZ', q, at + 16, 'aries')).toContain('Stale')
    expect(stagingIssue('XYZ', q, at - 1, 'aries')).toContain('timestamp')
    const closed = Date.parse('2026-12-19T17:00:00Z') / 1000
    expect(stagingIssue('XYZ', { ...q, askTime: closed, bidTime: closed }, closed, 'aries')).toContain(
      'regular',
    )
    expect(stampAge(null, at, 'aries')).toBe('unknown')
    expect(stampAge(at, NaN, 'aries')).toBe('unknown')
    expect(stagingIssue('XYZ', q, Infinity, 'aries')).toBeTruthy()
    expect(stampAge(at - 1, at, 'demo')).toBe('stale')
    expect(stampAge(at - 15, at, 'aries')).toBe('current')
  })
})
