import { describe, expect, it } from 'vitest'
import {
  economicFileBytes,
  findSeries,
  mergeEconomicSeries,
  parseEconomicCsv,
} from '../src/desktop/economicLibrary.ts'
import { defaultFormat, exportStudy, studySeries, type Format } from '../src/desktop/economicStudy.ts'

const pair = parseEconomicCsv(
  [
    'observation_date,ONE|Series one|%|Rates,TWO|Series two|USD|Amounts',
    '2023-01-01,3,4',
    '2024-01-01,4,.',
    '2024-01-31,6,10',
    '2024-02-01,0,20',
    '2024-02-29,8,',
    '2024-04-01,12,40',
  ].join('\r\n'),
)
const [one, two] = pair
const study = (format: Partial<Format>) => studySeries(one, two, { ...defaultFormat, ...format })
const primary = (format: Partial<Format>) => study(format).rows.map((r) => r.primary?.result)

describe('reviewable CSV series', () => {
  it('handles ordinary wide files, optional metadata, BOM, quoted commas and missing or signed numbers', () => {
    const data = parseEconomicCsv(
      '\uFEFFDATE,"A|A, ""B""|Index|Data",code:fred\r\n2024-02-29,.,+2.5e-2\r\n2024-01-01,-.2,NA\r\n',
    )
    expect(data[0]).toMatchObject({
      id: 'A',
      name: 'A, "B"',
      unit: 'Index',
      category: 'Data',
      rows: [{ value: -0.2 }, { value: null }],
    })
    expect(data[1]).toMatchObject({ id: 'CODE:FRED', rows: [{ value: null }, { value: 0.025 }] })
    expect(findSeries(data, 'index b', 'Data')).toEqual([data[0]])
    expect(findSeries(data, 'index', 'Other')).toEqual([])
    expect(findSeries(data, 'code:fred', '')).toEqual([data[1]])
    expect(parseEconomicCsv('date,X\n2024-01-01,0')[0].rows[0].value).toBe(0)
  })
  it('rejects a malformed file before any column can be merged', () => {
    for (const bad of [
      '',
      'date',
      'date,One,one\n2023-01-01,1,2',
      'date,date\n2024-01-01,1',
      'date,=SUM(1)\n2023-01-01,1',
      'date,x|@formula\n2023-01-01,2',
      'date,X\n2024-01-01,1,2',
      'date,X\n2024-01-01,1\n2024-01-01,2',
      'date,X\n2023-02-29,1',
      'date,X\n1901-12-31,1',
      'date,X\n2023-01-01,"1',
      'date,X\n2023-01-01,NA',
      'date,X\n2023-01-01,2\nnot-a-date,1',
      ...[
        '=2+2',
        'Infinity',
        '0x30',
        '1e309',
        '1e-999',
        '1.123456789123456',
        'abc',
        '-2+30',
        '<script>',
      ].map((n) => 'date,X\n2023-01-01,' + n),
      'x'.repeat(economicFileBytes + 1),
      'date,X\n' + '2024-01-01,1\n'.repeat(25001),
    ])
      expect(() => parseEconomicCsv(bad)).toThrow()
  })
  it('keeps the original library on collisions, bad labels or excessive size', () => {
    const before = structuredClone(pair)
    const newer = { ...one, name: 'New', rows: one.rows.slice(-1) }
    expect(() => mergeEconomicSeries(pair, [newer], false)).toThrow(/Confirm/)
    expect(mergeEconomicSeries(pair, [newer], true)).toEqual([newer, two])
    expect(() => mergeEconomicSeries(pair, [{ ...newer, unit: '=A1' }], true)).toThrow()
    expect(() =>
      mergeEconomicSeries(
        pair,
        Array.from({ length: 24 }, (_, i) => ({ ...one, id: 'N' + i })),
        false,
      ),
    ).toThrow()
    expect(pair).toEqual(before)
  })
})

