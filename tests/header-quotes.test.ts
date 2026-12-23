import { describe, it, expect } from 'vitest'
import { readHeader, headerProblem, reorderHeader, maxHeaderQuotes } from '../src/desktop/headerModel.ts'
import { benchmarks } from '../src/lib/store.ts'
describe('Header quotes', () => {
  it('keeps required defaults and validates stored names without guessing their intended symbol', () => {
    expect(readHeader({ symbols: [null, {}, 'NVDA?'] })).toEqual({
      symbols: benchmarks,
      change: 'both',
      sparks: true,
    })
    expect(
      readHeader({ symbols: ['IBM', 'IBM', 'BRK.B', null, 'T'], change: 'net', sparks: false }),
    ).toEqual({ symbols: ['IBM', 'BRK.B', 'T'], change: 'net', sparks: false })
    expect(readHeader({ symbols: Array.from({ length: 30 }, (_, i) => 'X' + i) }).symbols).toHaveLength(
      maxHeaderQuotes,
    )
    expect(headerProblem(['T'], 't')).toContain('ticker')
    expect(headerProblem(['T'], 'T')).toContain('already')
    expect(headerProblem(['T'], 'T', 'T')).toEqual('')
    expect(headerProblem(Array(maxHeaderQuotes).fill('X'), 'B')).toContain('Remove')
  })
  it('moves only existing symbols, preserves order and ignores external drops', () => {
    const list = ['A', 'B', 'C']
    expect(reorderHeader(list, 'A', 'C')).toEqual(['B', 'C', 'A'])
    expect(reorderHeader(list, 'B', 'A')).toEqual(['B', 'A', 'C'])
    expect(reorderHeader(list, 'C', 'Q')).toBe(list)
    expect(reorderHeader(list, 'Q', 'A')).toBe(list)
    expect(list).toEqual(['A', 'B', 'C'])
  })
})
