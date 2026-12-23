import { expect, test } from 'vitest'
import { DEMO_TIME as t, demoQuote } from '../src/fixtures/demo.ts'
import { emptyBook, markBook, STALE_SECONDS } from '../src/broker/engine.ts'
import { chartHoldings } from '../src/broker/chartPositions.ts'
import { expirationTime } from '../src/options/payoff.ts'
import { parseLedger } from '../src/options/paper.ts'

const q = demoQuote('NVDA')!
const book = {
  ...emptyBook('demo'),
  positions: [{ symbol: 'NVDA', averageCost: 100.005 / 3, quantity: 3, reserved: 1, realized: 0 }],
}
const ref = {
  id: 'base',
  underlying: 'NVDA',
  opened: t,
  expiry: '2027-01-15',
  legs: [
    {
      symbol: 'NVDA270115C00180000',
      type: 'call',
      strike: 180,
      side: 'buy',
      quantity: 2,
      price: 4.1,
      multiplier: 100,
      assumedMultiplier: false,
      iv: null,
      quotedAt: t,
    },
  ],
}
const lots = parseLedger([
  ref,
  { ...ref, id: 'later', opened: t + 20 },
  { ...ref, id: 'closed', exit: { at: t, net: 0 } },
  { ...ref, id: 'other', underlying: 'AAPL' },
  { ...ref, id: 'bad', legs: [] },
  { ...ref, id: 'copy' },
])

test('pills use the same residual basis as Monitor and never net separate open lots', () => {
  const expected = markBook(book, new Map([[q.symbol, q]])).positions[0]
  expect(chartHoldings('all', 'NVDA', book, lots, t, q)).toEqual({
    position: expected,
    markedAt: t,
    open: [ref, { ...ref, id: 'copy' }],
    count: 2,
  })
  expect(expected.available).toBe(2)
  expect(chartHoldings('shares', 'NVDA', book, lots, t, q).count).toBe(0)
  expect(chartHoldings('options', 'NVDA', book, lots, t, q).position).toBeUndefined()
  expect(chartHoldings('off', 'NVDA', book, lots, t, q)).toMatchObject({
    open: [],
    position: undefined,
    markedAt: null,
  })
  expect(chartHoldings('options', 'NVDA', book, lots, t + 20, q).count).toBe(3)
  expect(chartHoldings('options', 'NVDA', book, lots, expirationTime(ref.expiry), q).count).toBe(0)
})
test('stale, future, unrelated and bar-only prices leave all calculated mark fields empty', () => {
  const connected = { ...book, source: 'aries' as const }
  for (const quote of [
    null,
    { ...q, lastTime: null },
    { ...q, last: 0 },
    { ...q, lastTime: t + 1 },
    { ...q, lastTime: t - STALE_SECONDS - 1 },
    { ...q, closeDate: '2026-12-17' },
    demoQuote('AAPL'),
  ]) {
    const result = chartHoldings('shares', 'NVDA', connected, [], t, quote)
    expect(result.markedAt).toBeNull()
    expect(result.position).toMatchObject({
      marketValue: null,
      unrealized: null,
      openPercent: null,
      available: 2,
    })
  }
  expect(chartHoldings('all', 'NVDA', connected, [], t + STALE_SECONDS, q).markedAt).toBe(t)
  expect(chartHoldings('all', 'NVDA', book, [], t + 1, q).markedAt).toBeNull()
  expect(chartHoldings('shares', 'AMD', book, [], t, q).position).toBeUndefined()
})