describe('local economic studies', () => {
  it('aggregates only reported values, distinguishes missing endpoints and preserves exact zero', () => {
    const monthly = { period: 'Monthly' } as const
    const avg = study(monthly)
    expect(avg.rows.map((r) => r.primary?.value)).toEqual([3, 5, 4, 12])
    expect(avg.rows[2].secondary).toMatchObject({ count: 1, missing: 1, value: 20 })
    expect(primary({ ...monthly, method: 'Sum' })).toEqual([3, 10, 8, 12])
    const last = study({ ...monthly, method: 'End of period' })
    expect(last.rows[2].secondary?.value).toBeNull()
    expect(last.rows[2].primary?.value).toBe(8)
    expect(primary({ period: 'Quarterly', method: 'Sum' })).toEqual([3, 18, 12])
    expect(study({ period: 'Annual', method: 'Sum' }).rows.map((r) => r.primary?.value)).toEqual([3, 30])
    expect(study({ period: 'Annual' }).rows[1].label).toBe('2024')
  })
  it('matches yearly changes exactly, does not skip blank rows or borrow an absent calendar period', () => {
    expect(primary({ transform: 'Change from year ago' })).toEqual([null, 1, null, null, null, null])
    expect(primary({ transform: 'Change' })).toEqual([null, 1, 2, -6, 8, 4])
    expect(primary({ period: 'Monthly', transform: 'Change' })).toEqual([null, null, -1, null])
    expect(study({ transform: 'Change' }).rows[2].secondary?.result).toBeNull()
    expect(study({ transform: 'Change' }).unitA).toBe('percentage points')
    expect(study({ transform: 'Percent change' }).rows[4].primary?.result).toBeNull()
    expect(study({ transform: 'Percent from year ago' }).rows[1].primary?.result).toBeCloseTo(100 / 3)
    const [leap] = parseEconomicCsv('date,A\n2023-02-28,2\n2024-02-29,3')
    expect(
      studySeries(leap, undefined, { ...defaultFormat, transform: 'Change from year ago' }).hasA,
    ).toBe(false)
    expect(studySeries(leap, undefined, { ...defaultFormat, range: '1Y' }).from).toBe('2023-02-28')
  })
  it('uses explicit cadence, avoids division by zero, logarithms of nonpositive values and overflow', () => {
    const [a] = parseEconomicCsv(
      'date,A\n2023-01-01,10\n2023-02-01,11\n2023-03-01,-1\n2023-04-01,0\n2023-05-01,1e-12\n2023-06-01,1e15',
    )
    const values = (transform: Format['transform']) =>
      studySeries(a, undefined, { ...defaultFormat, period: 'Monthly', transform }).rows.map(
        (r) => r.primary?.result,
      )
    expect(values('Log change')[1]).toBeCloseTo(100 * Math.log(1.1))
    expect(values('Annualized log change')[1]).toBeCloseTo(1200 * Math.log(1.1))
    expect(values('Annualized growth')[1]).toBeCloseTo(100 * (1.1 ** 12 - 1))
    expect(values('Annualized growth').slice(2)).toEqual([null, null, null, null])
    expect(values('Natural log').slice(2, 4)).toEqual([null, null])
    expect(() => study({ transform: 'Annualized growth' })).toThrow(/aggregation/)
  })
  it('compares exact dates or matching bins, preserves gaps and rebases at the first common positive pair', () => {
    const [a] = parseEconomicCsv('date,A\n2024-01-01,8\n2024-02-01,0\n2024-03-01,10\n2024-04-01,20')
    const [b] = parseEconomicCsv('date,B\n2024-01-31,5\n2024-02-01,2\n2024-03-01,30\n2024-04-01,15')
    const fmt = (f: Partial<Format>) => studySeries(a, b, { ...defaultFormat, ...f })
    expect(fmt({}).rows).toHaveLength(5)
    expect(fmt({}).together).toBe(false)
    expect(fmt({ alignment: 'Both reported' }).rows).toHaveLength(3)
    expect(fmt({ period: 'Monthly', alignment: 'Both reported' }).rows).toHaveLength(4)
    const rebased = fmt({ transform: 'Index to 100' })
    expect(rebased.base).toBe('2024-03-01')
    expect(rebased.rows.map((r) => r.primary?.result ?? null)).toEqual([null, null, null, 100, 200])
    expect(rebased.rows.at(-1)?.secondary?.result).toBe(50)
    expect(rebased.together).toBe(true)
    expect(study({ alignment: 'Both reported' }).rows[1].gap).toBe(true)
    expect(() => fmt({ transform: 'Index to 100', range: 'Custom', end: '2024-02-01' })).toThrow(
      /positive/,
    )
    expect(() => fmt({ alignment: 'Both reported', range: 'Custom', end: '2024-01-31' })).toThrow(
      /common/,
    )
  })
  it('clips both edges before aggregation, keeps earlier lag inputs and never reads a later observation into a period', () => {
    const custom = { range: 'Custom', start: '2024-01-15', end: '2024-02-02' } as const
    expect(primary({ ...custom, period: 'Monthly' })).toEqual([6, 0])
    expect(primary({ ...custom, period: 'Quarterly', method: 'Sum' })).toEqual([6])
    expect(primary({ ...custom, transform: 'Change' })).toEqual([2, -6])
    expect(primary({ ...custom, period: 'Monthly', transform: 'Change from year ago' })).toEqual([
      3,
      null,
    ])
    expect(() => study({ ...custom, start: '2024-02-30' })).toThrow(/dates/)
    expect(() => study({ ...custom, end: '2023-01-01' })).toThrow(/dates/)
    expect(() => study({ ...custom, start: '2026-01-01', end: '2026-02-01' })).toThrow(/reference/)
    expect(study({ range: '5Y' }).from).toBe('2019-04-01')
    expect(study({ range: '10Y' }).from).toBe('2014-04-01')
  })
  it('exports only visible transformed rows, protects spreadsheet text, omits private labels, and has no fallback values', () => {
    const s = study({
      range: 'Custom',
      start: '2024-01-31',
      end: '2024-02-29',
      alignment: 'Both reported',
    })
    const csv = exportStudy({ ...s, unitA: ' =SUM(1,2)"\n' })
    expect(csv.trimEnd().split('\r\n')).toHaveLength(3)
    expect(csv).toContain(`"' =SUM(1,2)"" "`)
    expect(csv).toContain('TWO,USD,10,2024-01-31')
    expect(csv).not.toContain('2024-02-29,ONE')
    expect(csv).not.toContain('Series one')
    expect(csv).not.toContain('2023-01-01')
    const lone = studySeries(one, undefined, {
      ...defaultFormat,
      range: 'Custom',
      end: '2023-01-01',
      transform: 'Change',
    })
    expect(exportStudy(lone)).toBe('')
    expect(exportStudy(study({}))).toContain('TWO,USD,,2024-01-01,0,1')
  })
})
