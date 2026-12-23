import { describe, expect, it } from 'vitest'
import {
  displayedColumns,
  parseResultColumns,
  type ResultScheme,
} from '../src/discovery/resultColumns.ts'
import { readChainSets } from '../src/options/chainLayout.ts'

describe('scanner layouts', () => {
  const scheme: ResultScheme<string> = {
    fields: ['bid', 'ask', 'last'],
    presets: [{ name: 'Standard', columns: ['last'] }],
    nameOf: (k) => k,
  }
  it('deduplicates sort and rule columns without reordering the chosen fields', () => {
    expect(
      displayedColumns(['last', 'ask'], ['bid', 'last', 'delta', 'bid', '__proto__'], scheme.fields),
    ).toEqual(['last', 'ask', 'bid'])
  })
  it('recovers from an invalid display independently of its named sets', () => {
    const saved = [{ name: 'Book', columns: ['bid', 'ask'] }]
    for (const columns of [null, [], ['volume'], ['last', 'bid', 'last'], ['toString'], ['ask', 42]]) {
      const input = {
        columns,
        saved: [
          { name: 'standard', columns: ['bid'] },
          { name: 'x', columns: ['loss'] },
          ...saved,
          { name: ' BOOK ', columns: ['ask'] },
        ],
      }
      expect(parseResultColumns(input, scheme)).toEqual({ columns: null, saved })
    }
    expect(parseResultColumns({ columns: ['last'] }, scheme)).toEqual({ columns: ['last'], saved: [] })
  })
  it('accepts six chain metrics and nine unique numbered links and rejects malformed imports', () => {
    const links = Array.from({ length: 9 }, (_, i) => 'send' + (i + 1))
    const full = { name: 'Full', columns: [...links, 'gamma', 'delta', 'theta', 'volume', 'vega', 'iv'] }
    const invalid = [
      ['send0'],
      ['send10'],
      [...full.columns, 'mid'],
      ['iv', 'iv'],
      ['bid'],
      ['ask'],
      ['toString'],
      ['vega', null],
    ]
    expect(
      readChainSets([
        full,
        ...invalid.map((columns, i) => ({ name: 'Bad' + i, columns })),
        { name: 'Greeks', columns: ['delta'] },
      ]),
    ).toEqual([full])
  })
})
