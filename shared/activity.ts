import { historyDate, type Series } from './optionHistory.ts'
import { isSymbol } from './symbols.ts'

export const boardSize = 100
export const activityPageLimit = 50
export const activitySymbolLimit = 20
export const unusualLimit = 250
export type ActivitySelection = {
  feed: 'board' | 'unusual'
  symbols: string[]
  from: string
  to: string
  page: number
}
export const activityKinds = ['Sweep', 'Block', 'Split', 'Large', 'Unusual', 'Other'] as const
export type ActivityKind = (typeof activityKinds)[number]
export type OptionPrint = {
  symbol: string
  contract: Series
  day: string
  time: string
  kind: ActivityKind
  size: number
  execution: 'Bid' | 'Ask' | 'Mid' | null
  value: number | null
  price: number | null
  bid: number | null
  ask: number | null
  spot: number | null
  volume: number | null
  interest: number | null
  trades: number | null
  venue: string | null
}
export interface OptionActivity {
  selection: ActivitySelection
  prints: OptionPrint[]
  skipped: number
  more: boolean
}
export function activityIssue(query: ActivitySelection, today: string) {
  const { feed, symbols, from, to, page } = query
  if (
    symbols.length > activitySymbolLimit ||
    !symbols.every(isSymbol) ||
    new Set(symbols).size !== symbols.length
  )
    return 'Choose up to ' + activitySymbolLimit + ' different tickers.'
  if (feed === 'unusual')
    return symbols.length === 1 && !from && !to && page === 0
      ? ''
      : 'Choose a single ticker for delayed activity.'
  if (feed !== 'board' || !Number.isInteger(page) || page < 0 || page >= activityPageLimit)
    return 'Choose a valid page.'
  if (!from && !to) return ''
  if (!historyDate(from) || !historyDate(to) || to > today || from > to)
    return 'Choose a valid date range ending on or before ' + today + '.'
  if (Date.parse(to) - Date.parse(from) > 30 * 86400000) return 'Choose a range of 31 days or fewer.'
  return ''
}
export function activityParams(selection: ActivitySelection) {
  const { feed, symbols, from, to, page } = selection
  return { feed, symbols: symbols.join(','), from, to, page: String(page) }
}
export function sameActivity(a: ActivitySelection, b: ActivitySelection) {
  return (
    a.feed === b.feed &&
    a.page === b.page &&
    a.from === b.from &&
    a.to === b.to &&
    a.symbols.join(',') === b.symbols.join(',')
  )
}
