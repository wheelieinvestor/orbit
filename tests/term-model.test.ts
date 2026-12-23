import { it, expect } from 'vitest'
import { demoChain, DEMO_TIME, demoProvider } from '../src/fixtures/demo.ts'
import {
  resolveTransfer,
  termEstimate,
  slicePrice,
  termGrid,
  netCost,
  frontTime,
  type DatedLeg,
} from '../src/options/termModel.ts'
import { scenarioPnl, YEAR_SECONDS, expirationTime } from '../src/options/payoff.ts'
import type { ScanTransfer } from '../src/desktop/derivativeScan.ts'
const model = { flatIv: 0.32, rate: 0.04, yieldRate: 0, ivShift: 0 }
const front: DatedLeg = {
  symbol: 'F',
  strike: 100,
  type: 'call',
  side: 'sell',
  price: 1,
  multiplier: 100,
  assumedMultiplier: false,
  quantity: 1,
  iv: 0.35,
  quotedAt: null,
  expiration: '2027-01-15',
}
const back: DatedLeg = { ...front, symbol: 'B', price: 3, side: 'buy', expiration: '2027-02-19' }
it('at the first expiration the second leg keeps its own time value and the expired leg is intrinsic', () => {
  const legs = [front, back],
    when = frontTime(legs)
  expect(netCost(legs)).toBe(200)
  const later = scenarioPnl([back], 100, {
    ...model,
    years: (expirationTime(back.expiration) - when) / YEAR_SECONDS,
  })!
  const result = termEstimate(legs, 100, when, model)
  expect(result?.pnl).toBeCloseTo(100 + later, 8)
  expect(result?.pnl).toBeGreaterThan(-200)
  expect(result?.greeks).toBeNull()
  expect(termEstimate(legs, 100, when + 1, model)).toBeNull()
  expect(termEstimate([front, { ...back, iv: null }], 100, when, { ...model, flatIv: null })).toBeNull()
  expect(termGrid(legs, 105, when - 86400, model, 0.1).find((v) => v.price === 100)?.front).toBeCloseTo(
    100 + later,
    8,
  )
})
it('scales price, point, percent and volatility moves and refuses unavailable or invalid slices', () => {
  for (const [kind, value] of [
    ['Price', 220],
    ['% move', 10],
    ['$ move', 20],
    ['σ move', 2],
  ] as const)
    expect(slicePrice({ kind, value }, 200, 10)).toBeCloseTo(220)
  expect(slicePrice({ kind: 'σ move', value: 1 }, 200, null)).toBeNull()
  expect(slicePrice({ kind: '% move', value: -101 }, 200, 10)).toBeNull()
})
it('rebuilds a scanner reference at current prices and rejects mismatches, crossed, expired, duplicate and ambiguous legs', async () => {
  const [date] = await demoProvider.expirations('NVDA')
  const c = demoChain('NVDA', date).find((c) => c.strike === 185 && c.type === 'call')!
  const { symbol, type, strike, expiration } = c
  const request: ScanTransfer = {
    source: 'demo',
    symbol: 'NVDA',
    family: 'Single',
    legs: [{ symbol, type, strike, expiration, side: 'buy', quantity: 2, multiplier: 100 }],
  }
  const get = (req = request, cs = [c]) =>
    resolveTransfer(req, 'demo', 'NVDA', new Map([[date, cs]]), DEMO_TIME)
  expect(get()?.[0]).toMatchObject({ quantity: 2, price: c.ask, symbol, expiration })
  expect(get({ ...request, source: 'aries' })).toBeNull()
  expect(get({ ...request, legs: [...request.legs, ...request.legs] })).toBeNull()
  expect(get(request, [c, { ...c, symbol: 'wrong' }])).toBeNull()
  for (const patch of [
    { symbol: 'wrong' },
    { strike: 100 },
    { type: 'put' as const },
    { expiration: '2028-12-21' },
    { underlying: 'AMD' },
    { multiplier: 50 },
    { ask: null },
    { bid: c.ask! + 1 },
  ]) {
    expect(get(request, [{ ...c, ...patch }])).toBeNull()
  }
  expect(
    resolveTransfer(request, 'demo', 'NVDA', new Map([[date, [c]]]), expirationTime(date)),
  ).toBeNull()
})
