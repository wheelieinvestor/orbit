import { describe, it, expect } from 'vitest'
import type { Quote } from '../shared/model.ts'
import {
  coverage,
  emptyQuery,
  initialSort,
  observe,
  parseScans,
  scan,
  canEvaluate,
  filterError,
  type Query,
  type Saved,
} from '../src/discovery/market.ts'
import { decimalInput, distribution, meets, parseRules, type Rule } from '../src/discovery/criteria.ts'
import { stockFields, stockMetric, type StockField } from '../src/discovery/stockMetrics.ts'
import { scanChanges, type Baselines } from '../src/discovery/scanChanges.ts'

const quote = (symbol: string, last: number, patch: Partial<Quote> = {}): Quote => ({
  symbol,
  last,
  high: 110,
  low: 90,
  open: 100,
  previousClose: 98,
  lastTime: 1000,
  volume: 0,
  bid: 99.9,
  ask: 100,
  bidSize: 80,
  askSize: 20,
  bidTime: 1000,
  askTime: 1000,
  ...patch,
})
const universe = ['AAPL', 'NVDA', 'META', 'AMZN']
const quotes = new Map(
  [
    quote('AAPL', 100),
    quote('NVDA', 110, { volume: 200 }),
    quote('META', 90, { open: null, volume: 100 }),
    quote('AMZN', 103, { volume: null, ask: null }),
  ].map((q) => [q.symbol, q]),
)
const lists = [
  { name: 'Tech', symbols: universe.slice(1) },
  { name: 'Focus', symbols: universe.slice(0, 3) },
  { name: 'Avoid', symbols: ['META'] },
]
const feed = { universe, lists, quotes }
const { rows } = coverage(feed, '')
const rule = (
  group: Rule<StockField>['group'],
  field: StockField,
  min = '',
  max = '',
): Rule<StockField> => ({ group, field, min, max })
const query = (rules: Rule<StockField>[], patch: Partial<Query> = {}): Query => ({
  ...emptyQuery,
  rules,
  ...patch,
})
const result = (q: Query) => scan(rows, q, initialSort).map((r) => r.symbol)

