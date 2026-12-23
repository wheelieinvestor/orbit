import { describe, it, expect } from 'vitest'
import {
  cities,
  currencies,
  convention,
  conventionalRate,
  rate,
  pairs,
  parseMap,
  spotTemplate,
  parseRates,
  ratesTemplate,
  example,
  demoRates,
  exportRates,
  units,
  cash,
  localTime,
  limitBytes,
} from '../src/fx/model.ts'
const now = Date.parse(example.asOf)
describe('synchronized currency map', () => {
  it('covers seven other currencies per quote and 28 conventional pairs, including reciprocals and crosses', () => {
    expect(new Set(pairs).size).toBe(28)
    expect(parseMap(spotTemplate, now)).toEqual(example)
    for (const a of currencies) {
      expect(localTime(a, example.asOf)).toContain(cities[a][0])
      for (const b of currencies) {
        if (a === b) continue
        const direct = rate(example, a, b)
        const reverse = rate(example, b, a)
        expect(direct.current * reverse.current).toBeCloseTo(1, 12)
        expect((1 + direct.percent / 100) * (1 + reverse.percent / 100)).toBeCloseTo(1, 12)
        expect(direct.current * example.current[b]).toBeCloseTo(example.current[a], 12)
        expect(direct.pair).toBe(convention(b, a))
        expect(pairs).toContain(direct.pair)
      }
    }
    const cad = rate(example, 'CAD', 'USD')
    expect(cad.percent).toBeLessThan(0)
    expect(cad.pair).toBe('USD/CAD')
    expect(conventionalRate(example, cad.pair).change).toBeGreaterThan(0)
  })
  it('allows a genuine unchanged reference, including UTC leap days and local DST', () => {
    const same = spotTemplate
      .replaceAll(example.asOf, '2024-02-29T09:00:00Z')
      .replaceAll(example.reference, '2024-02-29T06:00:00Z')
      .replace('1.08532', '1.08121')
    expect(rate(parseMap(same, now), 'EUR', 'USD').percent).toBe(0)
    expect(localTime('USD', '2026-03-08T07:15:00Z')).toContain('03:15')
  })
  it('rejects stale combinations, future observations, invalid dates, nonpositive rates and disguised text', () => {
    const parts = spotTemplate.trim().split('\r\n')
    for (const raw of [
      spotTemplate.replace(example.asOf, '2026-12-17T20:41:59Z'),
      spotTemplate.replaceAll(example.reference, example.asOf),
      spotTemplate.replaceAll(example.asOf, '2025-02-29T09:00:00Z'),
      spotTemplate.replace('EUR', 'USD'),
      spotTemplate.replace('GBP', '__proto__'),
      parts.slice(0, -1).join('\n'),
      spotTemplate.replace('USD,1,1', 'USD,2,2'),
      'x'.repeat(limitBytes + 1),
      ...['0', '1e9', '=2+1', '-1', 'NaN', 'Infinity', '1.12,3', ''].map((s) =>
        spotTemplate.replace('1.08532', s),
      ),
    ])
      expect(() => parseMap(raw, now)).toThrow()
    expect(() => parseMap(spotTemplate, now - 1)).toThrow()
  })
})
describe('local USD financing schedules', () => {
  it('scales both signs exactly, including sub-cent money and zero', () => {
    expect(cash('-0.0000000001', 3)).toBe('-0.0000000003')
    expect(cash('0.00006129', 100000)).toBe('6.129')
    expect(cash('-0.00000', 1)).toBe('0.00')
    expect(cash('-0.0000125', 40000)).toBe('-0.50')
    expect(cash('99.9999999999', 10000000)).toBe('999999999.999')
    expect(units('10000000')).toBe(10000000)
    for (const text of ['0', '-1', '1.1', '1e3', '', '10000001']) expect(units(text)).toBeNull()
    for (const val of [0, -1, NaN, 3.5, 10000001]) expect(() => cash('0.1', val)).toThrow()
  })
  it('keeps schedule dates separate and rejects repeated rows, unknown pairs, formulas and malformed numbers', () => {
    expect(parseRates(ratesTemplate)).toEqual(demoRates)
    const [head, first] = ratesTemplate.split('\r\n')
    for (const row of [
      first + '\n' + first,
      '2026-02-29,EUR/USD,1,2,3',
      '2026-02-28,USD/USD,1,2,3',
      '2026-02-28,USD/EUR,1,2,3',
      '2026-02-28,EUR/USD,0,2,3',
      ...['1E2', '=1', '-1+2', '@q', 'NaN', '0.12345678901', '-1\t+2', '1\rZ'].map(
        (r) => '2026-02-28,EUR/USD,1,-0.123,' + r,
      ),
    ])
      expect(() => parseRates(head + '\n' + row)).toThrow()
    const [row] = parseRates(head + '\n2026-02-28,EUR/USD,1,-0.123,0')
    expect(exportRates([row], 100, 'File')).toContain(
      '2026-02-28,EUR/USD,1,-0.123,0,100,-12.30,0.00,File',
    )
  })
})
