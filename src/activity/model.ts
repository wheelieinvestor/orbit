import type { OptionPrint } from '../../shared/activity.ts'
import type { OptionContract, Source } from '../../shared/model.ts'
import type { ScanTransfer } from '../desktop/derivativeScan.ts'
import { seriesRows, quotedPrice, positive } from '../options/chain.ts'
import { expirationTime } from '../options/payoff.ts'

export const columns = {
  symbol: 'Ticker',
  clock: 'Date / time',
  contract: 'Contract',
  kind: 'Activity',
  size: 'Contracts',
  price: 'Price',
  value: 'Value',
  bid: 'Bid',
  ask: 'Ask',
  execution: 'Est.',
  spot: 'Underlying',
  volume: 'Volume',
  interest: 'Open int.',
  ratio: 'Vol / OI',
  trades: 'Trades',
  venue: 'Venue',
  dte: 'DTE',
}
export type Column = keyof typeof columns
export const emptyFilters = {
  right: 'All',
  kind: 'All',
  execution: 'All',
  minSize: '',
  minValue: '',
  minRatio: '',
  maxDte: '',
  symbol: '',
}
export type Filters = typeof emptyFilters
export type Sort = { field: Column; ascending: boolean }
export function ratio(p: OptionPrint) {
  return p.interest && p.volume !== null ? p.volume / p.interest : null
}
export function dte(p: OptionPrint) {
  return Math.round((Date.parse(p.contract.expiry) - Date.parse(p.day)) / 86400000)
}
export function contractLabel(p: OptionPrint) {
  const { expiry, right, strike } = p.contract
  return expiry.slice(5).replace('-', '/') + '/' + expiry.slice(2, 4) + ' ' + strike + ' ' + right
}
const fieldValue = (p: OptionPrint, c: Column) => {
  switch (c) {
    case 'clock':
      return p.day + p.time
    case 'contract':
      return p.contract.code
    case 'ratio':
      return ratio(p)
    case 'dte':
      return dte(p)
    default:
      return p[c]
  }
}
export function invalidFilters(filters: Filters) {
  if ([filters.minSize, filters.maxDte].some((v) => v !== '' && !/^\d{1,12}$/.test(v))) return true
  return [filters.minValue, filters.minRatio].some(
    (v) => v !== '' && !/^\d{1,12}(?:\.\d{1,4})?$/.test(v),
  )
}
export function visibleRows(prints: OptionPrint[], f: Filters, sort: Sort): OptionPrint[] {
  if (invalidFilters(f)) return []
  const search = f.symbol.trim().toUpperCase()
  return prints
    .filter(
      (p) =>
        (!search || p.contract.code.includes(search) || p.symbol === search) &&
        (f.right === 'All' || p.contract.right === f.right) &&
        (f.kind === 'All' || p.kind === f.kind) &&
        (f.execution === 'All' || p.execution === f.execution) &&
        (!f.minSize || p.size >= Number(f.minSize)) &&
        (!f.minValue || (p.value !== null && p.value >= Number(f.minValue))) &&
        (!f.minRatio || (ratio(p) ?? -1) >= Number(f.minRatio)) &&
        (!f.maxDte || dte(p) <= Number(f.maxDte)),
    )
    .sort((a, b) => {
      const x = fieldValue(a, sort.field)
      const y = fieldValue(b, sort.field)
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
      return (sort.ascending ? 1 : -1) * (x > y ? 1 : x < y ? -1 : 0)
    })
}
export function activityTotals(rows: OptionPrint[]) {
  const calls = rows.reduce((n, r) => n + (r.contract.right === 'Call' ? r.size : 0), 0)
  const puts = rows.reduce((n, r) => n + (r.contract.right === 'Put' ? r.size : 0), 0)
  const count = rows.reduce((n, r) => n + (r.value === null ? 0 : 1), 0)
  const value = count ? rows.reduce((n, r) => n + (r.value ?? 0), 0) : null
  return { calls, puts, count, value, ratio: calls ? puts / calls : null }
}
// The activity endpoint does not supply multipliers or a current quote.
// A listed contract must independently prove every field before analysis.
export function exactTransfer(
  p: OptionPrint,
  source: Source,
  chain: OptionContract[],
  at: number,
  side: 'buy' | 'sell',
): ScanTransfer | null {
  const type = p.contract.right === 'Call' ? 'call' : 'put'
  const expiration = p.contract.expiry
  if (!Number.isFinite(at) || at <= 0 || !(expirationTime(expiration) > at)) return null
  const listed = seriesRows(chain, p.symbol, expiration).rows.find(
    (r) => r.strike === p.contract.strike,
  )?.[type]
  if (
    !listed ||
    listed.symbol !== p.contract.code ||
    !positive(listed.multiplier) ||
    !Number.isSafeInteger(listed.multiplier) ||
    !quotedPrice(listed, side)
  )
    return null
  return {
    source,
    symbol: p.symbol,
    family: 'Single',
    legs: [
      {
        symbol: listed.symbol,
        expiration,
        type,
        strike: listed.strike,
        side,
        quantity: 1,
        multiplier: listed.multiplier,
      },
    ],
  }
}

export function byContract(rows: OptionPrint[]) {
  const groups = new Map<string, OptionPrint[]>()
  for (const p of rows) {
    const id = p.symbol + '|' + p.contract.code
    const list = groups.get(id)
    if (list) list.push(p)
    else groups.set(id, [p])
  }
  return [...groups.entries()].map(([id, list]) => {
    const { count, value, calls, puts } = activityTotals(list)
    const size = calls + puts
    const weighted = list.some((p) => p.price === null)
      ? null
      : list.reduce((sum, p) => sum + p.price! * p.size, 0) / size
    const last = list.reduce((a, b) => (a.day + a.time > b.day + b.time ? a : b))
    return {
      id,
      list,
      latest: last.day + ' ' + last.time,
      weighted,
      size,
      prints: list.length,
      value: count === list.length ? value : null,
    }
  })
}
