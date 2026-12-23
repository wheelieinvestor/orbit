import { quoteFields, type WatchField } from './store.ts'

export const quoteViews = ['Table', 'Cards', 'Compact', 'Heatmap'] as const
export type QuoteView = (typeof quoteViews)[number]
export const maxColumns = 12
export const maxColumnSets = 24
export type ColumnSet<T extends string> = { name: string; columns: T[] }
export type QuoteColumnSet = ColumnSet<WatchField>
export type QuoteSort = 'symbol' | WatchField | 'custom'
export interface QuoteLayout {
  columns: WatchField[]
  view: QuoteView
  sort: QuoteSort
  ascending: boolean
}
export const defaults: QuoteColumnSet[] = [
  {
    name: 'Standard',
    columns: ['last', 'net', 'change', 'bid', 'ask', 'spreadPct', 'volume', 'lastTime', 'low', 'high'],
  },
  {
    name: 'Liquidity',
    columns: [
      'bid',
      'ask',
      'mark',
      'spread',
      'spreadPct',
      'bidSize',
      'askSize',
      'imbalance',
      'volume',
      'lastTime',
    ],
  },
  {
    name: 'Day range',
    columns: [
      'last',
      'location',
      'low',
      'high',
      'range',
      'belowHigh',
      'aboveLow',
      'open',
      'prev',
      'gap',
      'fromOpen',
    ],
  },
  {
    name: 'Momentum',
    columns: ['change', 'volume', 'last', 'net', 'turnover', 'gap', 'fromOpen', 'location'],
  },
]

function validColumns(raw: unknown): raw is WatchField[] {
  return (
    Array.isArray(raw) &&
    raw.length >= 2 &&
    raw.length <= maxColumns &&
    new Set(raw).size === raw.length &&
    raw.every((k) => quoteFields.includes(k))
  )
}
export function readQuoteLayout(raw: unknown, phone: boolean): QuoteLayout {
  const item = (raw && typeof raw === 'object' ? raw : {}) as Partial<QuoteLayout>
  const columns = validColumns(item.columns) ? item.columns : defaults[0].columns
  const view = item.view && quoteViews.includes(item.view) ? item.view : phone ? 'Cards' : 'Table'
  const sort =
    item.sort === 'symbol' || (item.sort && item.sort !== 'custom' && columns.includes(item.sort))
      ? item.sort
      : columns.includes('change')
        ? 'change'
        : columns[0]
  return { view, columns, sort, ascending: item.sort === sort && item.ascending === true }
}
export function columnName(raw: unknown) {
  return typeof raw === 'string' && raw.length <= 36 && !/[\p{Cc}\p{Cf}]/u.test(raw) ? raw.trim() : ''
}
export function readSets<T extends string>(
  raw: unknown,
  presets: ColumnSet<T>[],
  valid: (data: unknown) => data is T[],
): ColumnSet<T>[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set(presets.map((d) => d.name.toLowerCase()))
  const sets: ColumnSet<T>[] = []
  for (const item of raw.slice(0, maxColumnSets)) {
    const name = columnName(item?.name)
    if (!name || seen.has(name.toLowerCase()) || !valid(item.columns)) continue
    sets.push({ name, columns: item.columns })
    seen.add(name.toLowerCase())
  }
  return sets
}
export function readColumnSets(raw: unknown) {
  return readSets(raw, defaults, validColumns)
}
export function reordered<T extends string>(columns: T[], from: number, to: number) {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= columns.length ||
    to >= columns.length
  )
    return columns
  const next = columns.slice()
  next.splice(to, 0, ...next.splice(from, 1))
  return next
}
