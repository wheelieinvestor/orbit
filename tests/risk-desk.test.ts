import { describe, it, expect } from 'vitest'
import type { Position } from '../shared/model.ts'
import { demoQuote } from '../src/fixtures/demo.ts'
import { emptyBook } from '../src/broker/engine.ts'
import { exposure, sandbox, paperHoldings } from '../src/tools/risk.ts'
const quotes = new Map([
  ['NVDA', demoQuote('NVDA')!],
  ['AMD', demoQuote('AMD')!],
])
const row = (symbol: string, marketValue: number | null, openPnl: number | null = null): Position => ({
  symbol,
  marketValue,
  openPnl,
  quantity: 1,
  averageCost: null,
  last: null,
  dayPnl: null,
  type: 'EQUITY',
})
describe('portfolio scenarios', () => {
  it('reweights unique symbols and reserves missing allocations as cash', () => {
    const draft = sandbox(
      ['NVDA', 'NVDA', 'AMD', 'SPX', 'MISSING'],
      quotes,
      12000,
      new Map([['NVDA', 2]]),
    )!
    expect(draft.reserve).toBe(3000)
    expect(draft.missing).toEqual(['MISSING'])
    expect(draft.positions.map((p) => p.marketValue)).toEqual([6000, 3000])
    expect(draft.positions[0].quantity).toBeCloseTo(6000 / quotes.get('NVDA')!.last!)
    const r = exposure(draft.positions, -10)
    expect(r.move).toBe(-900)
    expect(r.open).toBeNull()
    expect(r.effective).toBeCloseTo(1.8)
  })
  it('rejects unusable weights, budgets and index-only watchlists', () => {
    for (const w of [0, -1, Infinity, NaN])
      expect(sandbox(['AMD'], quotes, 100, new Map([['AMD', w]]))).toBeNull()
    expect(sandbox(['SPX'], quotes, 100, new Map())).toBeNull()
    expect(sandbox(['AMD'], quotes, -100, new Map())).toBeNull()
  })
  it('reuses the paper ledger marks and skips unpriced positions without replacing them with cost', () => {
    const book = emptyBook('demo')
    book.positions = ['NVDA', 'UNKNOWN'].map((symbol) => ({
      symbol,
      quantity: 2,
      averageCost: 100,
      realized: 0,
      reserved: 0,
    }))
    const result = exposure(paperHoldings(book, quotes), -5)
    expect(result.missing).toEqual(['UNKNOWN'])
    expect(result.open).toBeCloseTo(169.44)
    expect(result.gross).toBeCloseTo(369.44)
    expect(book.positions).toHaveLength(2)
  })
  it('treats overrides as replacements and aggregates duplicate symbols by gross value', () => {
    const r = exposure([row('A', 100, 20), row('A', 100, 10), row('B', -400, -50)], -10, {
      symbol: 'B',
      shock: 20,
    })
    expect(r.net).toBe(-200)
    expect(r.gross).toBe(600)
    expect(r.move).toBe(-100)
    expect(r.open).toBe(-20)
    expect(r.allocations).toEqual([
      { symbol: 'B', value: 400, weight: 2 / 3 },
      { symbol: 'A', value: 200, weight: 1 / 3 },
    ])
    expect(r.topThree).toBe(1)
  })
  it('leaves aggregate open P/L and concentration blank if unsupported', () => {
    expect(exposure([row('A', 10, 1), row('B', 45)], 5).open).toBeNull()
    expect(exposure([row('A', 0)], 5).effective).toBeNull()
    expect(exposure([], 5).move).toBeNull()
  })
})
