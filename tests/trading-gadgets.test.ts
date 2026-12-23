import { describe, expect, it } from 'vitest'
import { demoQuote, DEMO_TIME } from '../src/fixtures/demo.ts'
import { emptyBook } from '../src/broker/engine.ts'
import { addGadget, readGadgets } from '../src/desktop/gadgetModel.ts'
import {
  dashboardOrder,
  quickPane,
  readFields,
  paperInfo,
  paperFields,
} from '../src/desktop/sidebarDesk.ts'

describe('trading sidebar', () => {
  it('limits dedicated gadgets and ignores unauthenticated persisted attributes', () => {
    for (const kind of ['account', 'chart', 'dashboard'] as const) {
      const one = addGadget([], kind, [], '')
      expect(addGadget(one, kind, [], '')).toBe(one)
      expect(
        readGadgets([
          { ...one[0], key: 'untrusted', pin: 'stock', notes: 'private', chart: {} },
          { ...one[0], id: 2 },
        ]),
      ).toEqual(one)
    }
  })
  it('filters stored field lists and invalid chart links', () => {
    expect(readFields(['Fake', 'Open P/L', 'Cash', 'Cash'], paperFields, ['Cash'])).toEqual([
      'Open P/L',
      'Cash',
    ])
    expect(readFields([], paperFields, ['Cash'])).toEqual(['Cash'])
    expect(quickPane({ interval: 'seconds', session: '24h', group: 15, pinned: '=cmd' }, 2)).toEqual({
      interval: '1d',
      session: 'regular',
      group: 2,
      pinned: null,
    })
    expect(quickPane({ interval: '5m', session: 'extended', pinned: 'NVDA' }, 1)).toEqual({
      interval: '5m',
      session: 'extended',
      pinned: 'NVDA',
      group: 1,
    })
  })
  it('keeps reserved cash separate and suppresses partial marks', () => {
    const book = emptyBook('demo')
    book.cash = 50000.12
    book.reserved = 49990.1
    book.positions.push({ symbol: 'NVDA', averageCost: 160, quantity: 1, reserved: 1, realized: 0 })
    expect(paperInfo(book, new Map())).toMatchObject({
      'Available cash': 10.02,
      'Net liquidation': null,
      'Open P/L': null,
      Positions: 1,
    })
    expect(paperInfo(book, new Map([['NVDA', demoQuote('NVDA')!]]))).toMatchObject({
      'Net liquidation': 50184.84,
      'Open P/L': 24.72,
    })
  })
  it('only stages well-formed quantities on valid two-sided quotes with sufficient free capacity', () => {
    const book = emptyBook('demo')
    const q = demoQuote('NVDA')!
    const order = (
      v: string,
      side: 'buy' | 'sell' = 'buy',
      when = DEMO_TIME,
      quote = q,
      available = true,
    ) => dashboardOrder(book, quote, 'NVDA', side, v, when, available).intent
    expect(order('2')).toEqual({ symbol: 'NVDA', side: 'buy', price: q.ask, quantity: 2 })
    expect(order('2', 'sell')).toBeNull()
    for (const v of ['01', '1e2', '0', '-1', '2.5', '99999999', '1\n', '']) expect(order(v)).toBeNull()
    expect(order('2', 'buy', DEMO_TIME - 1)).toBeNull()
    expect(order('2', 'buy', DEMO_TIME, { ...q, symbol: 'AAPL' })).toBeNull()
    expect(order('2', 'buy', DEMO_TIME, q, false)).toBeNull()
    book.positions.push({ symbol: 'NVDA', averageCost: 170, quantity: 5, reserved: 3, realized: 0 })
    expect(order('2', 'sell')).toMatchObject({ side: 'sell', price: q.bid })
    expect(order('3', 'sell')).toBeNull()
    expect(book.orders).toEqual([])
  })
})
