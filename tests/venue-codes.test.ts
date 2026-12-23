import { expect, it } from 'vitest'
import { venueMatches } from '../src/guide/venueCodes.ts'

it('keeps desktop labels, market center and OPRA meanings separate', () => {
  expect(venueMatches('Stocks', ' n ')).toEqual([{ code: 'N', display: 'NYSE Arca', feed: 'NYSE' }])
  expect(venueMatches('Options', 'n')).toEqual([{ code: 'N', display: 'NYSE Arca', feed: 'NYSE Arca' }])
  expect(venueMatches('Stocks', 'P')).toEqual([{ code: 'P', display: undefined, feed: 'NYSE Arca' }])
  expect(venueMatches('Options', 'P')).toEqual([{ code: 'P', display: 'PSE', feed: 'MIAX Pearl' }])
  expect(venueMatches('Options', 'EDGX').map((r) => r.code)).toEqual(['E', 'K'])
  expect(venueMatches('Stocks', 'arca').map((r) => r.code)).toEqual(['N', 'P'])
})
it('leaves unknown codes unmapped, never evaluates input, and keys rows by exact letters', () => {
  for (const group of ['Stocks', 'Options'] as const) {
    for (const q of ['0', 'R', 'NYSEX', '.*', '__proto__'])
      expect(venueMatches(group, q)).toHaveLength(0)
    const list = venueMatches(group, '')
    expect(new Set(list.map((r) => r.code)).size).toBe(list.length)
    expect(list.filter((r) => r.display)).toHaveLength(group === 'Stocks' ? 19 : 17)
    expect(list.filter((r) => r.feed)).toHaveLength(group === 'Stocks' ? 22 : 21)
  }
})
