import { describe, expect, it } from 'vitest'
import { DEMO_TIME, demoChain } from '../src/fixtures/demo.ts'
import type { OptionContract } from '../shared/model.ts'
import { createLeg } from '../src/options/chain.ts'
import {
  advanceWalk,
  openingWindow,
  reviewWalk,
  startWalk,
  suggestedWalk,
  totalCost,
  walkMarket,
  type WalkDesk,
  type WalkFields,
  type WalkMarket,
} from '../src/options/walkLimit.ts'

const date = '2026-12-18'
const chain = demoChain('NVDA', date)
const call = chain.find((c) => c.type === 'call' && c.strike === 185)!
const wing = chain.find((c) => c.type === 'call' && c.strike === 187.5)!
function desk(side: 'buy' | 'sell' = 'buy'): WalkDesk {
  return {
    source: 'demo',
    symbol: 'NVDA',
    expiry: date,
    contracts: new Map(chain.map((c) => [c.symbol, c])),
    ready: true,
    lots: [],
    closeId: null,
    legs: [createLeg(call, side)!],
    at: DEMO_TIME,
  }
}
function replace(d: WalkDesk, change: Partial<OptionContract>): WalkDesk {
  const contracts = new Map(d.contracts)
  contracts.set(call.symbol, { ...contracts.get(call.symbol)!, ...change })
  return { ...d, contracts }
}
function market(d: WalkDesk): WalkMarket {
  const result = walkMarket(d)
  if (typeof result === 'string') throw Error(result)
  return result
}
function begin(d: WalkDesk, patch: Partial<WalkFields> = {}) {
  const review = reviewWalk(d, { ...suggestedWalk(market(d)), ...patch })
  if (typeof review === 'string') throw Error(review)
  const result = startWalk(review, d, 0)
  if (typeof result === 'string') throw Error(result)
  return result
}
describe('Walk Limit session, identity, and price eligibility', () => {
  it.each([
    ['2026-12-17T14:34:59Z', false],
    ['2026-12-17T14:35:00Z', true],
    ['2026-12-17T20:54:59Z', true],
    ['2026-12-17T20:55:00Z', false],
    ['2026-12-24T17:54:59Z', true],
    ['2026-12-24T17:55:00Z', false],
    ['2026-12-25T17:00:00Z', false],
    ['2026-12-26T16:00:00Z', false],
    ['2026-07-07T13:35:00Z', true],
    ['2026-07-07T19:55:00Z', false],
    ['2029-07-17T15:00:00Z', false],
  ] as const)('entry window at %s', (stamp, expected) => {
    expect(openingWindow(Date.parse(stamp) / 1000)).toBe(expected)
  })

  it('rejects one-sided, reversed, mismatched, stale or nonstandard chains', () => {
    const d = desk()
    for (const override of [
      { bid: null },
      { ask: null },
      { ask: 1 },
      { bid: 1.385 },
      { bidTime: null },
      { askTime: DEMO_TIME + 1 },
      { bidTime: DEMO_TIME - 16 },
      { multiplier: 50 },
      { symbol: 'not-a-series' },
      { type: 'put' as const },
      { expiration: '2026-12-24' },
      { strike: 180 },
      { underlying: 'SPY' },
    ])
      expect(typeof walkMarket(replace(d, override))).toBe('string')
    const leg = d.legs[0]
    for (const invalid of [
      { ...d, symbol: 'SPX' },
      { ...d, legs: [] },
      { ...d, ready: false },
      { ...d, legs: Array(5).fill(leg) },
      { ...d, legs: [leg, leg] },
      { ...d, legs: [{ ...leg, quantity: 0 }] },
      { ...d, legs: [{ ...leg, quantity: 1.5 }] },
      { ...d, legs: [{ ...leg, multiplier: 50 }] },
      { ...d, legs: [{ ...leg, assumedMultiplier: true }] },
      { ...d, at: NaN },
      { ...d, at: 9e15 },
      { ...d, closeId: 'missing' },
      { ...d, source: 'aries' as const, at: DEMO_TIME + 16 },
    ])
      expect(typeof walkMarket(invalid)).toBe('string')
  })

  it('accepts only a nonzero one-way schedule inside the market with 1–10 steps of 2–60s', () => {
    const d = desk()
    const good = suggestedWalk(market(d))
    for (const values of [
      { start: '1.37' },
      { end: '1.41' },
      { end: '1.38' },
      { start: '1.40', end: '1.38' },
      { start: '0' },
      { start: '1.381' },
      { start: '1.39e0' },
      { end: '-1.4' },
      { end: 'NaN' },
      { increment: '0.001' },
      { increment: '0.03' },
      { increment: '0' },
      { increment: '+0.01' },
      { seconds: '1' },
      { seconds: '61' },
      { seconds: '2.5' },
      { seconds: '' },
    ])
      expect(typeof reviewWalk(d, { ...good, ...values })).toBe('string')
    const wide = replace(d, { bid: 1.29 })
    const values = { ...good, start: '1.29', seconds: '60' }
    expect(reviewWalk(wide, values)).toMatch(/10 walks/)
    expect(reviewWalk(wide, { ...values, increment: '0.03' })).toMatchObject({
      levels: [129, 132, 135, 138, 140],
      seconds: 60,
    })
    expect(reviewWalk(wide, { ...values, start: '1.30' })).toMatchObject({
      levels: Array.from({ length: 11 }, (_, i) => 130 + i),
    })
    expect(typeof reviewWalk(replace(d, { bid: 1.4 }), good)).toBe('string')
  })
})

