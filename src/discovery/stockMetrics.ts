import type { Quote } from '../../shared/model.ts'
import type { Row } from './market.ts'
import type { Measure } from './criteria.ts'
import { valid } from '../lib/format.ts'
import { metrics } from '../../shared/comparison.ts'
import { sizzleFields, type SizzleSnapshot } from './sizzle.ts'

export const quoteFields = {
  last: { label: 'Last price ($)' },
  pct: { label: 'Day change (%)', signed: true },
  delta: { label: 'Net change ($)', signed: true },
  volume: { label: 'Volume', whole: true },
  spread: { label: 'Spread (%)' },
  dollars: { label: 'Spread ($)' },
  bid: { label: 'Bid ($)' },
  ask: { label: 'Ask ($)' },
  mark: { label: 'Midpoint ($)' },
  bidSize: { label: 'Bid size', whole: true },
  askSize: { label: 'Ask size', whole: true },
  imbalance: { label: 'Size imbalance (%)', signed: true },
  turnover: { label: 'Last × volume ($)' },
  prev: { label: 'Previous close ($)' },
  open: { label: 'Open ($)' },
  high: { label: 'High ($)' },
  low: { label: 'Low ($)' },
  gap: { label: 'Opening gap (%)', signed: true },
  fromOpen: { label: 'Since open (%)', signed: true },
  range: { label: 'Day range ($)' },
  location: { label: 'Position in range (%)' },
  belowHigh: { label: 'Below high (%)' },
  aboveLow: { label: 'Above low (%)' },
} as const satisfies Record<string, Measure>
export type RatioField = (typeof metrics.ratios)[number][0]
export const ratioFields = Object.fromEntries(
  metrics.ratios.map(([field, label, unit]) => [
    field,
    {
      label: label + (unit === 'multiple' ? ' (×)' : ''),
      whole: unit === 'shares' || unit === 'amount',
      signed:
        field !== 'marketCap' &&
        field !== 'averageVolume' &&
        field !== 'dividendYield' &&
        field !== 'price',
    },
  ]),
) as Record<RatioField, Measure>
export const providerFields = { ...quoteFields, ...ratioFields }
export const fileFields = { ...quoteFields, ...sizzleFields }
export const stockFields = { ...providerFields, ...sizzleFields }
export const ratioField = (field: string): field is RatioField => Object.hasOwn(ratioFields, field)
export type StockField = keyof typeof stockFields
export type StockRow = Row & {
  metrics?: Partial<Record<StockField, number | null>>
  optionWindow?: SizzleSnapshot
}
const positive = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
const size = (v: number | null) => (valid(v) && Number.isSafeInteger(v) && v >= 0 ? v : null)
export function stockMetrics(q: Quote, last: number) {
  const high = positive(q.high),
    low = positive(q.low),
    open = positive(q.open),
    prev = positive(q.previousClose)
  const bid = q.closeDate ? null : positive(q.bid),
    ask = q.closeDate ? null : positive(q.ask)
  const validBook = bid !== null && ask !== null && bid <= ask
  const bidSize = bid ? size(q.bidSize) : null,
    askSize = ask ? size(q.askSize) : null
  const range = high !== null && low !== null && high >= low ? high - low : null
  return {
    open,
    high,
    low,
    prev,
    bidSize,
    askSize,
    mark: validBook ? bid + (ask - bid) / 2 : null,
    dollars: validBook ? ask - bid : null,
    imbalance:
      validBook && bidSize !== null && askSize !== null && bidSize + askSize > 0
        ? (100 * (bidSize - askSize)) / (bidSize + askSize)
        : null,
    turnover: valid(q.volume) && q.volume >= 0 ? last * q.volume : null,
    gap: open && prev ? (100 * (open - prev)) / prev : null,
    fromOpen: open ? (100 * (last - open)) / open : null,
    range,
    location: range && low && high && last >= low && last <= high ? (100 * (last - low)) / range : null,
    belowHigh: high && last <= high ? (100 * (high - last)) / high : null,
    aboveLow: low && last >= low ? (100 * (last - low)) / low : null,
  }
}

export function stockMetric(row: StockRow, field: StockField) {
  const v =
    field === 'last' ||
    field === 'pct' ||
    field === 'delta' ||
    field === 'volume' ||
    field === 'bid' ||
    field === 'ask' ||
    field === 'spread'
      ? row[field]
      : row.metrics?.[field]
  if (!valid(v)) return null
  if (ratioField(field) || Object.hasOwn(sizzleFields, field)) return v
  // Suppress artifacts in derived numbers such as a $0.10 spread.
  return Number(v.toPrecision(14))
}