describe('Stock Hacker condition editor', () => {
  it('handles valid extreme bounds and excludes close-only books', () => {
    const extremes = distribution([Number.MAX_VALUE, 0, -Number.MAX_VALUE, NaN], '', '')
    expect(extremes.bins[0].count).toBe(1)
    expect(extremes.bins[15].count).toBe(1)
    expect(extremes.matched).toBe(3)
    const onlyClose = coverage(
      { ...feed, quotes: new Map([['AAPL', quote('AAPL', 100, { closeDate: '2026-12-18' })]]) },
      '',
    ).rows[0]
    for (const key of ['ask', 'bid', 'mark', 'spread', 'imbalance', 'bidSize', 'askSize'] as const)
      expect(stockMetric(onlyClose, key)).toBeNull()
    expect(onlyClose.lastTime).toBeNull()
  })
  it('intersects and then removes symbols, including when a named list disappears', () => {
    expect(coverage(feed, 'Tech', 'Focus', 'Avoid').rows.map((r) => r.symbol)).toEqual(['NVDA'])
    expect(coverage(feed, 'Tech', 'Focus', 'Tech').total).toBe(0)
    expect(coverage(feed, 'Tech', '', 'Missing')).toEqual({ rows: [], total: 0, missingList: true })
    expect(coverage(feed, '', 'Missing', '')).toEqual({ rows: [], total: 0, missingList: true })
  })
  it('separates numeric measurements and never creates book ranges or position from invalid values', () => {
    const first = rows[0]
    for (const [key, value] of Object.entries({
      mark: 99.95,
      dollars: 0.1,
      imbalance: 60,
      location: 50,
      open: 100,
      turnover: 0,
      range: 20,
    })) {
      expect(stockMetric(first, key as StockField)).toBeCloseTo(value)
    }
    expect(stockMetric(rows[2], 'fromOpen')).toBeNull()
    expect(stockMetric(rows[3], 'mark')).toBeNull()
    const broken = coverage(
      { ...feed, quotes: new Map([['AAPL', quote('AAPL', 100, { bid: 101, low: 110, high: 110 })]]) },
      '',
    ).rows[0]
    expect(stockMetric(broken, 'dollars')).toBeNull()
    expect(stockMetric(broken, 'imbalance')).toBeNull()
    expect(stockMetric(broken, 'location')).toBeNull()
  })
  it('combines All, Any, None and basic ranges, preserving a legitimate zero', () => {
    const rules = [
      rule('All', 'last', '95'),
      rule('Any', 'volume', '0', '0'),
      rule('Any', 'location', '95'),
      rule('None', 'fromOpen', '9'),
    ]
    expect(result(query(rules))).toEqual(['AAPL'])
    expect(result(query(rules, { volMin: '1' }))).toEqual([])
    expect(result(query([rule('None', 'volume', '1')]))).toEqual(['AAPL'])
    expect(result(query([rule('Any', 'volume'), rule('Any', 'open')]))).toHaveLength(4)
    expect(result(query([rule('Any', 'volume', '500'), rule('Any', 'last', '103')]))).toEqual([
      'NVDA',
      'AMZN',
    ])
    expect(canEvaluate(rows[3], query([rule('Any', 'volume', '500'), rule('Any', 'last', '103')]))).toBe(
      false,
    )
    expect(meets([rule('None', 'last', '1')], () => null)).toBe(false)
    expect(scan(rows, emptyQuery, { key: 'fromOpen', asc: false }).map((r) => r.symbol)).toEqual([
      'NVDA',
      'AMZN',
      'AAPL',
      'META',
    ])
  })
  it('rejects invalid saved rules instead of dropping individual bounds or exclusions', () => {
    const good = query([rule('All', 'fromOpen', '-4', '5')], { intersect: 'Tech', exclude: 'Avoid' })
    const invalid = [
      rule('Any', 'volume', '1.2'),
      rule('None', 'last', '-3'),
      rule('All', 'gap', '4', '3'),
      rule('All', 'ask', '1e6'),
    ]
    for (const q of invalid) expect(filterError(query([q]))).toBeTruthy()
    expect(
      parseRules(
        [rule('Any', 'last', '10'), { group: 'Any', field: 'constructor', min: '1', max: '' }],
        stockFields,
        25,
      ),
    ).toBeNull()
    expect(
      parseScans({
        saved: [
          { name: '1', query: good, alert: 'Both' },
          ...invalid.map((r, i) => ({ name: 'invalid' + i, query: query([r]) })),
        ],
      }).saved,
    ).toEqual([{ name: '1', query: good, alert: 'Both', sort: initialSort }])
    const legacy = {
      scope: '',
      priceMin: '1',
      priceMax: '',
      search: '',
      spreadMax: '',
      pctMin: '',
      pctMax: '',
      volMin: '',
    }
    expect(parseScans({ saved: [{ name: 'old', query: legacy }] }).saved[0].query).toEqual({
      ...emptyQuery,
      priceMin: '1',
    })
    const full = Array.from({ length: 25 }, () => rule('All', 'last', '1'))
    expect(filterError(query(full))).toBeNull()
    expect(filterError(query(full, { priceMin: '1' }))).toMatch(/limit/)
    expect(filterError(query([...full, full[0]]))).toMatch(/limit/)
  })
  it('shows independent measured and inside counts for flat and mixed distributions', () => {
    expect(distribution([null, null, NaN], '', '').bins).toEqual([])
    expect(distribution([0, null, 0, 0], '0', '0')).toMatchObject({
      eligible: 3,
      peak: 3,
      matched: 3,
      bins: [{ lo: 0, hi: 0, count: 3, inside: 3 }],
    })
    const hist = distribution([-5, 0, 0, 0.02, 15, null], '0', '0')
    expect(hist.matched).toBe(2)
    expect(hist.bins.at(-1)?.hi).toBe(15)
    expect(hist.bins.reduce((n, b) => n + b.count, 0)).toBe(5)
    expect(decimalInput(1e-9)).toBe('0.000000001')
  })
})
describe('Saved scan changes', () => {
  const saved: Saved[] = [
    { name: 'Fast', alert: 'Both', query: query([rule('All', 'last', '100')]), sort: initialSort },
  ]
  const sample = (
    before: Baselines,
    t: number,
    last: number,
    patch: Partial<Quote> = {},
    scans = saved,
  ) =>
    scanChanges(before, scans, {
      ...feed,
      asOf: t,
      quotes: new Map([['NVDA', quote('NVDA', last, { lastTime: t, ...patch })]]),
    })
  it('reports one entry and one exit and resets the baseline after a rule or source change', () => {
    const first = sample(new Map(), 1000, 99)
    expect(first.events).toEqual([])
    const next = sample(first.next, 1001, 100)
    expect(next.events).toEqual([{ name: 'Fast', added: ['NVDA'], removed: [], at: 1001 }])
    const again = sample(next.next, 1002, 100)
    expect(again.events).toEqual([])
    expect(sample(again.next, 1003, 90).events[0].removed).toEqual(['NVDA'])
    expect(
      sample(again.next, 1003, 90, {}, [{ ...saved[0], query: { ...saved[0].query, search: 'ZZ' } }])
        .events,
    ).toEqual([])
    expect(sample(again.next, 1003, 90, {}, []).next.size).toBe(0)
  })
  it('ignores invalid clocks and stale prices, and baselines after missing fields', () => {
    const first = sample(new Map(), 1000, 99)
    for (const patch of [
      { lastTime: null },
      { lastTime: 800 },
      { lastTime: 1020 },
      { closeDate: '2026-01-01' },
      { last: null },
      { lastTime: 999 },
    ]) {
      const gap = sample(first.next, 1001, 110, patch)
      expect(gap.events).toEqual([])
      expect(sample(gap.next, 1002, 110).events).toEqual([])
    }
    expect(sample(first.next, 1000, 110).events).toEqual([])
    expect(sample(first.next, 1001, 110, { lastTime: 1000 }).events).toEqual([])
  })
  it('discards conflicting duplicates and overnight gaps before rearming both live markers and saved alerts', () => {
    const first = sample(new Map(), 1000, 99)
    const conflict = sample(first.next, 1001, 101, { lastTime: 1000 })
    expect(sample(conflict.next, 1002, 99).events).toHaveLength(0)
    expect(sample(first.next, 1100, 101).events).toHaveLength(0)
    const prior = observe(null, 'rule', 1000, ['NVDA'], [], new Map([['NVDA', [1000]]]))
    expect(
      observe(prior, 'rule', 1001, ['NVDA'], ['NVDA'], new Map([['NVDA', [1000]]])).entered.size,
    ).toBe(0)
    expect(
      observe(prior, 'rule', 1001, ['NVDA'], ['NVDA'], new Map([['NVDA', [1001]]])).entered.size,
    ).toBe(1)
    expect(
      observe(prior, 'rule', 1100, ['NVDA'], ['NVDA'], new Map([['NVDA', [1100]]])).entered.size,
    ).toBe(0)
  })
  it('requires the sides a filter uses and handles added-only or removed-only modes', () => {
    const watch: Saved[] = [{ ...saved[0], alert: 'Added', query: query([rule('All', 'mark', '100')]) }]
    const base = sample(new Map(), 1000, 101, {}, watch)
    expect(sample(base.next, 1001, 102, { ask: 110, askTime: 500 }, watch).events).toEqual([])
    const up = sample(base.next, 1001, 102, { ask: 110, askTime: 1001 }, watch)
    expect(up.events[0].added).toEqual(['NVDA'])
    expect(sample(up.next, 1002, 99, {}, watch).events).toEqual([])
  })
})
