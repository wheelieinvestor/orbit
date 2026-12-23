import type { Quote } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import type { Sort, WatchField, Watchlist, Workspace } from './store.ts'
import { stockFields, stockMetrics } from '../discovery/stockMetrics.ts'
import { change, compact, percent, signed, time, tone, unitPrice, valid } from './format.ts'

const headers: Record<WatchField, string> = {
  last: 'Last',
  change: 'Chg %',
  net: 'Net',
  volume: 'Volume',
  bid: 'Bid',
  ask: 'Ask',
  spread: 'Spread',
  mark: 'Mark',
  spreadPct: 'Sprd %',
  bidSize: 'Bid qty',
  askSize: 'Ask qty',
  imbalance: 'Size Δ %',
  turnover: 'Last × V',
  prev: 'Prev',
  open: 'Open',
  high: 'High',
  low: 'Low',
  gap: 'Gap %',
  fromOpen: 'Open %',
  range: 'Range',
  location: 'Pos %',
  belowHigh: 'Off high',
  aboveLow: 'Off low',
  lastTime: 'Time ET',
}
export function watchLabel(field: WatchField, closed: boolean) {
  return field === 'last' && closed ? 'Close' : headers[field]
}

export function fieldName(field: WatchField, closed = false) {
  switch (field) {
    case 'last':
      return closed ? 'Session close' : 'Last price'
    case 'net':
      return stockFields.delta.label
    case 'change':
      return stockFields.pct.label
    case 'mark':
      return 'Mark (midpoint)'
    case 'bid':
      return 'Bid'
    case 'ask':
      return 'Ask'
    case 'spread':
      return stockFields.dollars.label
    case 'spreadPct':
      return stockFields.spread.label
    case 'lastTime':
      return 'Trade time (ET)'
    default:
      return stockFields[field].label
  }
}

const positive = (v: number | null) => (valid(v) && v > 0 ? v : null)
const midpointFormat = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 5,
})

// Both the displayed cell and its sort key must agree on which observations exist.
export function watchValue(field: WatchField, q: Quote | undefined): number | null {
  if (!q) return null
  if (field === 'volume') return valid(q.volume) && q.volume >= 0 ? q.volume : null
  if (field === 'last') return positive(q.last)
  if (field === 'net' || field === 'change') {
    if (!positive(q.last)) return null
    const value = field === 'net' ? change(q) : percent(q)
    return valid(value) ? value : null
  }
  if (field === 'lastTime')
    return !q.closeDate && valid(q.lastTime) && q.lastTime > 0 && q.lastTime < 253402300800
      ? q.lastTime
      : null
  if (field === 'bid') return q.closeDate ? null : positive(q.bid)
  if (field === 'ask') return q.closeDate ? null : positive(q.ask)
  const metrics = stockMetrics(q, positive(q.last) ?? NaN)
  const value =
    field === 'spreadPct'
      ? metrics.mark && metrics.dollars !== null
        ? (metrics.dollars / metrics.mark) * 100
        : null
      : metrics[field === 'spread' ? 'dollars' : field]
  return valid(value) ? value : null
}

const signedPercent = (field: WatchField) =>
  field === 'change' || field === 'gap' || field === 'fromOpen' || field === 'imbalance'
export function watchTone(field: WatchField, value: number | null) {
  return field === 'net' || signedPercent(field) ? tone(value) : ''
}
export function watchText(field: WatchField, value: number | null) {
  if (!valid(value)) return '—'
  if (field === 'volume' || field === 'bidSize' || field === 'askSize') return compact(value)
  if (field === 'turnover') return '$' + compact(value)
  if (field === 'lastTime') return time(value)
  if (signedPercent(field)) return signed(value, '%')
  if (field === 'spreadPct' || field === 'location' || field === 'belowHigh' || field === 'aboveLow')
    return unitPrice(value) + '%'
  if (field === 'net') return (value > 0 ? '+' : value < 0 ? '−' : '') + unitPrice(Math.abs(value))
  if (field === 'mark') return midpointFormat.format(value)
  return unitPrice(value)
}

export function columnPatch(
  columns: Workspace['columns'],
  sort: Sort,
): Pick<Workspace, 'columns' | 'sort'> {
  const visible = sort.key === 'manual' || sort.key === 'symbol' || columns.includes(sort.key)
  return { columns, sort: visible ? sort : { key: 'manual', direction: 1 } }
}

export function sortedSymbols(
  symbols: string[],
  { key, direction }: Sort,
  quotes: ReadonlyMap<string, Quote>,
) {
  if (key === 'manual') return symbols
  if (key === 'symbol') return [...symbols].sort((a, b) => a.localeCompare(b) * direction)
  const values = new Map(
    symbols.map((symbol) => {
      const quote = quotes.get(symbol)
      return [symbol, watchValue(key, quote?.symbol === symbol ? quote : undefined)]
    }),
  )
  return [...symbols].sort((a, b) => {
    const x = values.get(a),
      y = values.get(b)
    if (!valid(x) || !valid(y)) return Number(!valid(x)) - Number(!valid(y))
    return (x - y) * direction
  })
}

export function nextSymbol(symbol: string, items: string[], dir: 1 | -1) {
  if (!items.length) return symbol
  const i = items.indexOf(symbol)
  return items[
    i === -1 ? (dir === 1 ? 0 : items.length - 1) : Math.min(items.length - 1, Math.max(0, i + dir))
  ]
}
export function validateList(name: string, lists: Watchlist[], symbols: string[], previous?: string) {
  if (!name.trim() || name.trim().length > 36) return 'Enter a name up to 36 characters.'
  if (lists.length >= 24 && !previous) return 'There are already 24 watchlists.'
  if (lists.some((l) => l.name !== previous && l.name.toLowerCase() === name.trim().toLowerCase()))
    return 'A watchlist with this name already exists.'
  if (!symbols.every(isSymbol)) return 'Use valid tickers separated by commas or spaces.'
  if (new Set(symbols).size > 50) return 'Use up to 50 symbols per watchlist.'
  return ''
}
