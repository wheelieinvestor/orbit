import { describe, expect, it } from 'vitest'
import type { Quote } from '../shared/model.ts'
import { parseWorkspace, quoteFields } from '../src/lib/store.ts'
import {
  defaults,
  maxColumnSets,
  readColumnSets,
  readQuoteLayout,
  reordered,
} from '../src/lib/quoteColumns.ts'
import { fieldName, sortedSymbols, watchLabel, watchText, watchValue } from '../src/lib/watchlists.ts'
const q: Quote = {
  symbol: 'NVDA',
  last: 108,
  previousClose: 100,
  open: 105,
  high: 110,
  low: 90,
  bid: 107,
  ask: 109,
  bidSize: 6,
  askSize: 2,
  volume: 12_000,
  lastTime: 1766154600,
  bidTime: null,
  askTime: null,
}

describe('quote field library', () => {
  it('shares valid quote identifiers and restores only a visible sort key', () => {
    for (const id of quoteFields) {
      const columns = id === 'change' ? ['last', id] : ['change', id]
      const w = parseWorkspace({ columns, sort: { key: id, direction: -1 } })
      expect(w.columns).toEqual(columns)
      expect(w.sort.key).toBe(id)
      expect(fieldName(id)).toBeTruthy()
      expect(watchLabel(id, false)).toBeTruthy()
      expect(watchText(id, watchValue(id, q))).not.toBe('—')
      expect(watchValue(id, undefined)).toBeNull()
    }
    expect(parseWorkspace({ columns: ['custom', 'last'] }).columns).toEqual(['last', 'change'])
  })
  it('shows position, sizes, dollar volume proxy and distances with numeric signs and units', () => {
    expect(watchValue('location', q)).toBe(90)
    expect(watchValue('imbalance', q)).toBe(50)
    expect(watchValue('spreadPct', q)).toBeCloseTo(200 / 108)
    expect(watchValue('belowHigh', q)).toBeCloseTo(200 / 110)
    expect(watchValue('aboveLow', q)).toBe(20)
    expect(watchValue('gap', q)).toBe(5)
    expect(watchValue('fromOpen', q)).toBeCloseTo(300 / 105)
    expect(watchText('imbalance', -50)).toBe('−50.00%')
    expect(watchText('turnover', watchValue('turnover', q))).toBe('$1.3M')
    expect(watchText('lastTime', q.lastTime)).toBe('09:30:00')
  })
  it('requires valid inputs for each derived field even if a source sends stray sides on a close', () => {
    const close = { ...q, closeDate: '2026-12-18' }
    for (const k of [
      'mark',
      'bid',
      'ask',
      'spread',
      'spreadPct',
      'bidSize',
      'askSize',
      'imbalance',
      'lastTime',
    ] as const)
      expect(watchValue(k, close)).toBeNull()
    expect(watchValue('prev', close)).toBe(100)
    expect(watchValue('location', { ...q, last: 112 })).toBeNull()
    expect(watchValue('range', { ...q, low: 112 })).toBeNull()
    expect(watchValue('imbalance', { ...q, bidSize: 0, askSize: 0 })).toBeNull()
    expect(watchValue('imbalance', { ...q, bidSize: 0 })).toBe(-100)
    expect(watchValue('bidSize', { ...q, bid: null })).toBeNull()
    expect(watchValue('spreadPct', { ...q, ask: 99 })).toBeNull()
    expect(watchValue('lastTime', { ...q, lastTime: Number.MAX_VALUE })).toBeNull()
    for (const k of ['location', 'turnover', 'fromOpen', 'aboveLow', 'belowHigh'] as const)
      expect(watchValue(k, { ...q, last: null })).toBeNull()
  })
  it('keeps missing and wrong symbols last while preserving tied values in list order', () => {
    const quotes = new Map([
      ['NVDA', q],
      ['AMD', { ...q, symbol: 'AMD', last: 96 }],
      ['SPY', { ...q, symbol: 'SPY' }],
      ['META', q],
    ])
    const symbols = ['META', 'NVDA', 'AMD', 'SPY', 'QQQ']
    expect(sortedSymbols(symbols, { key: 'location', direction: 1 }, quotes)).toEqual([
      'AMD',
      'NVDA',
      'SPY',
      'META',
      'QQQ',
    ])
    expect(sortedSymbols(symbols, { key: 'location', direction: -1 }, quotes)).toEqual([
      'NVDA',
      'SPY',
      'AMD',
      'META',
      'QQQ',
    ])
  })
  it('rejects invalid, duplicate and reserved names and strips quote or formula payloads', () => {
    const good = { name: 'My set', columns: ['gap', 'mark'] }
    const dirty = { ...good, account: 'internal', values: [1, 2], script: 'hidden' }
    expect(
      readColumnSets([
        null,
        {},
        dirty,
        { ...good, name: 'my SET' },
        { ...good, name: 'Standard' },
        { ...good, name: '\u0000broken' },
        ...[[1], ['last'], ['bid', 'bid'], ['custom', 'last'], quoteFields, ['__proto__', 'last']].map(
          (columns, i) => ({ name: 'bad' + i, columns }),
        ),
      ]),
    ).toEqual([good])
    expect(
      readColumnSets(Array.from({ length: 50 }, (_, i) => ({ ...good, name: 'Set ' + i }))),
    ).toHaveLength(maxColumnSets)
    expect(
      readQuoteLayout({ ...dirty, view: 'Compact', sort: 'custom', ascending: true }, false),
    ).toEqual({ columns: good.columns, view: 'Compact', sort: 'gap', ascending: false })
  })
  it('supports one table and three alternate views and avoids persisting script results', () => {
    expect(readQuoteLayout(null, true).view).toBe('Cards')
    expect(readQuoteLayout(null, false).view).toBe('Table')
    expect(readQuoteLayout({ columns: ['change', 'change'], view: 'fake' }, false).columns).toEqual(
      defaults[0].columns,
    )
    expect(readQuoteLayout({ columns: ['last', 'gap'], sort: 'fromOpen' }, false).sort).toBe('last')
    expect(
      readQuoteLayout({ columns: ['last', 'gap'], sort: 'gap', ascending: true }, false).ascending,
    ).toBe(true)
    expect(reordered(['gap', 'spread', 'high'], 1, 0)).toEqual(['spread', 'gap', 'high'])
    expect(reordered(['gap', 'spread'], 1, 2)).toEqual(['gap', 'spread'])
  })
})