describe('Walk Limit simulated execution', () => {
  it('preserves debit and credit direction and never exceeds the last limit', () => {
    for (const side of ['buy', 'sell'] as const) {
      const d = desk(side)
      const w = begin(d)
      expect(w.review.levels).toEqual(side === 'buy' ? [138, 139, 140] : [-140, -139, -138])
      expect(advanceWalk(w, d, 1999)).toMatchObject({ status: 'working', walk: { step: 0 } })
      const step = advanceWalk(w, d, 2100)
      if (step.status !== 'working') throw Error('filled early')
      expect(step.walk).toMatchObject({ step: 1, due: 4100 })
      expect(advanceWalk(step.walk, d, 4099).status).toBe('working')
      expect(advanceWalk(step.walk, d, 4100)).toMatchObject({
        status: 'filled',
        step: 2,
        price: side === 'buy' ? 140 : -138,
      })
      const rest = advanceWalk(
        step.walk,
        replace(d, side === 'buy' ? { ask: 1.41 } : { bid: 1.37 }),
        4100,
      )
      if (rest.status !== 'working') throw Error('violated final bound')
      expect(rest.walk.step).toBe(2)
      const improved = side === 'buy' ? { ask: 1.38 } : { bid: 1.4 }
      expect(advanceWalk(rest.walk, replace(d, improved), 6000)).toMatchObject({
        status: 'filled',
        step: 2,
        price: side === 'buy' ? 138 : -140,
      })
    }
  })
  it('rests at an inside final price and never substitutes the midpoint', () => {
    const d = desk()
    const w = begin(d, { end: '1.39' })
    const a = advanceWalk(w, d, 2000)
    if (a.status !== 'working') throw Error('filled at midpoint')
    expect(advanceWalk(a.walk, d, 4300)).toMatchObject({ status: 'working', walk: { step: 1 } })
    expect(advanceWalk(a.walk, replace(d, { ask: 1.39 }), 4200)).toMatchObject({
      status: 'filled',
      offer: { net: 139 },
    })
  })
  it('ends a resting demo limit at the session close even when its fixture clock is frozen', () => {
    const d = desk()
    const walk = begin(d)
    expect(walk.closeAt).toBe(Date.parse('2026-12-17T21:00:00Z') - DEMO_TIME * 1000)
    const resting = { ...walk, step: 2, lastTick: walk.closeAt - 250 }
    expect(advanceWalk(resting, d, walk.closeAt)).toEqual({
      status: 'stopped',
      reason: 'The trading day ended.',
    })
  })
  it('prices simultaneous fills per reduced ratio and checks the cash total', () => {
    const d = desk()
    d.legs = [createLeg(call, 'buy', 4)!, createLeg(wing, 'sell', 2)!]
    const m = market(d)
    expect(m.units).toBe(2)
    // Two calls at 1.38/1.40 against one short at 0.54/0.56 per spread.
    expect(m.low).toBe(220)
    expect(m.high).toBe(226)
    expect(totalCost(m, m.high)).toBe(452)
    const w = begin(d, { increment: '.06' })
    const result = advanceWalk(w, d, 2000)
    expect(result).toMatchObject({ status: 'filled', price: 226, offer: { net: 452 } })
  })
  it('a closing walk takes the original lot rather than another staged trade', () => {
    const d = desk()
    d.lots = [{ id: 'abc', legs: d.legs, expiry: d.expiry, underlying: d.symbol, opened: d.at }]
    d.legs = [createLeg(wing, 'buy')!]
    d.closeId = 'abc'
    const w = begin(d, { increment: '0.02' })
    expect(w.review.levels).toEqual([-140, -138])
    expect(advanceWalk(w, d, 2000)).toMatchObject({
      status: 'filled',
      offer: { net: -138, fills: [{ symbol: call.symbol, side: 'sell' }] },
    })
    expect(advanceWalk(w, { ...d, closeId: null }, 2000).status).toBe('stopped')
    expect(advanceWalk(w, { ...d, lots: [] }, 2000).status).toBe('stopped')
  })
  it('requires a distinct review after drift and stops on a pause, a ledger change or quote expiry', () => {
    const d = desk()
    const w = begin(d)
    expect(typeof startWalk(w.review, replace(d, { bid: 1.37 }), 0)).toBe('string')
    expect(typeof startWalk(w.review, { ...d, lots: [] }, 0)).toBe('string')
    expect(typeof startWalk(w.review, { ...d, source: 'aries', at: DEMO_TIME + 16 }, 0)).toBe('string')
    for (const ms of [NaN, Infinity, -1, 2501, 120000])
      expect(advanceWalk(w, d, ms).status).toBe('stopped')
    for (const other of [
      replace(d, { bid: null }),
      replace(d, { bidTime: DEMO_TIME - 16 }),
      { ...d, lots: [...d.lots] },
      { ...d, ready: false },
      { ...d, at: d.at - 1 },
      { ...d, at: d.at + 60 },
      { ...d, legs: [createLeg(wing, 'buy')!] },
    ])
      expect(advanceWalk(w, other, 1000).status).toBe('stopped')
  })
})
