import { describe, expect, it } from 'vitest'
import type { Quote } from '../shared/model.ts'
import {
  canEvaluate,
  coverage,
  emptyQuery,
  filterError,
  initialSort,
  observe,
  parseScans,
  scan,
  type Row,
} from '../src/discovery/market.ts'
import { mapLayout, pack, tileColor, weight } from '../src/discovery/treemap.ts'

function quote(symbol: string, patch: Partial<Quote> = {}): Quote {
  return {
    symbol,
    last: 103,
    previousClose: 100,
    bid: 102,
    ask: 104,
    volume: 12000000,
    bidSize: null,
    askSize: null,
    lastTime: 1,
    bidTime: null,
    askTime: null,
    ...patch,
  }
}
const fixture = [
  quote('NVDA'),
  quote('AAPL', { last: 96, volume: null, bid: 99, ask: 98 }),
  quote('MSFT', { previousClose: 0, ask: null, volume: 0 }),
]
const universe = ['NVDA', 'NVDA', 'AAPL', 'MSFT', 'SPY']
const quotes = new Map(fixture.map((q) => [q.symbol, q]))
const lists = [{ name: 'Tech', symbols: ['NVDA', 'AAPL', 'QQQ'] }]
const { rows } = coverage({ universe, quotes, lists }, '')

describe('Discovery data boundaries', () => {
  it('counts only unique covered symbols with matching, priced quotes', () => {
    const partial = new Map(quotes)
    partial.set('SPY', quote('DIA'))
    partial.set('MSFT', quote('MSFT', { last: null }))
    partial.set('QQQ', quote('QQQ'))
    const all = coverage({ universe, quotes: partial, lists }, '')
    expect(all.total).toBe(4)
    expect(all.rows.map((row) => row.symbol)).toEqual(['NVDA', 'AAPL'])
    expect(coverage({ universe, quotes: partial, lists }, 'Tech').rows).toEqual(all.rows)
    expect(coverage({ universe, quotes: partial, lists }, 'Missing')).toEqual({
      total: 0,
      missingList: true,
      rows: [],
    })
  })
  it('handles crossed and missing prices, a missing previous close and zero volume', () => {
    expect(rows[0].spread).toBeCloseTo((100 * 2) / 103)
    expect(rows[1].spread).toBeNull()
    expect(canEvaluate(rows[1], { ...emptyQuery, spreadMax: '1' })).toBe(false)
    expect(canEvaluate(rows[1], { ...emptyQuery, volMin: '0' })).toBe(false)
    expect(canEvaluate(rows[1], emptyQuery)).toBe(true)
    expect(rows[2]).toMatchObject({ pct: null, spread: null, volume: 0 })
    expect(scan(rows, { ...emptyQuery, volMin: '0' }, initialSort).map((x) => x.symbol)).toEqual([
      'NVDA',
      'MSFT',
    ])
    expect(scan(rows, { ...emptyQuery, spreadMax: '2' }, initialSort).map((x) => x.symbol)).toEqual([
      'NVDA',
    ])
  })
  it('combines inclusive numeric bounds with case-insensitive search and leaves input order alone', () => {
    const q = {
      ...emptyQuery,
      priceMin: '103',
      priceMax: '103',
      pctMin: '3',
      pctMax: '3',
      volMin: '12000000',
      search: 'nviDIA',
    }
    expect(scan(rows, q, initialSort).map((x) => x.symbol)).toEqual(['NVDA'])
    expect(scan(rows, { ...emptyQuery, pctMax: '-4' }, initialSort).map((x) => x.symbol)).toEqual([
      'AAPL',
    ])
    expect(scan(rows, emptyQuery, { key: 'pct', asc: true }).map((x) => x.symbol)).toEqual([
      'AAPL',
      'NVDA',
      'MSFT',
    ])
    expect(rows.map((x) => x.symbol)).toEqual(['NVDA', 'AAPL', 'MSFT'])
  })
  it('rejects malformed or inverted criteria instead of widening a saved query', () => {
    for (const invalid of [
      { volMin: '1.5' },
      { priceMin: '-1' },
      { priceMin: '10', priceMax: '9' },
      { pctMin: '5', pctMax: '-3' },
      { spreadMax: 'NaN' },
      { pctMin: '2abc' },
    ]) {
      const q = { ...emptyQuery, ...invalid }
      expect(filterError(q)).toBeTruthy()
      expect(scan(rows, q, initialSort)).toEqual([])
    }
    const restored = parseScans({
      saved: [
        null,
        { name: 'bad', query: {} },
        { name: 'valid', query: emptyQuery },
        { name: 'VALID', query: emptyQuery },
      ],
      sort: { key: 'toString', asc: true },
    })
    expect(restored.saved.map((s) => s.name)).toEqual(['valid'])
    expect(restored.sort).toEqual(initialSort)
  })
  it('marks genuine entrances once, never on first coverage, a rule change or an old snapshot', () => {
    const base = observe(null, 'rule', 100, ['A', 'B'], ['A'])
    expect(base.entered.size).toBe(0)
    const next = observe(base, 'rule', 105, ['A', 'B', 'C'], ['B', 'C'])
    expect([...next.entered]).toEqual([['B', 105]])
    expect(observe(next, 'rule', 99, ['A'], ['A'])).toBe(next)
    expect(observe(next, 'rule', 194, ['B'], ['B']).entered.get('B')).toBe(105)
    expect(observe(next, 'rule', 195, ['B'], ['B']).entered.size).toBe(0)
    expect(observe(next, 'updated', 110, ['A', 'B'], ['A', 'B']).entered.size).toBe(0)
  })
})

