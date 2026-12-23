import { expect, it } from 'vitest'
import { optionHistory, optionDefaults } from '../src/strategy/optionModel.ts'
import { modelValue, type Leg } from '../src/options/payoff.ts'

const call: Leg = {
  type: 'call',
  side: 'buy',
  strike: 100,
  symbol: 'TEST',
  quantity: 1,
  price: 3,
  multiplier: 100,
  assumedMultiplier: false,
  iv: 0.2,
  quotedAt: null,
}
const sold: Leg = { ...call, side: 'sell', strike: 110 }
const samples = Array.from({ length: 45 }, (_, i) => ({
  time: 1700000000 + 86400 * i,
  open: 100 + i,
  high: 121 + i,
  low: 99 + i,
  close: 120 + i + (i % 2),
  volume: 500,
}))
const fixed = { iv: 20, fee: 0, slip: 0, hold: 1, term: 1 }

it('reconstructs vertical spreads at fixed moneyness and settles at intrinsic value', () => {
  const model = optionHistory(samples.slice(0, 2), [call, sold], 100, fixed)
  expect(model.rows[0].mark).toBeCloseTo(1000)
  expect(model.rows[1].mark).toBeCloseTo(1010)
  const entry = modelValue('call', 100, 100, 1 / 252, 0.2) - modelValue('call', 100, 110, 1 / 252, 0.2)
  expect(model.rows[0].debit).toBeCloseTo(100 * entry)
  expect(model.rows[1].debit).toBeCloseTo(101 * entry)
  expect(model.winRate).toBe(100)
  expect(model.total).toBeCloseTo((10 - entry) * 201)
})
it('deducts per-leg fees and adverse spread on each side, including short positions', () => {
  const data = samples.slice(0, 4)
  const costs = { ...fixed, term: 21, hold: 3, fee: 1.25, slip: 2 }
  for (const side of ['buy', 'sell'] as const) {
    const leg = { ...call, quantity: 3, side }
    const model = optionHistory(data, [leg], 100, costs)
    const raw = optionHistory(data, [leg], 100, { ...costs, fee: 0, slip: 0 })
    expect(model.rows[0].fees).toBeCloseTo(7.5)
    expect(raw.total - model.total).toBeCloseTo(3 * 2 * 2 + 7.5)
    expect(model.rows[0].end).toBe(samples[2].time)
    expect(model.unused).toBe(1)
    if (side === 'sell') expect(model.drawdown).toBeCloseTo(model.total)
  }
  const expiration = optionHistory(data, [call], 100, { ...costs, term: 3 })
  expect(expiration.rows[0].fees).toBe(1.25)
  expect(expiration.rows[0].mark).toBeCloseTo(2200)
})
it('estimates volatility from completed pre-entry closes and ignores today’s staged premiums and IV', () => {
  const a = optionHistory(samples, [call], 100, optionDefaults)
  const b = optionHistory(
    samples.map((x, i) => (i < 21 ? x : { ...x, close: 99 })),
    [{ ...call, price: 700, iv: 3 }],
    100,
    optionDefaults,
  )
  expect(a.rows[0].start).toBe(samples[21].time)
  expect(a.rows[0].vol).toBeGreaterThan(0)
  expect(a.rows[0].debit).toEqual(b.rows[0].debit)
  expect(a.rows[0].mark).not.toEqual(b.rows[0].mark)
  const partial = optionHistory(samples.slice(0, 26), [call], 100, optionDefaults)
  expect(a.rows[0]).toEqual(partial.rows[0])
})
it('rejects missing inputs, insufficient history, invalid holds and invalid cost assumptions', () => {
  for (const s of [
    { hold: 0 },
    { term: 3, hold: 4 },
    { term: 300 },
    { slip: NaN },
    { fee: -1 },
    { iv: 0 },
  ]) {
    expect(() => optionHistory(samples, [call], 100, { ...optionDefaults, ...s })).toThrow()
  }
  expect(() => optionHistory(samples, [], 100, optionDefaults)).toThrow()
  expect(() => optionHistory(samples, [call], null, optionDefaults)).toThrow()
  expect(() => optionHistory(samples.slice(0, 25), [call], 100, optionDefaults)).toThrow()
})
