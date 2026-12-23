import { describe, expect, it } from 'vitest'
import { parseSnapshot } from '../src/discovery/fileScan.ts'
import { stockMetric } from '../src/discovery/stockMetrics.ts'
import { sizzleExample, sizzleDefaults } from '../src/discovery/sizzle.ts'
import { emptyQuery, parseScans, scan } from '../src/discovery/market.ts'

const at = Date.parse('2026-11-27T17:30:00Z') / 1000
const [headers, example] = sizzleExample.split('\n')
const withValues = (...values: (string | number)[]) =>
  headers + '\n' + [...example.split(',').slice(0, 5), ...values].join(',')
describe('Stock Hacker imported Sizzle Index', () => {
  it('uses the current total divided by the prior five-session mean and separate call and put denominators', () => {
    const [r] = parseSnapshot(withValues(500, 100, 100, 50, 400, 100, 200, 150, 100, 50, 200, 150), at)
    expect(r.optionWindow?.dates).toEqual([
      '2026-11-27',
      '2026-11-25',
      '2026-11-24',
      '2026-11-23',
      '2026-11-20',
      '2026-11-19',
    ])
    expect(stockMetric(r, 'sizzle')).toBe(2)
    expect(stockMetric(r, 'callSizzle')).toBe(2.5)
    expect(stockMetric(r, 'putSizzle')).toBe(1)
    expect(stockMetric(r, 'optionTotal')).toBe(600)
    expect(stockMetric(r, 'optionMean')).toBe(300)
    expect(stockMetric(r, 'snapshotCap')).toBe(80e6)
  })
  it('computes only known values, preserving true zeros while missing or zero denominators remain unavailable', () => {
    const [unknown] = parseSnapshot(withValues(1, 0, 1, 20, 1, 20, '', 20, 1, 20, 1, 20), at)
    expect(stockMetric(unknown, 'putSizzle')).toBe(0)
    expect(stockMetric(unknown, 'callSizzle')).toBeNull()
    expect(stockMetric(unknown, 'sizzle')).toBeNull()
    const [partial] = parseSnapshot(withValues('N/A', 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1), at)
    expect(stockMetric(partial, 'optionTotal')).toBeNull()
    expect(stockMetric(partial, 'optionMean')).toBe(1)
    const [zero] = parseSnapshot(withValues(10, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), at)
    expect(stockMetric(zero, 'callSizzle')).toBeNull()
    expect(stockMetric(zero, 'sizzle')).toBeNull()
    expect(stockMetric(zero, 'optionMean')).toBe(0)
  })
  it('enforces the template minima, keeps imported-only filters out of saved market scans and tolerates reordered fields', () => {
    const [a] = parseSnapshot(sizzleExample, at)
    const [b] = parseSnapshot(
      sizzleExample
        .split('\n')
        .map((s) => s.split(',').reverse().join(','))
        .join('\n'),
      at,
    )
    expect(a).toEqual(b)
    const rows = parseSnapshot(
      [
        headers,
        example.replace('EXAMPLE,20,200000,80000000', 'EDGE,5,100000,35000000'),
        example.replace('EXAMPLE,20', 'LOW,4.99'),
        example.replace('EXAMPLE,20,200000', 'QUIET,20,99999'),
        example.replace('EXAMPLE,20,200000,80000000', 'SMALL,20,200000,34999999'),
      ].join('\n'),
      at,
    )
    const { query, sort } = sizzleDefaults(emptyQuery)
    expect(scan(rows, query, sort).map((r) => r.symbol)).toEqual(['EDGE'])
    expect(parseScans({ saved: [{ name: 'Local only', query, sort }] }).saved).toEqual([])
  })
  it.each([
    sizzleExample.replaceAll('2026-11-25', '2026-11-26'),
    sizzleExample.replaceAll('2026-11-19', '2026-11-18'),
    sizzleExample.replaceAll('2026-11-19', '2026-11-20'),
    sizzleExample.replaceAll('2026-11-19', '2026-11-31'),
    sizzleExample.replaceAll('2026-11-19', '2026-11-30'),
    sizzleExample.replace('puts@', 'calls@'),
    sizzleExample.replace('puts@', 'other@'),
    sizzleExample.replace('optionsAsOf', 'asOf'),
    sizzleExample.replace('12:00:00', '08:00:00'),
    sizzleExample.replace('12:00:00', '12:31:00'),
    sizzleExample.replace('2026-11-27T', '2026-11-25T'),
    sizzleExample.replace(',300,', ',-5,'),
    sizzleExample.replace(',300,', ',1.25,'),
    sizzleExample.replace(',300,', ',9007199254740991,'),
    sizzleExample + '\n' + example.replace('EXAMPLE', 'OLD').replace('12:00:00', '11:59:59'),
    headers + ',lastTime\n' + example + ',2026-11-25T19:23:00Z',
  ])('rejects invalid, incomplete or unaligned windows #%#', (csv) =>
    expect(() => parseSnapshot(csv, at)).toThrow(/Line (1|2|3)/),
  )
})
