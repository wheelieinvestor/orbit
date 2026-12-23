import { expect, it } from 'vitest'
import { activity, toCsv } from '../src/desktop/statement.ts'
import { emptyBook, type PaperOrder } from '../src/broker/engine.ts'

it('filters executions by New York fill date, excludes canceled and working orders and keeps signed proceeds', () => {
  const at = Date.parse('2026-12-19T00:30:00Z') / 1000
  const fill: PaperOrder = {
    id: 'z1',
    createdAt: at - 60,
    updatedAt: at,
    side: 'buy',
    symbol: 'AAPL',
    limitPrice: null,
    type: 'market',
    status: 'filled',
    quantity: 3,
    fillPrice: 12.3456,
    fee: 0,
  }
  const book = emptyBook('demo')
  book.orders = [
    fill,
    { ...fill, id: 'z2', side: 'sell', fillPrice: 13.22, quantity: 2 },
    { ...fill, id: 'z3', status: 'canceled', fillPrice: null },
    { ...fill, id: 'z4', status: 'working', fillPrice: null },
    { ...fill, id: 'z5', symbol: 'NVDA', updatedAt: at + 86400 },
  ]
  const one = activity(book, '2026-12-18', '2026-12-18', '')
  expect(one.rows).toHaveLength(2)
  expect(one.net).toBe(-10.5968)
  expect(activity(book, '', '', 'aapl')).toEqual(one)
  expect(activity(book, '2026-12-19', '', 'NVDA').debit).toBe(37.0368)
  expect(toCsv(one)).toContain('2026-12-18,AAPL,buy,market,3,12.3456,0,-37.0368')
  expect(toCsv(one).trim().split('\r\n')).toHaveLength(3)
})
