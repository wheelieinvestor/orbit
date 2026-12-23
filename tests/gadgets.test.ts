import { describe, expect, it } from 'vitest'
import { demoQuote } from '../src/fixtures/demo.ts'
import {
  addGadget,
  listStats,
  maxGadgets,
  maxNotes,
  moveGadget,
  rankMovers,
  readGadgets,
  type Gadget,
} from '../src/desktop/gadgetModel.ts'

const lists = [
  { name: 'Core', symbols: ['NVDA'] },
  { name: 'ETFs', symbols: ['SPY'] },
]
describe('sidebar gadgets', () => {
  it('uses the other watchlist, preserves duplicate gadget identities and bounds the stack', () => {
    const first = addGadget([], 'list', lists, 'Core')
    expect(first[0].list).toBe('ETFs')
    const both = addGadget(first, 'list', lists, 'ETFs')
    const moved = moveGadget(both, 0, 1)
    expect(moved.map((i) => [i.id, i.list])).toEqual([
      [2, 'Core'],
      [1, 'ETFs'],
    ])
    expect(moveGadget(both, -1, 1)).toBe(both)
    expect(moveGadget(both, 0, 2)).toBe(both)
    let many = both.slice(1)
    while (many.length < maxGadgets) many = addGadget(many, 'notes', lists, 'Core')
    expect(new Set(many.map((i) => i.id)).size).toBe(maxGadgets)
    expect(addGadget(many, 'quote', lists, 'Core')).toBe(many)
  })
  it('never adds a second news query or clock, including through restored data', () => {
    let items: Gadget[] = []
    for (const kind of ['news', 'clock'] as const) {
      items = addGadget(items, kind, lists, 'Core')
      expect(addGadget(items, kind, lists, 'Core')).toBe(items)
    }
    expect(readGadgets([...items, { id: 3, kind: 'news' }, { id: 4, kind: 'clock' }])).toEqual(items)
  })
  it('restores only valid per-widget settings, bounds notes and keeps them as plain text', () => {
    const notes = '<b>demo</b>' + '.'.repeat(maxNotes)
    expect(readGadgets(undefined)).toEqual([])
    expect(
      readGadgets([
        null,
        { kind: 'constructor', id: 1 },
        { id: -1, kind: 'news' },
        { id: 3.2, kind: 'list' },
        { id: 1, kind: 'notes', notes, rank: 'Losers', collapsed: true },
        { id: 1, kind: 'quote' },
        { id: 2, kind: 'quote', pin: 'NVDA', last: 120, notes: 'discard' },
        { id: 3, kind: 'quote', pin: '<symbol>', collapsed: 1 },
        { id: 4, kind: 'leaders', rank: 'Losers', list: 'ETFs' },
        { id: 5, kind: 'breadth', list: 'a'.repeat(65) },
      ]),
    ).toEqual([
      { id: 1, kind: 'notes', notes: notes.slice(0, maxNotes), collapsed: true },
      { id: 2, kind: 'quote', pin: 'NVDA', collapsed: false },
      { id: 3, kind: 'quote', collapsed: false },
      { id: 4, kind: 'leaders', rank: 'Losers', list: 'ETFs', collapsed: false },
      { id: 5, kind: 'breadth', collapsed: false },
    ])
  })
  it('excludes unpriced, mismatched, duplicate and missing symbols from list breadth', () => {
    const quotes = new Map(
      ['NVDA', 'AAPL', 'QQQ', 'SPY', 'TSLA'].map((symbol, i) => [
        symbol,
        { ...demoQuote(symbol)!, last: [120, 80, 100, 120, null][i], previousClose: i === 3 ? 0 : 100 },
      ]),
    )
    quotes.set('MSFT', quotes.get('NVDA')!)
    const { up, flat, down, covered } = listStats([...quotes.keys(), 'AAPL', 'UNKNOWN'], quotes)
    expect({ up, flat, down }).toEqual({ up: 1, flat: 1, down: 1 })
    expect(covered.map((x) => x.symbol)).toEqual(['NVDA', 'AAPL', 'QQQ'])
    expect(rankMovers(covered, 'Movers').map((x) => x.symbol)).toEqual(['AAPL', 'NVDA'])
    expect(rankMovers(covered, 'Gainers').map((x) => x.symbol)).toEqual(['NVDA'])
    expect(rankMovers(covered, 'Losers').map((x) => x.symbol)).toEqual(['AAPL'])
  })
  it('shows the five largest absolute moves without changing source row order', () => {
    const rows = [1, -2, -5, 3, 4, 7, -9].map((move, i) => ({ symbol: 'S' + i, last: 50, move }))
    expect(rankMovers(rows, 'Movers').map((x) => x.move)).toEqual([-9, 7, -5, 4, 3])
    expect(rows[0].move).toBe(1)
  })
})
