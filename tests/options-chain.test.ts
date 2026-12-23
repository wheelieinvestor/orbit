import { describe, expect, it } from 'vitest'
import type { OptionContract } from '../shared/model.ts'
import {
  applyQuote,
  buildExample,
  closestStrike,
  createLeg,
  decodeDraft,
  MAX_LEGS,
  MAX_QUANTITY,
  quotedPrice,
  seriesRows,
  visibleStrikes,
} from '../src/options/chain.ts'
import { decimal, price, ivText } from '../src/options/display.ts'

const expiry = '2026-12-18'
const base: OptionContract = {
  symbol: 'XYZ261218C00100000',
  underlying: 'XYZ',
  expiration: expiry,
  type: 'call',
  strike: 100,
  bid: 2.5,
  ask: 2.6,
  last: 2.56,
  volume: 17,
  openInterest: 101,
  iv: 0.2012,
  delta: 0.4,
  gamma: 0.02,
  theta: -0.5,
  vega: 0.08,
  multiplier: 100,
  lastTime: 101,
  bidTime: 102,
  askTime: 103,
}
const contracts = [98, 99, 100, 101, 102].flatMap((strike) =>
  (['call', 'put'] as const).map((type) => ({ ...base, type, strike, symbol: type + '-' + strike })),
)
const { rows } = seriesRows(contracts, 'XYZ', expiry)
describe('chain filtering and selection', () => {
  it('keeps strike order, filters stale symbols and dates, supports asymmetric chains', () => {
    const matched = seriesRows(
      [
        { ...base, symbol: 'mismatch', underlying: 'ZZZ' },
        { ...base, symbol: 'wrong-date', expiration: '2026-12-25' },
        { ...base, symbol: 'bad', strike: NaN },
        { ...base, symbol: 'put', type: 'put', strike: 90 },
        base,
      ],
      'XYZ',
      expiry,
    )
    expect(matched.rows.map((r) => r.strike)).toEqual([90, 100])
    expect(matched.rows[0].call).toBeUndefined()
    expect(matched.rows[1].put).toBeUndefined()
    expect(matched.rows[1].call?.symbol).toBe(base.symbol)
  })
  it('refuses ambiguous contracts and duplicate IDs rather than overwriting entries', () => {
    const a = seriesRows([base, { ...base, symbol: 'ABC1' }], 'XYZ', expiry)
    expect(a.rows).toEqual([])
    expect(a.ambiguous).toBe(1)
    const b = seriesRows([base, { ...base, type: 'put' }], 'XYZ', expiry)
    expect(b.rows).toEqual([])
    expect(b.ambiguous).toBe(2)
  })
  it('centers around spot and retains the chosen count at both edges', () => {
    expect(closestStrike(rows, 100.14)).toBe(2)
    expect(closestStrike(rows, null)).toBe(2)
    expect(closestStrike([], 100)).toBe(-1)
    expect(visibleStrikes(rows, 0, 3).map((r) => r.strike)).toEqual([98, 99, 100])
    expect(visibleStrikes(rows, 4, 3).map((r) => r.strike)).toEqual([100, 101, 102])
    expect(visibleStrikes(rows, 3, 0)).toBe(rows)
  })
  it('displays missing values separately from real zero and avoids negative zero', () => {
    expect(price(0)).toBe('0.00')
    expect(price(null)).toBe('—')
    expect(ivText(null)).toBe('—')
    expect(ivText(0.235)).toBe('23.5%')
    expect(price(2.315)).toBe('2.315')
    expect(decimal(-0.00001, 3)).toBe('0.000')
  })
})
describe('local simulated entries', () => {
  it('captures the correct side and timestamp and disallows invalid quotes', () => {
    expect(createLeg(base, 'buy')).toMatchObject({ price: 2.6, quotedAt: 103 })
    expect(createLeg(base, 'sell')).toMatchObject({ price: 2.5, quotedAt: 102 })
    expect(quotedPrice({ ...base, bid: 0 }, 'sell')).toBeNull()
    expect(quotedPrice({ ...base, ask: NaN }, 'buy')).toBeNull()
    expect(quotedPrice({ ...base, bid: 3 }, 'buy')).toBeNull()
    expect(quotedPrice({ ...base, bid: 3 }, 'sell')).toBeNull()
    expect(createLeg({ ...base, multiplier: null, iv: 0, askTime: null }, 'buy')).toMatchObject({
      multiplier: 100,
      assumedMultiplier: true,
      iv: null,
      quotedAt: null,
    })
  })
  it('holds basis when adding quantity, changes side at the other price, and handles limits', () => {
    const first = applyQuote([], base, 'buy')!
    const second = applyQuote(first, { ...base, ask: 3.45 }, 'buy')!
    expect(first[0].quantity).toBe(1)
    expect(second[0]).toMatchObject({ price: 2.6, quantity: 2 })
    expect(applyQuote(second, base, 'sell')?.[0]).toMatchObject({
      side: 'sell',
      price: 2.5,
      quantity: 2,
    })
    expect(applyQuote([{ ...first[0], quantity: MAX_QUANTITY }], base, 'buy')).toBeNull()
    expect(applyQuote(first, { ...base, strike: 102 }, 'sell')).toBeNull()
    expect(
      applyQuote(
        contracts.slice(0, MAX_LEGS).map((c) => createLeg(c, 'buy')!),
        base,
        'buy',
      ),
    ).toBeNull()
  })
  it('constructs complete, executable-side example snapshots or none', () => {
    const c = buildExample(rows, 2, 'Iron condor')!
    expect(c.map((l) => [l.type, l.strike, l.side])).toEqual([
      ['put', 98, 'buy'],
      ['put', 99, 'sell'],
      ['call', 101, 'sell'],
      ['call', 102, 'buy'],
    ])
    expect(buildExample(rows, 4, 'Call spread')).toBeNull()
    expect(buildExample(rows, 0, 'Put spread')).toBeNull()
    expect(buildExample([{ strike: 100, call: base }], 0, 'Straddle')).toBeNull()
  })
  it('restores only bounded, nonduplicated session drafts', () => {
    const legs = buildExample(rows, 2, 'Call spread')!
    const restore = (items: unknown, key = 'demo|XYZ|2026-12-18') =>
      decodeDraft(JSON.stringify({ key, legs: items }), 'demo|XYZ|2026-12-18')
    expect(restore(legs)).toEqual(legs)
    expect(restore(legs, 'public|XYZ|2026-12-18')).toEqual([])
    expect(restore(legs, 'demo|ABC|2026-12-18')).toEqual([])
    expect(restore(legs, 'demo|XYZ|2026-12-24')).toEqual([])
    expect(decodeDraft('[broken', 'demo|XYZ|2026-12-18')).toEqual([])
    expect(restore([legs[0], legs[0]])).toEqual([])
    expect(restore([{ ...legs[0], quantity: 0 }])).toEqual([])
    expect(restore([{ ...legs[0], iv: '0.3' }])).toEqual([])
    expect(restore([{ ...legs[0], price: null }])).toEqual([])
  })
})
