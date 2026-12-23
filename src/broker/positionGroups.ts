import { isSymbol } from '../../shared/symbols.ts'
import { groupOf } from '../discovery/market.ts'
import { groupedLabel, type Industries } from '../discovery/industry.ts'
import { valid } from '../lib/format.ts'
import type { markBook } from './engine.ts'
import type { PositionColumn } from './positionColumns.ts'

export const ungrouped = 'Ungrouped'
export const groupLimit = 16
export const groupModes = ['none', 'category', 'custom', 'sector', 'industry'] as const
export type GroupMode = (typeof groupModes)[number]
export type Groups = {
  mode: GroupMode
  names: string[]
  assignments: Record<string, string>
  ticks: boolean
}
export type Marked = ReturnType<typeof markBook>['positions'][number] & { day: number | null }
export type Weight = { beta: number | null; shares: number | null; reason: string; n: number }
export type DisplayPosition = Marked & Weight
export type SortColumn = 'symbol' | PositionColumn | 'beta' | 'shares'
export function groupIssue(name: string, names: string[], previous?: string) {
  const value = name.trim()
  if (!value || value.length > 32 || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(value))
    return 'Enter a group name up to 32 characters.'
  if (!previous && names.length >= groupLimit)
    return 'Remove a group first. The limit is ' + groupLimit + '.'
  if (
    [ungrouped, ...names.filter((n) => n !== previous)].some(
      (n) => n.toLowerCase() === value.toLowerCase(),
    )
  )
    return 'That group name is in use.'
  return ''
}
export function readGroups(value: unknown): Groups {
  const v = value as Partial<Groups> | null
  const mode = v?.mode && groupModes.includes(v.mode) ? v.mode : 'none'
  const names: string[] = []
  if (Array.isArray(v?.names))
    for (const n of v.names.slice(0, groupLimit)) {
      if (typeof n === 'string' && !groupIssue(n, names)) names.push(n.trim())
    }
  const assignments: Record<string, string> = {}
  if (v?.assignments && typeof v.assignments === 'object' && !Array.isArray(v.assignments)) {
    for (const [symbol, name] of Object.entries(v.assignments).slice(0, 500)) {
      if (isSymbol(symbol) && names.includes(name)) assignments[symbol] = name
    }
  }
  return { mode, names, assignments, ticks: v?.ticks === true }
}
export function editGroup(groups: Groups, previous: string, next: string | null) {
  if (!groups.names.includes(previous) || (next !== null && groupIssue(next, groups.names, previous)))
    return groups
  const name = next?.trim()
  const names = groups.names.flatMap((n) => (n !== previous ? [n] : name ? [name] : []))
  const assignments: Record<string, string> = {}
  for (const [s, v] of Object.entries(groups.assignments)) {
    if (v !== previous) assignments[s] = v
    else if (name) assignments[s] = name
  }
  return { ...groups, names, assignments }
}
export function groupedPositions<T extends { symbol: string }>(
  rows: T[],
  settings: Groups,
  labels: Industries = new Map(),
) {
  const { mode, names, assignments } = settings
  const result = new Map<string, T[]>()
  if (mode === 'custom') for (const name of names) result.set(name, [])
  for (const row of rows) {
    const name =
      mode === 'sector' || mode === 'industry'
        ? groupedLabel(labels, row.symbol, mode)
        : mode === 'category'
          ? groupOf(row.symbol)
          : mode === 'custom'
            ? (assignments[row.symbol] ?? ungrouped)
            : ''
    const group = result.get(name) ?? []
    group.push(row)
    result.set(name, group)
  }
  return [...result].filter(([, group]) => group.length)
}
export function comparePositions(
  a: DisplayPosition,
  b: DisplayPosition,
  key: SortColumn,
  ascending: boolean,
) {
  const x = a[key],
    y = b[key]
  if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1
  return (ascending ? 1 : -1) * (x === y ? 0 : x < y ? -1 : 1)
}
function total(rows: DisplayPosition[], key: PositionColumn | 'shares') {
  if (!rows.length) return null
  let n = 0
  for (const row of rows) {
    const value = row[key]
    if (!valid(value)) return null
    n += value
  }
  return valid(n) ? n : null
}
export function aggregate(rows: DisplayPosition[], key: Exclude<SortColumn, 'symbol'>): number | null {
  switch (key) {
    case 'last':
    case 'averageCost':
    case 'quantity':
    case 'available':
    case 'reserved':
      return null
    case 'openPercent': {
      const basis = total(rows, 'costBasis'),
        profit = total(rows, 'unrealized')
      return basis && profit != null ? (100 * profit) / basis : null
    }
    case 'beta': {
      const value = total(rows, 'marketValue')
      if (!value || !rows.every((r) => valid(r.beta))) return null
      const dollars = rows.reduce((sum, r) => sum + r.marketValue! * r.beta!, 0)
      return valid(dollars / value) ? dollars / value : null
    }
    default:
      return total(rows, key)
  }
}
