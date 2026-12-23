import type { Source } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import type { PaperOrder } from '../broker/engine.ts'

// Notes keep the terms of one confirmed paper execution. Never retain the order,
// its surrounding book, a quote, or an account object in the journal.
export type PaperFill = {
  source: Source
  orderId: string
  symbol: string
  side: 'buy' | 'sell'
  quantity: number
  price: number
  at: number
}

export function parseFill(raw: unknown, source?: Source): PaperFill | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const { source: feed, orderId, symbol, side, quantity, price, at } = raw as Record<string, unknown>
  if (
    (feed !== 'demo' && feed !== 'aries' && feed !== 'public') ||
    (source !== undefined && source !== feed) ||
    typeof orderId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,96}$/.test(orderId) ||
    !isSymbol(symbol) ||
    (side !== 'buy' && side !== 'sell') ||
    typeof quantity !== 'number' ||
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    typeof price !== 'number' ||
    price <= 0 ||
    !Number.isSafeInteger(Math.round(price * 1e4)) ||
    Math.round(price * 1e4) / 1e4 !== price ||
    typeof at !== 'number' ||
    !Number.isSafeInteger(at) ||
    at <= 0 ||
    at >= 1e10
  )
    return
  return { source: feed, orderId, symbol, side, quantity, price, at }
}

export function paperFill(source: Source, order: PaperOrder) {
  if (order.status !== 'filled') return
  return parseFill({
    source,
    orderId: order.id,
    symbol: order.symbol,
    side: order.side,
    quantity: order.quantity,
    price: order.fillPrice,
    at: order.updatedAt,
  })
}

// Row positions change after each submission. The demo clock can also repeat
// after a reset. Use the persistent order ID and compare the full snapshot.
export function fillKey(fill: PaperFill) {
  const { source, orderId, symbol, side, quantity, price, at } = fill
  return JSON.stringify([source, orderId, symbol, side, quantity, price, at])
}
