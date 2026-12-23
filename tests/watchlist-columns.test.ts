import { describe, expect, it } from 'vitest'
import type { Quote } from '../shared/model.ts'
import { parseWorkspace, readColumns, watchFields, type WatchField } from '../src/lib/store.ts'
import { columnPatch, sortedSymbols, watchLabel, watchText, watchValue } from '../src/lib/watchlists.ts'

function quote(symbol: string, patch: Partial<Quote> = {}): Quote {
  return {
    symbol,
    last: 102,
    previousClose: 100,
    volume: 1234567,
    bid: 101.5,
    ask: 102.5,
    bidTime: null,
    askTime: null,
    lastTime: null,
    bidSize: null,
    askSize: null,
    ...patch,
  }
}

describe('watchlist columns', () => {
  it('defaults to Last and Chg %, restoring only distinct, known pairs', () => {
    for (const invalid of [
      null,
      [],
      ['bid'],
      ['bid', 'bid'],
      ['bid', 'margin'],
      ['ask', 'bid', 'last'],
      ['last', null],
    ]) {
      expect(readColumns(invalid)).toEqual(['last', 'change'])
    }
    for (const left of watchFields)
      for (const right of watchFields) {
        if (left === right) continue
        const w = parseWorkspace({ columns: [left, right], sort: { key: right, direction: -1 } })
        expect(w.columns).toEqual([left, right])
        expect(w.sort).toEqual({ key: right, direction: -1 })
      }
  })

  it('keeps sorting through a swap and removes a hidden sort on apply or restore', () => {
    const byBid = { key: 'bid', direction: -1 } as const
    expect(columnPatch(['ask', 'bid'], byBid).sort).toEqual(byBid)
    expect(columnPatch(['last', 'change'], byBid).sort).toEqual({ key: 'manual', direction: 1 })
    expect(parseWorkspace({ columns: ['net', 'volume'], sort: byBid }).sort.key).toBe('manual')
    const alphabetic = { key: 'symbol', direction: 1 } as const
    expect(columnPatch(['net', 'mark'], alphabetic).sort).toEqual(alphabetic)
  })

  it('shows signed day moves relative to the previous close and preserves sub-cent precision', () => {
    const q = quote('XYZ', { last: 1.2345, previousClose: 1.2346, bid: 1.2345, ask: 1.2346 })
    const text = (field: WatchField) => watchText(field, watchValue(field, q))
    expect(text('last')).toBe('1.2345')
    expect(text('net')).toBe('−0.0001')
    expect(text('change')).toBe('−0.01%')
    expect(text('volume')).toBe('1.23M')
    expect(text('bid')).toBe('1.2345')
    expect(text('ask')).toBe('1.2346')
    expect(text('mark')).toBe('1.23455')
    expect(text('spread')).toBe('0.0001')
    expect(watchText('net', 2)).toBe('+2.00')
    expect(watchText('change', 2)).toBe('+2.00%')
  })

  it('uses a completed close for the day move and never reconstructs sides from it', () => {
    const q = quote('XYZ', { closeDate: '2026-12-18', last: 95 })
    expect(watchLabel('last', true)).toBe('Close')
    expect(watchLabel('last', false)).toBe('Last')
    expect(watchValue('last', q)).toBe(95)
    expect(watchValue('net', q)).toBe(-5)
    expect(watchValue('change', q)).toBe(-5)
    for (const field of ['bid', 'ask', 'spread', 'mark'] as const)
      expect(watchValue(field, q)).toBeNull()
  })

  it('keeps available sides, excludes crossed or incomplete midpoints and accepts a locked market', () => {
    for (const patch of [
      { ask: null },
      { bid: 0 },
      { ask: -1 },
      { bid: 103 },
      { ask: NaN },
      { bid: Infinity },
    ]) {
      const q = quote('XYZ', patch)
      expect(watchValue('mark', q)).toBeNull()
      expect(watchValue('spread', q)).toBeNull()
    }
    expect(watchValue('ask', quote('XYZ', { bid: null }))).toBe(102.5)
    const locked = quote('XYZ', { bid: 102.5 })
    expect(watchValue('spread', locked)).toBe(0)
    expect(watchValue('mark', locked)).toBe(102.5)
  })

  it('distinguishes zero volume and net from unavailable prices or volume', () => {
    expect(watchText('volume', watchValue('volume', quote('XYZ', { volume: 0 })))).toBe('0')
    expect(watchValue('volume', quote('XYZ', { volume: -1 }))).toBeNull()
    expect(watchValue('net', quote('XYZ', { last: 100 }))).toBe(0)
    for (const patch of [{ last: 0 }, { last: NaN }, { previousClose: 0 }, { previousClose: null }]) {
      expect(watchValue('change', quote('XYZ', patch))).toBeNull()
      expect(watchValue('net', quote('XYZ', patch))).toBeNull()
    }
    for (const field of watchFields) expect(watchText(field, watchValue(field, undefined))).toBe('—')
  })

  it.each(watchFields)(
    'sorts %s numerically, preserving ties and putting missing or mismatched data last both ways',
    (key) => {
      const symbols = ['UNPRICED', 'HIGH', 'LOW', 'MISMATCH', 'TIE']
      const low = quote('LOW', { last: 77, previousClose: 78, volume: 0, bid: 76, ask: 76.1 })
      const quotes = new Map([
        ['LOW', low],
        ['TIE', { ...low, symbol: 'TIE' }],
        ['HIGH', quote('HIGH')],
        ['MISMATCH', quote('OTHER')],
      ])
      expect(sortedSymbols(symbols, { key, direction: 1 }, quotes)).toEqual([
        'LOW',
        'TIE',
        'HIGH',
        'UNPRICED',
        'MISMATCH',
      ])
      expect(sortedSymbols(symbols, { key, direction: -1 }, quotes)).toEqual([
        'HIGH',
        'LOW',
        'TIE',
        'UNPRICED',
        'MISMATCH',
      ])
      expect(sortedSymbols(symbols, { key: 'manual', direction: 1 }, quotes)).toEqual([
        'UNPRICED',
        'HIGH',
        'LOW',
        'MISMATCH',
        'TIE',
      ])
    },
  )
})
