import type { PaperBook } from '../broker/engine.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { isSymbol } from '../../shared/symbols.ts'

export function activity(book: PaperBook, from: string, to: string, filter: string) {
  const ticker = filter.toUpperCase().trim()
  const rows = book.orders.flatMap((order, i) => {
    if (order.status !== 'filled' || order.fillPrice === null || !isSymbol(order.symbol)) return []
    const day = tradingDay(order.updatedAt)
    if ((from && day < from) || (to && day > to) || (ticker && ticker !== order.symbol)) return []
    const total = Math.round(order.fillPrice * 1e4) * order.quantity
    return [
      {
        day,
        at: order.updatedAt,
        sequence: i,
        symbol: order.symbol,
        side: order.side,
        type: order.type,
        quantity: order.quantity,
        price: order.fillPrice,
        fee: order.fee,
        cash: ((order.side === 'buy' ? -total : total) - Math.round(order.fee * 1e4)) / 1e4,
      },
    ]
  })
  rows.sort((x, y) => y.at - x.at || x.sequence - y.sequence)
  const sum = (side: 'buy' | 'sell') =>
    rows.filter((x) => x.side === side).reduce((n, r) => n + Math.round(r.cash * 1e4), 0) / 1e4
  const credit = sum('sell'),
    debit = -sum('buy')
  return { rows, credit, debit, net: Math.round((credit - debit) * 1e4) / 1e4 }
}
export type Activity = ReturnType<typeof activity>
export function toCsv(data: Activity) {
  const lines = data.rows.map((x) =>
    [
      new Date(x.at * 1000).toISOString(),
      x.day,
      x.symbol,
      x.side,
      x.type,
      x.quantity,
      x.price,
      x.fee,
      x.cash,
    ].join(','),
  )
  return (
    [
      'Time UTC,Trade date ET,Symbol,Side,Order type,Quantity,Price USD,Fee USD,Cash change USD',
      ...lines,
    ].join('\r\n') + '\r\n'
  )
}