describe('Heat-map layout', () => {
  it('preserves area, contains every positive tile and leaves no overlaps at phone and desktop sizes', () => {
    for (const [width, height] of [
      [310, 730],
      [1080, 480],
      [1324, 401],
    ]) {
      const data = Array.from({ length: 89 }, (_, value) => ({
        value,
        weight: (((value + 1) * 41) % 23) + 0.01,
      }))
      const tiles = pack([{ weight: 0, value: 999 }, ...data], { x: 0, y: 0, width, height })
      expect(tiles).toHaveLength(data.length)
      const total = data.reduce((n, d) => n + d.weight, 0)
      let overlaps = 0
      tiles.forEach(({ box: b, value }, i) => {
        expect(b.width * b.height).toBeCloseTo((width * height * data[value].weight) / total, 6)
        expect(
          b.x >= 0 && b.y >= 0 && b.x + b.width <= width + 1e-6 && b.y + b.height <= height + 1e-6,
        ).toBe(true)
        for (const { box: d } of tiles.slice(i + 1)) {
          const w = Math.min(b.x + b.width, d.x + d.width) - Math.max(b.x, d.x)
          const h = Math.min(b.y + b.height, d.y + d.height) - Math.max(b.y, d.y)
          if (w > 1e-6 && h > 1e-6) overlaps++
        }
      })
      expect(overlaps).toBe(0)
    }
  })
  it('excludes unknown weights, distinguishes missing returns from flat and handles empty spaces', () => {
    expect(weight(rows[1], 'volume')).toBe(0)
    expect(weight(rows[2], 'move')).toBe(0)
    expect(tileColor(null)).not.toBe(tileColor(0))
    expect(tileColor(3)).toBe(tileColor(10))
    expect(tileColor(-3)).not.toBe(tileColor(3))
    expect(mapLayout([], 100, 100, 'equal', true)).toEqual([])
    expect(mapLayout(rows, 0, 0, 'equal', false)).toEqual([])
    const symbols = (mode: 'move' | 'volume' | 'equal') =>
      mapLayout(rows, 700, 400, mode, true)
        .flatMap((g) => g.tiles.map((t) => t.value.symbol))
        .sort()
    expect(symbols('equal')).toEqual(['AAPL', 'MSFT', 'NVDA'])
    expect(symbols('volume')).toEqual(['NVDA'])
    expect(symbols('move')).toEqual(['AAPL', 'NVDA'])
  })
  it('keeps each tile within its group and outside its title bar', () => {
    const grouped: Row[] = ['NVDA', 'AMD', 'QQQ', 'SOXL', 'XLK', 'SPX', 'XOM', 'JNJ', 'MSFT'].map(
      (symbol, i) => ({ ...rows[0], symbol, pct: i - 4 }),
    )
    const groups = mapLayout(grouped, 390, 600, 'move', true)
    expect(groups.length).toBeGreaterThan(1)
    for (const g of groups)
      for (const { box } of g.tiles) {
        expect(box.y).toBeGreaterThanOrEqual(g.showTitle ? 21 : 0)
        expect(box.x + box.width).toBeLessThanOrEqual(g.box.width + 1e-6)
        expect(box.y + box.height).toBeLessThanOrEqual(g.box.height + 1e-6)
      }
  })
})
