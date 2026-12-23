import { describe, it, expect } from 'vitest'
import {
  chartLevels,
  chartPrice,
  typedPrice,
  canStageSymbol,
  defaults,
} from '../src/broker/chartLevels.ts'
import { emptyBook, type PaperOrder } from '../src/broker/engine.ts'
import type { AlertRule } from '../src/journal/state.ts'

function order(patch: Partial<PaperOrder> = {}): PaperOrder {
  return {
    symbol: 'NVDA',
    quantity: 3,
    side: 'buy',
    type: 'limit',
    limitPrice: 101.3125,
    status: 'working',
    createdAt: 1,
    updatedAt: 1,
    id: 'sim',
    fee: 0,
    fillPrice: null,
    ...patch,
  }
}
function alert(patch: Partial<AlertRule> = {}): AlertRule {
  return {
    symbol: 'NVDA',
    id: 'rule',
    direction: 'above',
    enabled: true,
    threshold: 102.125,
    triggeredAt: null,
    revision: 1,
    ...patch,
  }
}
describe('paper price staging', () => {
  it('rounds chart pixels to four decimals but rejects malformed typed limits', () => {
    expect(chartPrice(0.123456)).toBe(0.1235)
    expect(chartPrice(1.00001)).toBe(1)
    expect(typedPrice(' 101.3125 ')).toBe(101.3125)
    expect(typedPrice('.0001')).toBe(0.0001)
    for (const n of [Infinity, NaN, 0, -7, 1e12, 0.000001, 99999999.99999])
      expect(chartPrice(n)).toBeNull()
    for (const value of ['', '-1', '+12', '1e2', '123.45678', '.', '0', '1,200.12', '1.0.0'])
      expect(typedPrice(value)).toBeNull()
  })
  it('supports stock classes and excludes indexes and malformed symbols from orders', () => {
    expect(canStageSymbol('BRK.B')).toBe(true)
    for (const s of ['SPX', 'VIX', 'A/B', '***', '']) expect(canStageSymbol(s)).toBe(false)
  })
})
describe('paper chart levels', () => {
  it('aggregates exact working levels by side, ignores inactive orders and never implies held exits are active', () => {
    const book = emptyBook('demo')
    book.positions = [{ symbol: 'NVDA', quantity: 10, averageCost: 99.123459, realized: 0, reserved: 3 }]
    book.orders = [
      order(),
      order({ quantity: 7 }),
      order({ side: 'sell', quantity: 2 }),
      order({ type: 'limit', bracket: [{ quantity: 3, stop: 95, target: 107 }], limitPrice: 97 }),
      order({ symbol: 'AMD', limitPrice: 90 }),
      order({ status: 'filled', limitPrice: 92 }),
      order({ status: 'canceled', limitPrice: 93 }),
    ]
    const lines = chartLevels(book, [], 'NVDA')
    expect(lines).toHaveLength(3)
    expect(lines.find((l) => l.price === 99.1235)?.title).toContain('10 sh')
    expect(lines.find((l) => l.price === 101.3125)?.title).toBe('Paper buy 10 LMT · Paper sell 2 LMT')
    expect(lines.map((l) => l.price)).toContain(97)
    expect(chartLevels(book, [], 'NVDA', { ...defaults, limits: false })).toHaveLength(1)
    expect(chartLevels(book, [], 'QQQ')).toHaveLength(0)
  })
  it('distinguishes OCO target and stop, trailing trigger, and active limit after a gap', () => {
    const book = emptyBook('aries')
    book.orders = [
      order({ type: 'oco', side: 'sell', stopPrice: 94, limitPrice: 108 }),
      order({ type: 'trailing-limit', side: 'sell', stopPrice: 97, limitPrice: 96 }),
      order({ type: 'stop-limit', side: 'buy', stopPrice: 105, limitPrice: 106, triggeredAt: 2 }),
    ]
    expect(chartLevels(book, [], 'NVDA').map((l) => l.price)).toEqual([94, 97, 108, 106])
    expect(chartLevels(book, [], 'NVDA', { ...defaults, stops: false }).map((l) => l.price)).toEqual([
      108, 106,
    ])
    expect(chartLevels(book, [], 'NVDA', { ...defaults, limits: false }).map((l) => l.price)).toEqual([
      94, 97,
    ])
  })
  it('includes only enabled absolute alerts on the selected symbol and merges coincident layers', () => {
    const book = emptyBook('aries')
    book.orders = [order({ side: 'sell', limitPrice: 102.125 })]
    const alerts = [
      alert(),
      alert(),
      alert({ field: 'last' }),
      alert({ field: 'ask', direction: 'below' }),
      alert({ field: 'bid', threshold: 101 }),
      alert({ symbol: 'AMD', threshold: 70 }),
      alert({ enabled: false, threshold: 71 }),
      alert({ field: 'volume', threshold: 1000 }),
      alert({ field: 'spread', threshold: 0.03 }),
      alert({ field: 'change', threshold: 2 }),
      alert({ threshold: Infinity }),
    ]
    const lines = chartLevels(book, alerts, 'NVDA')
    expect(lines).toHaveLength(2)
    expect(lines[0].title).toBe('Paper sell 3 LMT · Alert last ↑ · Alert ask ↓')
    expect(lines[1].title).toBe('Alert bid ↑')
    expect(chartLevels(book, alerts, 'NVDA', { ...defaults, alerts: false })).toHaveLength(1)
    expect(chartLevels(book, alerts, 'NDX')).toHaveLength(0)
  })
})
