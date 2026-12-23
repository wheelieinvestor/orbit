import { expect, it } from 'vitest'
import { demoProvider, DEMO_TIME } from '../src/fixtures/demo.ts'
import { buildExample, seriesRows, closestStrike } from '../src/options/chain.ts'
import { lotPnl, parseLedger, quoteSpread } from '../src/options/paper.ts'
it('opens and closes all legs together at the selected sides, blocks stale or inconsistent quotes', async () => {
  const expiry = (await demoProvider.expirations('NVDA'))[0]
  const chain = await demoProvider.chain('NVDA', expiry)
  const { rows } = seriesRows(chain, 'NVDA', expiry)
  const legs = buildExample(rows, closestStrike(rows, 184), 'Call spread')!
  const book = new Map(chain.map((c) => [c.symbol, c]))
  const open = quoteSpread(legs, book, 'NVDA', expiry, 'demo', DEMO_TIME)!
  expect(open.fills).toHaveLength(2)
  const close = quoteSpread(open.fills, book, 'NVDA', expiry, 'demo', DEMO_TIME, true)!
  const lot = { id: 'demo', opened: DEMO_TIME, expiry, underlying: 'NVDA', legs: open.fills }
  expect(lotPnl(lot, close.net)).toBeLessThan(0)
  expect(parseLedger([lot, lot, { ...lot, id: 'broken', legs: [] }])).toEqual([lot])
  const key = legs[0].symbol,
    c = book.get(key)!
  for (const patch of [
    { askTime: DEMO_TIME + 1 },
    { bidTime: DEMO_TIME - 90 },
    { bid: 1e6 },
    { multiplier: null },
    { symbol: 'BAD' },
    { underlying: 'AAPL' },
    { expiration: '2026-12-01' },
  ]) {
    book.set(key, { ...c, ...patch })
    expect(quoteSpread(legs, book, 'NVDA', expiry, 'demo', DEMO_TIME)).toBeNull()
  }
  book.delete(key)
  expect(quoteSpread(legs, book, 'NVDA', expiry, 'demo', DEMO_TIME)).toBeNull()
})
