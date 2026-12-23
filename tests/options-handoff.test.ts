import { describe, it, expect } from 'vitest'
import { DEMO_TIME, demoChain } from '../src/fixtures/demo.ts'
import { columnsFor, parseSettings } from '../src/options/chainLayout.ts'
import {
  channelNumbers,
  contractBoard,
  exactQuote,
  quoteLeg,
  receives,
  sendColumns,
  target,
  type Channel,
} from '../src/options/contractLinks.ts'

const date = '2026-12-18'
const chain = demoChain('NVDA', date)
const call = chain.find((c) => c.type === 'call' && c.strike === 185)!
const put = chain.find((c) => c.type === 'put' && c.strike === 185)!
const id = target(call)!
describe('option link columns', () => {
  it('supports all nine action columns beside six regular columns and rejects unknown slots', () => {
    const original = parseSettings(null)
    function from(custom: string[]) {
      return parseSettings(
        JSON.stringify({ view: 'Custom 2', sets: { ...original.sets, 'Custom 2': custom } }),
      )
    }
    const columns = ['delta', 'theta', 'volume', 'iv', 'mid', 'openInterest', ...sendColumns]
    expect(columnsFor(from(columns), 320)).toEqual([...columns, 'bid', 'ask'])
    for (const invalid of [
      ['send0'],
      ['send10'],
      ['bid'],
      ['send01'],
      ['send1', 'send1'],
      [...columns, 'last'],
    ])
      expect(from(invalid)).toEqual(original)
    expect(columnsFor(from(['send9']), 1440)).toEqual(['send9', 'bid', 'ask'])
  })
  it('only transfers a confirmed identity, with no order, prices or side', () => {
    expect(id).toEqual({
      code: 'NVDA261218C00185000',
      underlying: 'NVDA',
      expiration: date,
      strike: 185,
      type: 'call',
      multiplier: 100,
    })
    expect(receives(id, { ...call, ask: 0.5 })).toBe(true)
    for (const invalid of [
      { ...call, expiration: '2026-12-24' },
      { ...call, symbol: 'bad' },
      { ...call, type: 'put' as const },
      { ...call, underlying: 'AAPL' },
      { ...call, strike: 200 },
      { ...call, multiplier: 0 },
    ]) {
      expect(target(invalid)).toBeNull()
    }
    const weekly = { ...call, symbol: 'SPXW261218C00185000', underlying: 'SPX' }
    expect(target(weekly)?.code).toBe(weekly.symbol)
  })
  it('never substitutes an adjacent strike, expiration, underlying or changed multiplier', () => {
    const map = new Map([[call.symbol, call]])
    expect(exactQuote(id, 'NVDA', date, map)).toBe(call)
    expect(exactQuote(id, 'NVDA', '2026-12-24', map)).toBeNull()
    expect(exactQuote(id, 'TSLA', date, map)).toBeNull()
    for (const changed of [
      put,
      { ...call, multiplier: null },
      { ...call, strike: 180 },
      { ...call, multiplier: 50 },
    ]) {
      expect(exactQuote(id, 'NVDA', date, new Map([[call.symbol, changed]]))).toBeNull()
      expect(quoteLeg(id, changed, 'buy', DEMO_TIME)).toBeNull()
    }
    expect(quoteLeg(id, { ...call, ask: 0.01 }, 'buy', DEMO_TIME)).toBeNull()
    expect(quoteLeg(id, { ...call, bidTime: DEMO_TIME + 6 }, 'sell', DEMO_TIME)).toBeNull()
    expect(quoteLeg(id, call, 'sell', DEMO_TIME + 86400 * 2)).toBeNull()
    expect(quoteLeg(id, call, 'sell', DEMO_TIME)).toMatchObject({ price: call.bid, side: 'sell' })
    expect(quoteLeg(id, call, 'buy', DEMO_TIME)).toMatchObject({ price: call.ask, side: 'buy' })
  })
  it('resolves a destination change and prevents stale clears from another window', () => {
    const board = contractBoard()
    let notifications = 0
    const stop = board.subscribe(() => notifications++)
    expect(board.send(10 as Channel, call)).toBe(false)
    for (const n of channelNumbers) expect(board.send(n, call)).toBe(true)
    expect(notifications).toBe(9)
    const old = board.current().targets[1]!
    board.send(1, put)
    board.clear(1, old)
    expect(board.current().targets[1]?.code).toBe(put.symbol)
    expect(board.current().targets[9]?.code).toBe(call.symbol)
    board.clear(1, board.current().targets[1]!)
    expect(board.current().selected).toBe(2)
    stop()
    board.reset()
    expect(board.current()).toEqual({ targets: {} })
    expect(notifications).toBe(11)
  })
})
