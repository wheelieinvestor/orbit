import { describe, it, expect } from 'vitest'
import {
  groupSymbol,
  panelSymbol,
  parseWorkspace,
  defaultWorkspace,
  switchGroup,
  benchmarks,
} from '../src/lib/store.ts'
import { quoteBatches } from '../src/lib/useUniverse.ts'
import { sortedSymbols, nextSymbol, validateList } from '../src/lib/watchlists.ts'
import { money, unitPrice, shareValue, percent, timestamp } from '../src/lib/format.ts'
import { demoQuote } from '../src/fixtures/demo.ts'
import { names } from '../shared/symbols.ts'

describe('linked symbols and workspace recovery', () => {
  it('retains separate group selections without retargeting pinned symbols', () => {
    const w = defaultWorkspace()
    w.panes[1].group = 1
    w.symbol = 'TSLA'
    const other = { ...w, ...switchGroup(w, 1), symbol: 'META' }
    expect(other.panes.map((p) => panelSymbol(other, p))).toEqual(['TSLA', 'META', 'SPY', 'QQQ'])
    expect(groupSymbol(other, 2)).toBe('QQQ')
    const saved = parseWorkspace(JSON.parse(JSON.stringify(other)))
    const back = { ...saved, ...switchGroup(saved, 0) }
    expect(back.symbol).toBe('TSLA')
    expect(groupSymbol(back, 1)).toBe('META')
    expect(w.links[0]).toBe('NVDA')
  })
  it('migrates old layouts and bounds corrupt data without losing useful user choices', () => {
    const w = parseWorkspace({
      symbol: 'AAPL',
      group: 8,
      links: [null, 'DIA', 22],
      layout: 'Six',
      benchmark: 'BAD',
      panes: [{ group: -2, pinned: 'BAD/../', session: 'oops', interval: '15m' }],
      sort: { key: 'vwap', direction: 0 },
      sizes: { x: 80, y: 60 },
      watchlists: [
        false,
        null,
        {},
        { name: '   Test ', symbols: ['<html>', 'AAPL', 'AAPL', 'BRK.B', 'SPY', 'bad'] },
        { name: '  ', symbols: ['SPY'] },
      ],
      sideWidth: 'NaN',
    })
    expect(w.watchlists).toEqual([{ name: 'Test', symbols: ['AAPL', 'BRK.B', 'SPY'] }])
    expect(w.activeList).toBe('Test')
    expect(w.panes[0]).toEqual({ pinned: null, group: 0, session: 'regular', interval: '15m' })
    expect(w.panes).toHaveLength(4)
    expect(w.layout).toBe('Single')
    expect(w.group).toBe(0)
    expect(w.links).toEqual(['AAPL', 'DIA', 'QQQ'])
    expect(benchmarks).toContain(w.benchmark)
    expect(w.sizes).toEqual({ x: 54, y: 60 })
    expect(w.sideWidth).toBe(268)
    expect(w.sort.key).toBe('manual')
    expect(parseWorkspace(undefined)).toEqual(defaultWorkspace())
  })
  it('respects keyboard boundaries and sorts missing prices last in both directions', () => {
    const order = ['AAPL', 'ZZ', 'NVDA']
    const quotes = new Map(['AAPL', 'NVDA'].map((s) => [s, demoQuote(s)!]))
    expect(sortedSymbols(order, { key: 'change', direction: -1 }, quotes)).toEqual([
      'NVDA',
      'AAPL',
      'ZZ',
    ])
    expect(sortedSymbols(order, { key: 'last', direction: 1 }, quotes)).toEqual(['NVDA', 'AAPL', 'ZZ'])
    expect(sortedSymbols(order, { key: 'last', direction: -1 }, quotes)).toEqual(['AAPL', 'NVDA', 'ZZ'])
    expect(nextSymbol('SPY', order, -1)).toBe('NVDA')
    expect(nextSymbol('AAPL', order, -1)).toBe('AAPL')
    expect(nextSymbol('NVDA', [], 1)).toBe('NVDA')
    expect(order).toEqual(['AAPL', 'ZZ', 'NVDA'])
    const lists = defaultWorkspace().watchlists
    expect(validateList('leaders', lists, [])).toMatch(/exists/)
    expect(validateList('New', lists, ['X/ZZ'])).toMatch(/ticker/)
    expect(validateList('New', lists, ['BRK.B'])).toBe('')
  })
  it('keeps all required subscriptions even when active lists, orders and alerts exceed one batch', () => {
    const extra = Array.from({ length: 231 }, (_, i) => 'Z' + i)
    const all = quoteBatches([...extra, 'SPY', 'SPY', 'Z9'], ['OTHER', 'ZZ'])
    expect(all.map((x) => x.length)).toEqual([Object.keys(names).length, 100, 100, 31])
    expect(all.flat().sort()).toEqual([...Object.keys(names), ...extra].sort())
    expect(quoteBatches(['NVDA'], extra)[1]).toHaveLength(100)
    expect(quoteBatches(['Z1', 'Z2'], ['Z3', 'SPY']).flat().slice(-3)).toEqual(['Z1', 'Z2', 'Z3'])
  })
  it('distinguishes per-share precision from total dollar rounding and unknown values', () => {
    expect(unitPrice(1.2345)).toEqual('1.2345')
    expect(shareValue(0.0049)).toBe('$0.0049')
    expect(shareValue(101)).toBe('$101.00')
    expect(money(1234.5)).toBe('$1,234.50')
    expect(percent({ ...demoQuote('QQQ')!, previousClose: 0 })).toBe(null)
    expect(unitPrice(null)).toBe('—')
    expect(timestamp(null)).toMatch(/unavailable/)
  })
})
