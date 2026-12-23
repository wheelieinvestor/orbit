import { money, signed, tone, unitPrice } from '../lib/format.ts'
import { type ColumnSet, readSets } from '../lib/quoteColumns.ts'

export const positionHead = {
  quantity: 'Qty',
  reserved: 'Reserved',
  available: 'Available',
  averageCost: 'Avg cost',
  costBasis: 'Cost basis',
  last: 'Last',
  marketValue: 'Market value',
  day: 'Day P/L',
  unrealized: 'Open P/L',
  openPercent: 'Open P/L %',
  realized: 'Realized',
}

export type PositionColumn = keyof typeof positionHead
export const basicColumns: PositionColumn[] = [
  'quantity',
  'reserved',
  'averageCost',
  'last',
  'marketValue',
  'day',
  'unrealized',
  'realized',
]
export const defaultColumns: PositionColumn[] = [...basicColumns, 'openPercent']
export const paperSets: ColumnSet<PositionColumn>[] = [
  { name: 'Standard', columns: defaultColumns },
  { name: 'Compact', columns: basicColumns },
  { name: 'Profit and loss', columns: ['quantity', 'day', 'unrealized', 'openPercent', 'realized'] },
  {
    name: 'Availability',
    columns: ['quantity', 'available', 'reserved', 'averageCost', 'costBasis', 'last'],
  },
]

export function validPositionColumns(data: unknown): data is PositionColumn[] {
  return (
    Array.isArray(data) &&
    data.length > 0 &&
    data.length <= Object.keys(positionHead).length &&
    new Set(data).size === data.length &&
    data.every((k) => typeof k === 'string' && Object.hasOwn(positionHead, k))
  )
}
export function readPositionColumns(data: unknown): PositionColumn[] {
  return validPositionColumns(data) ? data : defaultColumns
}
export function readPaperSets(data: unknown) {
  return readSets(data, paperSets, validPositionColumns)
}

export const columnTips: Partial<Record<PositionColumn, string>> = {
  available: 'Shares available to sell after working reservations',
  day: 'Change since the prior close, including fills this session',
  unrealized: 'Value at the last price minus remaining cost basis',
  openPercent: 'Open P/L divided by the cost basis of remaining shares',
  realized: 'Realized P/L during this open holding period',
  costBasis: 'Average cost times remaining shares, including reserved shares',
}

export function positionCell(column: PositionColumn, value: number | null) {
  switch (column) {
    case 'averageCost':
    case 'last':
      return { text: unitPrice(value) }
    case 'marketValue':
    case 'costBasis':
      return { text: money(value) }
    case 'openPercent':
    case 'day':
    case 'unrealized':
    case 'realized':
      return { text: signed(value, column === 'openPercent' ? '%' : ''), className: tone(value) }
    default:
      return { text: value }
  }
}
