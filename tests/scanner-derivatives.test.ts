import { describe, expect, it } from 'vitest'
import { demoChain, DEMO_TIME } from '../src/fixtures/demo.ts'
import {
  availableMetrics,
  combine,
  defaultOrder,
  derivativeIssue,
  derivativeMetric,
  emptySearch,
  families,
  matches,
  planIssue,
  transfer,
  type ScanPlan,
  type ScanFamily,
} from '../src/desktop/derivativeScan.ts'
import {
  parseSetup,
  readTemplates,
  type DerivativeSettings,
} from '../src/desktop/derivativeScanSaved.ts'

const snapshot = (date: string) => ({ date, at: DEMO_TIME, data: demoChain('NVDA', date) })
const front = snapshot('2026-12-18'),
  back = snapshot('2026-12-24')
const plan = (family: ScanFamily): ScanPlan => ({
  family,
  source: 'demo',
  symbols: ['NVDA'],
  steps: 1,
  body: 2,
  minDte: 0,
  maxDte: 60,
  count: 2,
  date: '',
})
const combined = combine(plan('All'), 'NVDA', 184.72, front, back).result
const single = combine(plan('Single'), 'NVDA', 184.72, front).result
const setup: DerivativeSettings = {
  family: 'All',
  steps: 1,
  body: 2,
  minDte: '0',
  maxDte: '60',
  custom: 'NVDA, DIA, NVDA',
  scope: 'custom',
  selection: '1',
  date: '',
  filter: { ...emptySearch, rules: [{ group: 'All', field: 'delta', min: '-0.5', max: '0.2' }] },
  sort: defaultOrder,
}
describe('Cross-expiration scans', () => {
  it('combines the six spread families without procuring extra chains', () => {
    expect(new Set(combined.map((r) => r.family))).toEqual(new Set(families))
    expect(new Set(combined.map((r) => r.id)).size).toEqual(combined.length)
    expect(new Set(combine(plan('All'), 'NVDA', 184.72, front).result.map((r) => r.family))).toEqual(
      new Set(['Vertical', 'Butterfly', 'Iron condor']),
    )
    expect(planIssue({ ...plan('All'), count: 1 })).toMatch(/expiration/)
    expect(
      planIssue({ ...plan('All'), symbols: Array.from({ length: 26 }, (_, i) => 'T' + i) }),
    ).toMatch(/50 chains/)
  })
  it('passes exact leg details for inspection and swaps every side without mutating the initial basket', () => {
    for (const r of [...combined, ...single]) {
      const yes = transfer(r, 'demo', false)!,
        no = transfer(r, 'demo', true)!
      expect(yes.symbol).toBe('NVDA')
      expect(yes.family).toBe(r.family)
      expect(yes.legs.map((l) => l.quantity)).toEqual(
        r.family === 'Butterfly' ? [1, 2, 1] : r.contracts.map(() => 1),
      )
      expect(yes.legs.map((l) => l.symbol)).toEqual(no.legs.map((l) => l.symbol))
      expect(yes.legs.map((l) => l.side)).toEqual(
        no.legs.map((l) => (l.side === 'buy' ? 'sell' : 'buy')),
      )
      for (const l of yes.legs) {
        const original = [...front.data, ...back.data].find((c) => c.symbol === l.symbol)!
        expect(l).toMatchObject({
          multiplier: original.multiplier,
          strike: original.strike,
          type: original.type,
          expiration: original.expiration,
        })
        expect(l).not.toHaveProperty('price')
      }
      if (r.later)
        expect(new Set(yes.legs.map((l) => l.expiration))).toEqual(new Set([r.expiry, r.later]))
    }
  })
  it('blocks unknown multipliers and includes each verified quantity in signed Greeks', () => {
    expect(transfer({ ...single[0], multiplier: null }, 'demo', false)).toBeNull()
    const b = combined.find((r) => r.family === 'Butterfly')!
    for (const key of ['theta', 'gamma', 'vega', 'delta'] as const) {
      const measured = b.contracts.reduce(
        (total, l) =>
          total +
          front.data.find((c) => c.symbol === l.symbol)![key]! *
            l.quantity *
            (l.side === 'buy' ? 1 : -1),
        0,
      )
      expect(b[key]).toBeCloseTo(measured, 7)
    }
    const missing = { ...front, data: front.data.map((c) => ({ ...c, gamma: null })) }
    expect(combine(plan('Vertical'), 'NVDA', 184.72, missing).result[0].gamma).toBeNull()
    const crossed = combined.find((r) => r.later)!
    expect(derivativeMetric(crossed, 'returnRisk')).toBeNull()
    expect(availableMetrics('Calendar')).not.toHaveProperty('gain')
  })
  it('excludes indeterminate risk and applies a signed Greek range to a complete structure', () => {
    const q = {
      ...emptySearch,
      rules: [
        ...setup.filter.rules!,
        { field: 'loss' as const, group: 'None' as const, min: '500', max: '' },
      ],
    }
    const rows = matches(combined, q, defaultOrder, new Set())
    expect(rows.length).toBeGreaterThan(0)
    for (const r of rows) {
      expect(r.delta!).toBeLessThanOrEqual(0.2)
      expect(r.delta!).toBeGreaterThanOrEqual(-0.5)
      expect(r.loss!).toBeLessThan(500)
      expect(r.later).toBeNull()
    }
    expect(derivativeIssue(q, 'Calendar')).toMatch(/measurement/)
    expect(derivativeIssue({ ...q, rules: Array(9).fill(q.rules[0]) }, 'Vertical')).toMatch(/limit/)
    expect(derivativeIssue({ ...q, rules: Array(9).fill(q.rules[0]) }, 'Single')).toBe('')
  })
})
describe('Derivative saved settings', () => {
  it('retains validated controls and rejects unknown metrics, invalid spacing and unsupported modes', () => {
    const item = {
      name: 'All dates',
      setup: {
        ...setup,
        leak: 'unexpected',
        filter: { ...setup.filter, leak: 'unexpected' },
        rows: single,
      },
    }
    const out = readTemplates([item, { ...item, name: 'all DATES' }], false)
    expect(out).toHaveLength(1)
    expect(out[0].setup.custom).toBe('NVDA, DIA')
    expect(JSON.stringify(out)).not.toMatch(/unexpected|quotedAt|contracts/)
    expect(readTemplates([item], true)).toEqual([])
    expect(parseSetup({ ...setup, scope: 'symbol' }, false)?.custom).toBe('')
    for (const bad of [
      { steps: 0 },
      { custom: 'NVDA, https://bad' },
      { scope: 'bad' },
      { family: 'Other' },
      { selection: 'date', date: '2026-02-31' },
      { filter: { ...setup.filter, rules: [{ group: 'Any', field: 'toString', min: '1', max: '' }] } },
    ]) {
      expect(readTemplates([{ ...item, setup: { ...setup, ...bad } }], false)).toEqual([])
    }
  })
})
