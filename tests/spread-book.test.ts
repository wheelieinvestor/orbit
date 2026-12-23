import { describe, it, expect } from 'vitest'
import { demoChain, DEMO_TIME } from '../src/fixtures/demo.ts'
import { planSpread, readSpreads, validSpreadName } from '../src/options/spreadBook.ts'
import { quotedLeg, roots } from '../src/options/termModel.ts'
const from = '2026-12-18',
  to = '2026-12-24'
const one = demoChain('NVDA', from),
  two = demoChain('NVDA', to)
const chains = new Map([
  [from, one],
  [to, two],
])
const near = one.find((l) => l.strike === 185 && l.type === 'call')!
const far = two.find((l) => l.strike === 185 && l.type === 'call')!
const front = quotedLeg(near, 'buy', 3, DEMO_TIME)!
const back = quotedLeg(far, 'sell', 1, DEMO_TIME)!
const roll = { kind: 'roll' as const, from, to }
describe('saved multi-date simulations and net roll previews', () => {
  it('keeps only well-formed, unambiguous entries under the right source and ticker', () => {
    const item = { source: 'demo', symbol: 'NVDA', name: 'Two dates', legs: [front, back] }
    const read = (x: unknown) => readSpreads([x], 'demo', 'NVDA')
    expect(read(item)).toEqual([item])
    expect(readSpreads([item, item], 'demo', 'NVDA')).toHaveLength(1)
    expect(readSpreads([item], 'aries', 'NVDA')).toEqual([])
    expect(readSpreads([item], 'demo', 'AMD')).toEqual([])
    expect(read({ ...item, legs: [{ ...front, irrelevant: 'field' }] })[0].legs[0]).toEqual(front)
    for (const legs of [
      [],
      [front, front],
      [{ ...back, quantity: 1e6 }],
      [{ ...front, expiration: '2027-02-29' }],
      [{ ...back, assumedMultiplier: true }],
      [{ ...back, side: 'bad' }],
    ])
      expect(read({ ...item, legs })).toEqual([])
    expect(validSpreadName('08/29 Calendar + delta')).toBe(true)
    expect(validSpreadName('<input>')).toBe(false)
  })
  it('restores a custom entry and side exactly, then reprices or reverses from the correct quote', () => {
    const legs = [{ ...front, price: 7.32, quotedAt: null }, back]
    const get = (kind: 'reprice' | 'restore' | 'reverse') =>
      planSpread('NVDA', legs, chains, DEMO_TIME, { kind })
    expect(get('restore')?.legs).toEqual(legs)
    expect(get('reprice')?.legs).toEqual([front, back])
    expect(get('reverse')?.legs).toMatchObject([
      { price: near.bid, quantity: 3, side: 'sell' },
      { price: far.ask, quantity: 1, side: 'buy' },
    ])
    expect(legs[0].price).toBe(7.32)
    expect(
      planSpread(
        'NVDA',
        legs,
        new Map([
          [from, [{ ...near, symbol: 'SUBSTITUTE' }]],
          [to, two],
        ]),
        DEMO_TIME,
        { kind: 'restore' },
      ),
    ).toBeNull()
  })
  it('models the liquidation, realized amount and new debit separately for longs and shorts', () => {
    const long = planSpread('NVDA', [front], chains, DEMO_TIME, roll)!
    expect(long.closing[0]).toMatchObject({
      symbol: near.symbol,
      price: near.bid,
      side: 'sell',
      quantity: 3,
    })
    expect(long.legs[0]).toMatchObject({ symbol: far.symbol, price: far.ask, side: 'buy', quantity: 3 })
    expect(long.cost).toBeCloseTo((far.ask! - near.bid!) * 300)
    expect(long.realized).toBeCloseTo((near.bid! - front.price) * 300)
    expect(long.entry).toBeCloseTo(far.ask! * 300)
    const short = planSpread('NVDA', [quotedLeg(near, 'sell', 2, DEMO_TIME)!], chains, DEMO_TIME, roll)!
    expect(short.cost).toBeCloseTo((near.ask! - far.bid!) * 200)
    expect(short.realized).toBeCloseTo((near.bid! - near.ask!) * 200)
    expect(short.entry).toBeCloseTo(-far.bid! * 200)
  })
  it('rejects expired, ambiguous, duplicated, mismatched, incomplete or crossed legs atomically', () => {
    expect(planSpread('NVDA', [front, back], chains, DEMO_TIME, roll)).toBeNull()
    expect(planSpread('NVDA', [front], chains, DEMO_TIME, { ...roll, to: from })).toBeNull()
    expect(planSpread('NVDA', [front], chains, DEMO_TIME + 172800, roll)).toBeNull()
    for (const items of [
      [],
      [far, far],
      [{ ...far, bid: 999 }],
      [{ ...far, multiplier: 50 }],
      [{ ...far, underlying: 'AMD' }],
      [{ ...far, type: 'put' as const }],
      [{ ...far, ask: null }],
      [{ ...far, askTime: DEMO_TIME + 70 }],
    ]) {
      expect(
        planSpread(
          'NVDA',
          [front],
          new Map([
            [from, one],
            [to, items],
          ]),
          DEMO_TIME,
          roll,
        ),
      ).toBeNull()
    }
  })
  it('estimates visible break-evens without bridging missing model values', () => {
    expect(roots([-1, 1, 0, -1, null, 2, -4].map((now, i) => ({ price: 100 + i, now })))).toEqual([
      100.5,
      102,
      105 + 2 / 6,
    ])
  })
})
