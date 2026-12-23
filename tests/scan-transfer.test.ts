import { it, expect, describe } from 'vitest'
import { emptyQuery, initialSort, parseScans } from '../src/discovery/market.ts'
import { emptySearch, defaultOrder } from '../src/desktop/derivativeScan.ts'
import { encode, parseItem, parseHistory } from '../src/transfers/catalog.ts'
import {
  addScan,
  conflictFor,
  cleanScan,
  listRefs,
  parseSharedScan,
  remapScan,
  scanLibrary,
} from '../src/transfers/scans.ts'

const lists = [{ name: 'Leaders', symbols: ['AAPL', 'NVDA'] }]
const stock = {
  tool: 'Stock Hacker',
  name: 'Movers',
  query: {
    ...emptyQuery,
    scope: 'Leaders',
    pctMin: '3',
    rules: [{ group: 'All', field: 'mark', min: '1.5', max: '' }],
  },
  sort: initialSort,
} as const
const option = {
  tool: 'Option Hacker',
  name: 'Volume',
  setup: {
    family: 'Single',
    steps: 1,
    body: 2,
    minDte: '0',
    maxDte: '60',
    scope: 'custom',
    custom: 'NVDA, DIA',
    date: '',
    selection: '1',
    filter: { ...emptySearch, rules: [{ group: 'All', field: 'delta', min: '-0.5', max: '0.2' }] },
    sort: defaultOrder,
  },
}
const spread = {
  ...option,
  tool: 'Spread Hacker',
  setup: { ...option.setup, scope: 'list:Leaders', custom: '', family: 'Calendar' },
}
const wrap = (scan: unknown) => ({ version: 1, format: 'orbit.scan', scan })
function storage() {
  const rows = new Map<string, string>()
  return {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, text: string) => {
      rows.set(key, text)
    },
    rows,
  }
}
describe('Portable searches', () => {
  it.each([stock, option, spread])(
    'round trips $tool with no raw account, results or alerts',
    (input) => {
      const data = cleanScan(input)
      const withPrivateFields = { ...data, alert: 'Both', results: ['untrusted'] }
      const text = encode({
        kind: 'Saved scan',
        data: withPrivateFields,
      })
      expect(JSON.parse(text)).toEqual(wrap(input))
      const parsed = parseItem(text)
      expect(parsed).toEqual({ kind: 'Saved scan', data })
      expect(parseHistory([{ id: 'scan', action: 'Imported', at: 1, text }], 2)[0].item).toEqual(parsed)
      expect(parseSharedScan(Object.fromEntries(Object.entries(input).reverse()))).toEqual(data)
    },
  )
  it('rejects extra, ambiguous, inaccessible and malformed settings, including nested fields', () => {
    for (const raw of [
      null,
      { ...stock, tool: 'Unknown' },
      { ...stock, name: '⏵\u202EAA' },
      { ...stock, name: 'a'.repeat(37) },
      { ...stock, alert: 'Added' },
      { ...stock, orders: [] },
      { ...stock, query: { ...stock.query, search: 'a\n' } },
      { ...stock, query: { ...stock.query, rules: [{ ...stock.query.rules[0], script: 'close' }] } },
      { ...stock, query: { ...stock.query, pctMin: '5', pctMax: '4' } },
      { ...stock, query: { ...stock.query, rules: [{ ...stock.query.rules[0], field: 'sizzle' }] } },
      { ...stock, sort: { asc: true, key: 'unknown' } },
      { ...stock, query: { ...stock.query, ratioDate: '2026-02-30' } },
      { ...spread, tool: 'Option Hacker' },
      { ...option, setup: { ...option.setup, custom: 'NVDA,, NVDA' } },
      { ...spread, setup: { ...spread.setup, filter: { ...spread.setup.filter, orders: [] } } },
      {
        ...option,
        setup: { ...option.setup, filter: { ...option.setup.filter, limits: { __bad: '1' } } },
      },
      { ...option, setup: { ...option.setup, filter: { ...option.setup.filter, text: '\u0000' } } },
      { ...option, setup: { ...option.setup, steps: -1 } },
      { ...stock, query: { ...stock.query, rules: Array(25).fill(stock.query.rules[0]) } },
      { ...option, setup: { ...option.setup, sort: { ...defaultOrder, account: 'ignore' } } },
    ])
      expect(() => parseItem(JSON.stringify(wrap(raw)))).toThrow()
    expect(() => parseItem(JSON.stringify({ ...wrap(stock), leak: 'account' }))).toThrow()
  })
  it('only adds settings after remapping local list references and obeys the chain budget', () => {
    const data = cleanScan({ ...stock, query: { ...stock.query, intersect: 'Favs', exclude: 'Other' } })
    expect(listRefs(data)).toEqual(['Leaders', 'Favs', 'Other'])
    expect(conflictFor(data, lists, [])).toContain('watchlist')
    expect(listRefs(remapScan(data, 'X', new Map([['Favs', 'APAC']])))).toEqual([
      'Leaders',
      'APAC',
      'Other',
    ])
    const s = remapScan(cleanScan(spread), 'V', new Map([['Leaders', 'Large']]))
    expect(listRefs(s)).toEqual(['Large'])
    expect(conflictFor(s, [{ name: 'Large', symbols: Array(26).fill('AAPL') }], [])).toContain(
      '50 chains',
    )
  })
  it('keeps the open query, checks latest names and rejects duplicate filters and full libraries', () => {
    const db = storage(),
      key = 'current.v1.scans.demo'
    const incoming = cleanScan(stock)
    const active = { ...parseScans(null), query: { ...emptyQuery, search: 'QQQ' } }
    db.setItem(key, JSON.stringify(active))
    expect(addScan('demo', incoming, lists, db)).toBe('')
    const saved = db.getItem(key)!
    expect(JSON.parse(saved)).toEqual({
      ...active,
      saved: [{ name: stock.name, query: stock.query, sort: stock.sort }],
    })
    expect(addScan('demo', { ...incoming, name: 'movers' }, lists, db)).toContain('name')
    expect(addScan('demo', { ...incoming, name: 'Next' }, lists, db)).toContain('settings')
    expect(db.getItem(key)).toEqual(saved)
    expect(scanLibrary('aries', db).scans).toEqual([])
    expect(conflictFor(incoming, lists, Array(24).fill(incoming))).toContain('room')
    for (const def of [option, spread]) expect(addScan('demo', cleanScan(def), lists, db)).toBe('')
    expect(scanLibrary('demo', db).scans).toEqual([stock, option, spread])
  })
  it('fails closed on inaccessible or damaged libraries, invalid imports and storage rejection', () => {
    const db = storage(),
      v = cleanScan(stock),
      key = 'current.v1.scans.demo'
    for (const text of ['{', 'null', '{}', '[]', '{"saved":[{}]}']) {
      db.setItem(key, text)
      expect(scanLibrary('demo', db).errors).toEqual(['Stock Hacker'])
      expect(addScan('demo', v, lists, db)).toContain('Unable to read')
      expect(db.getItem(key)).toBe(text)
    }
    const fail = () => {
      throw Error('storage unavailable')
    }
    expect(addScan('demo', v, lists, { getItem: fail, setItem: fail })).toContain('Unable')
    expect(addScan('demo', v, lists, { getItem: () => null, setItem: fail })).toContain('Could not save')
    const clean = storage()
    expect(addScan('demo', { ...v, name: ' bad' }, lists, clean)).not.toBe('')
    expect(clean.rows.size).toBe(0)
  })
})
