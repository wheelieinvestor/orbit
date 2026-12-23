import { describe, it, expect } from 'vitest'
import { emptyQuery, initialSort, parseScans, stockLimit, type Saved } from '../src/discovery/market.ts'
import { scanChanges } from '../src/discovery/scanChanges.ts'
import {
  comparisons,
  defaultStudy,
  readSavedStudy,
  studyEditor,
  studyNames,
  studyPlan,
  studySettings,
  type StudyConfig,
} from '../src/discovery/stockStudySettings.ts'
import {
  scanLibrary,
  addScan,
  cleanScan,
  parseSharedScan,
  conflictFor,
  type ScanTransfer,
} from '../src/transfers/scans.ts'
import { encode, parseItem } from '../src/transfers/catalog.ts'
import { demoQuote, DEMO_TIME } from '../src/fixtures/demo.ts'

const built = studySettings(defaultStudy)
const privateCode = 'plot privateRule = close > Average(high, 12);'
const custom = studySettings({
  ...defaultStudy,
  kind: 'custom',
  interval: '5m',
  session: 'extended',
  comparison: 'nonzero',
  code: privateCode,
})
const quote = { name: 'Stock', query: { ...emptyQuery, search: 'NVDA' }, sort: initialSort }
const local = { ...quote, name: 'Local', study: custom }
const portable: ScanTransfer = { ...quote, tool: 'Stock Hacker' }
const key = 'current.v1.scans.demo'
function desk(saved: unknown[]) {
  const rows = new Map([
    [key, JSON.stringify({ query: emptyQuery, sort: initialSort, manual: 'Local', saved })],
  ])
  return {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, text: string) => rows.set(key, text),
  }
}

describe('named Stock Hacker manual studies', () => {
  it('round-trips every supported indicator and comparison with the same evaluated plan', () => {
    for (const kind of Object.keys(studyNames) as StudyConfig['kind'][]) {
      for (const comparison of Object.keys(comparisons) as StudyConfig['comparison'][]) {
        const config: StudyConfig = {
          ...defaultStudy,
          kind,
          comparison,
          interval: '15m',
          session: 'extended',
          threshold: '-0.125',
          code: privateCode,
        }
        const settings = studySettings(config)
        const data = readSavedStudy(JSON.parse(JSON.stringify(settings)))
        expect(data).toEqual(settings)
        expect(studyPlan(studyEditor(data!))).toEqual(studyPlan(config))
        if (kind !== 'custom') expect(JSON.stringify(settings)).not.toContain('privateRule')
        if (comparison === 'nonzero') expect(settings).not.toHaveProperty('threshold')
      }
    }
  })
  it('rejects missing or invalid studies as whole scans instead of dropping criteria', () => {
    for (const study of [
      undefined,
      null,
      [],
      0,
      {},
      { ...built, kind: '__proto__' },
      { ...built, comparison: 'prototype' },
      { ...built, threshold: 0 },
      { ...built, length: 1 },
      { ...built, threshold: '1e4' },
      { ...built, threshold: '1'.repeat(23) },
      { ...built, session: 'extended' },
      { ...built, interval: '2h' },
      { ...built, code: privateCode },
      { ...built, extra: 1 },
      { ...built, length: '251' },
      { ...custom, code: undefined },
      { ...custom, code: 'plot a = 1; plot b = 2;' },
      { ...custom, code: 'plot a = close; enter = yes;' },
      { ...custom, code: 'plot a = close;'.padStart(4001) },
      Object.fromEntries(Object.entries(custom).filter(([k]) => k !== 'interval')),
      Object.fromEntries(Object.entries(built).filter(([k]) => k !== 'threshold')),
    ]) {
      expect(readSavedStudy(study)).toBeNull()
      const result = parseScans({ saved: [quote, { ...local, study }], manual: 'Local' })
      expect(result.saved).toEqual([quote])
      expect(result.manual).toBe('')
    }
    expect(parseScans({ saved: [{ ...local, sort: { key: 'typo', asc: true } }] }).saved).toEqual([])
    for (const field of ['rules', 'intersect', 'exclude', 'ratioDate']) {
      const query = Object.fromEntries(Object.entries(quote.query).filter(([key]) => key !== field))
      expect(parseScans({ saved: [{ ...local, query }] }).saved).toEqual([])
    }
    expect(parseScans({ manual: quote.name, saved: [quote] }).saved).toEqual([])
    expect(
      parseScans({ saved: [{ ...quote, query: { ...quote.query, study: custom } }] }).saved,
    ).toEqual([])
  })
  it('preserves old definitions, reserves one slot and disables alerts in storage and comparisons', () => {
    const rule = { field: 'volume', min: '1', max: '', group: 'All' }
    const valid = {
      ...local,
      query: { ...quote.query, priceMin: '2', rules: Array(stockLimit - 2).fill(rule) },
    }
    const tooMany = { ...valid, name: 'Excess', query: { ...valid.query, pctMin: '2' } }
    const saved = parseScans({
      query: emptyQuery,
      saved: [{ ...quote, alert: 'Added' }, { ...valid, alert: 'Both' }, tooMany],
      manual: 'Local',
    })
    expect(saved.manual).toBe('Local')
    expect(saved.query).toEqual(valid.query)
    expect(saved.saved).toEqual([{ ...quote, alert: 'Added' }, valid])
    const forged: Saved = { ...local, alert: 'Both' }
    const feed = {
      quotes: new Map([['NVDA', demoQuote('NVDA')!]]),
      asOf: DEMO_TIME,
      universe: ['NVDA'],
      lists: [],
    }
    expect(scanChanges(new Map(), [forged], feed).next.size).toBe(0)
    expect(scanChanges(new Map(), [{ ...quote, alert: 'Both' }], feed).next.size).toBe(1)
  })
  it('keeps studies out of transfer and history without losing local scans or accepting collisions', () => {
    const store = desk([local])
    const library = scanLibrary('demo', store)
    expect(library).toMatchObject({ manual: ['Local'], scans: [], errors: [] })
    expect(JSON.stringify(library)).not.toContain('privateRule')
    const conflict = { ...portable, name: 'local' }
    expect(conflictFor(conflict, [], library.scans, library.manual)).toContain('name')
    expect(addScan('demo', conflict, [], store)).toContain('name')
    expect(addScan('demo', portable, [], store)).toBe('')
    expect(JSON.parse(store.getItem(key)!)).toMatchObject({ manual: 'Local', saved: [local, quote] })
    expect(scanLibrary('demo', store).scans).toEqual([portable])
    const full = desk(Array.from({ length: 24 }, (_, i) => ({ ...local, name: 'Local' + i })))
    expect(addScan('demo', portable, [], full)).toContain('room')
    const forged = { ...portable, study: custom }
    expect(() => cleanScan(forged)).toThrow()
    expect(() => parseSharedScan(forged)).toThrow()
    expect(() => encode({ kind: 'Saved scan', data: forged })).toThrow()
    expect(() => parseItem(JSON.stringify({ format: 'orbit.scan', version: 1, scan: forged }))).toThrow()
    const bad = desk([{ ...local, study: { ...custom, session: 'unknown' } }])
    const raw = bad.getItem(key)
    expect(scanLibrary('demo', bad).errors).toEqual(['Stock Hacker'])
    expect(addScan('demo', portable, [], bad)).toContain('Unable')
    expect(bad.getItem(key)).toBe(raw)
  })
})
