import { describe, expect, it } from 'vitest'
import { DEMO_TIME, demoChain, demoQuote } from '../src/fixtures/demo.ts'
import type { OptionContract, Source } from '../shared/model.ts'
import { emptyBook } from '../src/broker/engine.ts'
import { PaperStore } from '../src/broker/store.ts'
import { createLeg } from '../src/options/chain.ts'
import { maxLots, parseLedger } from '../src/options/paper.ts'
import {
  coverage,
  dateChoices,
  defaults,
  evaluate,
  limitFor,
  prepareTable,
  readRules,
  roll,
  ruleIssue,
  targetIndex,
  terms,
  windowIssue,
  type Inputs,
  type Rules,
} from '../src/roller/model.ts'
const symbol = 'NVDA',
  expiry = '2026-12-18',
  target = '2026-12-24'
function fixture(source: Source = 'demo', qty = 1) {
  const held = demoChain(symbol, expiry),
    next = demoChain(symbol, target)
  const contract = held.find((c) => c.strike === 185 && c.type === 'call')!
  const replacement = next.find((c) => c.strike === 185 && c.type === 'call')!
  const book = emptyBook(source)
  book.positions.push({ symbol, quantity: 100 * qty, reserved: 0, averageCost: 180, realized: 0 })
  const leg = createLeg(contract, 'sell', qty)!
  const lot = { id: 'held', legs: [leg], opened: DEMO_TIME, underlying: symbol, expiry }
  const rules = { ...defaults }
  const chains = { held, next, expiry, target, symbol, source }
  const input: Inputs = {
    at: DEMO_TIME,
    source,
    rules,
    quote: demoQuote(symbol)!,
    lots: [lot],
    lotId: lot.id,
    book,
    chains,
  }
  return { input, lot, rules, book, leg, chains, contract, replacement }
}
describe('Strategy Roller eligibility and rule windows', () => {
  it('respects coverage across every short call including short calls embedded in a spread', () => {
    const { book, input, lot, leg, chains } = fixture()
    expect(coverage(book, input.lots, DEMO_TIME)[0]).toMatchObject({
      owned: 100,
      available: 100,
      required: 100,
      issue: '',
    })
    book.positions[0].reserved = 1
    expect(evaluate(input).issue).toContain('Needs 1 more')
    book.positions[0].reserved = 0
    const spread = {
      ...lot,
      id: 'spread',
      legs: [
        leg,
        createLeg(
          chains.held.find((c) => c.type === 'call' && c.strike === 190)!,
          'buy',
        )!,
      ],
    }
    input.lots.push(spread)
    const all = coverage(book, input.lots, DEMO_TIME)
    expect(all).toHaveLength(1)
    expect(all[0].required).toBe(200)
    expect(evaluate(input).issue).toContain('100 more')
    book.positions[0].quantity = 200
    expect(evaluate(input).issue).toBe('')
    input.lots[1] = { ...spread, exit: { at: DEMO_TIME, net: 0 } }
    expect(coverage(book, input.lots, DEMO_TIME)[0].required).toBe(100)
    expect(coverage(book, input.lots, Date.parse('2026-12-18T21:00Z') / 1000)).toHaveLength(0)
  })
  it('rejects unsupported roots, adjusted multipliers and unverifiable holdings', () => {
    for (const patch of [
      { symbol: 'SPX261218C00185000' },
      { multiplier: 50 },
      { assumedMultiplier: true },
    ]) {
      const { leg, input } = fixture()
      Object.assign(leg, patch)
      expect(evaluate(input).offer).toBeUndefined()
    }
    const { book, input } = fixture()
    book.positions.push({ ...book.positions[0] })
    expect(evaluate(input).issue).toContain('verify share coverage')
    book.positions.pop()
    book.positions[0].reserved = -1
    expect(evaluate(input).offer).toBeUndefined()
  })
  it('validates later expirations against Eastern calendar days, closures, weekends and DTE boundaries', () => {
    const { rules } = fixture()
    const dates = [
      target,
      expiry,
      'invalid',
      '2026-12-25',
      '2026-12-26',
      '2026-12-31',
      '2026-12-12',
      '2027-02-30',
      target,
    ]
    expect(dateChoices(dates, expiry, DEMO_TIME, rules)).toEqual([target, '2026-12-31'])
    expect(dateChoices(dates, expiry, DEMO_TIME, { ...rules, minimum: '7', maximum: '7' })).toEqual([
      target,
    ])
    expect(dateChoices(dates, expiry, DEMO_TIME, { ...rules, minimum: '8', maximum: '13' })).toEqual([])
  })
  it('checks start DTE, inclusive entry, exclusive end and scheduled half-days', () => {
    const { lot, rules } = fixture()
    expect(windowIssue(lot, { ...rules, days: '0' }, DEMO_TIME)).toContain('Outside')
    expect(windowIssue(lot, { ...rules, from: '15:42' }, DEMO_TIME)).toEqual('')
    expect(windowIssue(lot, { ...rules, until: '15:42' }, DEMO_TIME)).toContain('Outside')
    const close = Date.parse('2026-12-24T18:00Z') / 1000
    expect(windowIssue({ ...lot, expiry: '2026-12-31' }, rules, close - 1)).toEqual('')
    expect(windowIssue({ ...lot, expiry: '2026-12-31' }, rules, close)).toContain('Regular')
    expect(windowIssue({ ...lot, expiry: target }, rules, close)).toContain('expired')
  })
  it.each([
    { offset: '1.5' },
    { offset: '' },
    { offset: '101' },
    { choose: 'delta', delta: '100' },
    { choose: 'delta', delta: 'NaN' },
    { choose: 'strike', strike: '0' },
    { price: 'credit', amount: '-1' },
    { price: 'debit', amount: '1e2' },
    { price: 'debit', amount: '.1' },
    { price: 'credit', amount: '1.23456' },
    { from: '09:29' },
    { until: '16:01' },
    { from: '15:50', until: '15:50' },
    { days: '-1' },
    { minimum: '7', maximum: '2' },
    { minimum: '0' },
    { maximum: '1096' },
  ])('rejects invalid input and discards malformed presets %o', (patch) => {
    const invalid = { ...defaults, ...patch } as Rules
    expect(ruleIssue(invalid)).toBeTruthy()
    expect(readRules(invalid)).toEqual(defaults)
  })
  it('saves only recognized rules and no extraneous fields', () => {
    const next = { ...defaults, offset: '-1' }
    expect(readRules({ ...next, private: 'discard', quotes: [1, 2] })).toEqual(next)
    expect(readRules(null)).toEqual(defaults)
  })
})
describe('strike selection and bid / ask math', () => {
  it('supports ATM offsets, exact targets, delta, unavailable sides, and rejects missing dates', () => {
    const { lot, chains, rules } = fixture()
    const table = prepareTable(lot, 'demo', chains)!
    const { calls } = table
    const strike = (patch: Partial<Rules>) =>
      calls[targetIndex(calls, 184.72, { ...rules, ...patch })]?.strike
    expect(strike({})).toBe(185)
    expect(strike({ offset: '-1' })).toBe(182.5)
    expect(strike({ offset: '2' })).toBe(190)
    expect(strike({ offset: '100' })).toBeUndefined()
    expect(strike({ choose: 'strike', strike: '187.5' })).toBe(187.5)
    expect(strike({ choose: 'strike', strike: '187.6' })).toBeUndefined()
    expect(strike({ choose: 'delta', delta: '30' })).toBe(190)
    expect(strike({ choose: 'delta', delta: '50' })).toBe(185)
    expect(strike({ choose: 'delta', delta: '60' })).toBe(182.5)
    for (const c of calls) c.delta = null
    expect(strike({ choose: 'delta', delta: '60' })).toBeUndefined()
    expect(prepareTable(lot, 'aries', chains)).toBeNull()
    expect(prepareTable(lot, 'demo', { ...chains, target: expiry })).toBeNull()
    expect(prepareTable(lot, 'demo', { ...chains, target: '2026-12-25' })).toBeNull()
  })
  it('avoids unavailable series at the held or specified strike including ambiguous duplicates', () => {
    const { input, chains, contract, replacement, rules } = fixture()
    chains.held.push({ ...contract })
    expect(evaluate(input).issue).toContain('missing or ambiguous')
    chains.held.pop()
    Object.assign(rules, { choose: 'strike', strike: '185' })
    chains.next.push({ ...replacement })
    expect(evaluate(input).issue).toContain('No standard call')
    chains.next.pop()
    replacement.multiplier = null
    expect(evaluate(input).issue).toContain('No standard call')
    replacement.multiplier = 100
    replacement.symbol = 'OTHER'
    expect(evaluate(input).issue).toContain('No standard call')
  })
  it('computes net credit, midpoint and closing P/L separately without a floating-cent miss', () => {
    const { input, contract, replacement, rules } = fixture('demo', 2)
    const offer = evaluate(input).offer!
    expect(offer.closeCost).toBeCloseTo(280)
    expect(offer.openCredit).toBeCloseTo(774)
    expect(offer.total).toBe(494)
    expect(offer.realized).toBeCloseTo(-4)
    expect(offer.shares).toBe(200)
    expect(terms(contract, replacement)).toEqual({ natural: 2.47, midpoint: 2.5 })
    Object.assign(rules, { price: 'credit', amount: '2.47' })
    expect(evaluate(input).offer).toBeDefined()
    rules.amount = '2.4701'
    expect(evaluate(input).issue).toContain('price rule')
    rules.price = 'midpoint'
    expect(evaluate(input).issue).toContain('price rule')
    contract.bid = contract.ask
    replacement.ask = replacement.bid
    expect(evaluate(input).offer?.limit).toBe(2.47)
  })
  it('treats max debit as a ceiling and accepts better credits, never as a debit to be paid', () => {
    const { input, rules, replacement } = fixture()
    Object.assign(rules, { price: 'debit', amount: '0.20' })
    expect(evaluate(input).offer?.total).toBe(247)
    Object.assign(replacement, { bid: 1.2, ask: 1.25 })
    expect(evaluate(input).offer?.total).toBe(-20)
    rules.amount = '0.1999'
    expect(evaluate(input).offer).toBeUndefined()
    expect(limitFor(rules, { natural: 0, midpoint: 0 })).toBe(-0.1999)
  })
  it.each([
    { bid: 0 },
    { ask: null },
    { bid: 9999999 },
    { ask: 0.001 },
    { ask: Infinity },
    { bid: 1.111119 },
    { bidTime: null },
    { askTime: DEMO_TIME + 1 },
    { bidTime: DEMO_TIME - 16 },
  ])('blocks a bad quote on either leg %o', (patch) => {
    for (const key of ['contract', 'replacement'] as const) {
      const f = fixture()
      Object.assign(f[key], patch as Partial<OptionContract>)
      expect(evaluate(f.input).offer).toBeUndefined()
    }
  })
  it('blocks a future ask or stale underlying, a prior close and a different source', () => {
    const { input } = fixture()
    const q = input.quote!
    for (const patch of [
      { askTime: DEMO_TIME + 1 },
      { bidTime: DEMO_TIME - 16 },
      { closeDate: '2026-12-16' },
      { symbol: 'AAPL' },
    ]) {
      expect(evaluate({ ...input, quote: { ...q, ...patch } }).offer).toBeUndefined()
    }
    expect(evaluate({ ...input, source: 'aries' }).offer).toBeUndefined()
  })
})
describe('reviewed paper ledger transaction', () => {
  it('closes only the selected lot and creates a single standard replacement, without modifying shares', () => {
    const { input, book, lot } = fixture()
    const review = { lots: input.lots, book, offer: evaluate(input).offer! }
    const original = JSON.stringify(input)
    const updated = roll(input, review, 'new')!
    expect(updated).toHaveLength(2)
    expect(updated[0]).toMatchObject({
      id: 'new',
      underlying: 'NVDA',
      expiry: target,
      legs: [{ quantity: 1, side: 'sell', type: 'call', strike: 185, price: 3.87 }],
    })
    expect(updated[1]).toMatchObject({ ...lot, exit: { at: DEMO_TIME, net: 140 } })
    expect(JSON.stringify(input)).toEqual(original)
    expect(parseLedger(updated)).toEqual(updated)
    expect(roll({ ...input, lots: updated }, review, 'next')).toBeNull()
    expect(roll(input, review, 'held')).toBeNull()
    expect(roll(input, review, '')).toBeNull()
  })
  it('blocks any changed ledger, uncovered shares, moved quotes or new rule after review', () => {
    const { input, book, replacement, rules } = fixture()
    const review = { lots: input.lots, book, offer: evaluate(input).offer! }
    expect(roll({ ...input, lots: [...input.lots] }, review, 'new')).toBeNull()
    expect(roll({ ...input, book: { ...book } }, review, 'new')).toBeNull()
    book.positions[0].reserved = 5
    expect(roll(input, review, 'new')).toBeNull()
    book.positions[0].reserved = 0
    replacement.bid = 3.86
    expect(roll(input, review, 'new')).toBeNull()
    replacement.bid = 3.87
    rules.days = '4'
    expect(roll(input, review, 'new')).toBeNull()
  })
  it('blocks expired quote clocks and full ledgers, but accepts the final fresh second', () => {
    const { input, lot, book } = fixture('aries')
    const review = { lots: input.lots, book, offer: evaluate(input).offer! }
    expect(roll({ ...input, at: input.at + 15 }, review, 'a')).toHaveLength(2)
    expect(roll({ ...input, at: input.at + 16 }, review, 'a')).toBeNull()
    input.lots = Array.from({ length: maxLots }, (_, i) => ({ ...lot, id: String(i) }))
    expect(evaluate(input).issue).toContain('ledger full')
  })
  it('checks the active writer, snapshot identity and storage contents without mutating stock events', () => {
    let raw: string | null = null
    let blocked = false
    const store = new PaperStore('demo', () => ({
      getItem() {
        if (blocked) throw Error()
        return raw
      },
      setItem() {
        throw Error('unexpected write')
      },
    }))
    const book = store.snapshot().book
    expect(store.isCurrent(book)).toBe(false)
    store.setWriter(true)
    expect(store.isCurrent(book)).toBe(true)
    expect(store.isCurrent({ ...book })).toBe(false)
    raw = 'changed'
    expect(store.isCurrent(book)).toBe(false)
    raw = null
    blocked = true
    expect(store.isCurrent(book)).toBe(false)
    blocked = false
    store.setWriter(false)
    expect(store.isCurrent(book)).toBe(false)
  })
})
