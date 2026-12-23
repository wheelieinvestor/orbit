import type { Quote } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { percent, valid } from '../lib/format.ts'
import type { Watchlist } from '../lib/store.ts'

export const tapeLabels = { prices: 'Level II', depth: 'Market Depth', sales: 'Time & Sales' } as const
export const types = {
  quote: 'Quick quote',
  chart: 'Quick Chart',
  account: 'Account Info',
  dashboard: 'Dashboard',
  ...tapeLabels,
  flash: 'Market events',
  fx: 'FX Currency Map',
  list: 'Watchlist',
  leaders: 'Top movers',
  breadth: 'List breadth',
  news: 'News',
  notes: 'Scratch pad',
  clock: 'Market clock',
  messages: 'Message Center',
  scores: 'Phase Scores',
  describe: 'Chart Describer',
} as const
export type GadgetType = keyof typeof types
export const kinds = Object.keys(types) as GadgetType[]
export const maxGadgets = 15
export const maxNotes = 2048
export type MoversMode = 'Movers' | 'Gainers' | 'Losers'
export interface Gadget {
  id: number
  kind: GadgetType
  collapsed: boolean
  list?: string
  pin?: string
  notes?: string
  rank?: MoversMode
}

export function canAdd(items: Gadget[], kind: GadgetType) {
  return (
    items.length < maxGadgets &&
    (![
      'clock',
      'news',
      'messages',
      'scores',
      'describe',
      'chart',
      'account',
      'dashboard',
      'flash',
      'fx',
      ...Object.keys(tapeLabels),
    ].includes(kind) ||
      !items.some((i) => i.kind === kind))
  )
}

export function addGadget(
  items: Gadget[],
  kind: GadgetType,
  lists: Watchlist[],
  active: string,
): Gadget[] {
  if (!canAdd(items, kind)) return items
  let id = 1
  while (items.some((x) => x.id === id)) id++
  const next: Gadget = { id, kind, collapsed: false }
  if (kind === 'list') next.list = lists.find((l) => l.name !== active)?.name ?? active
  return [...items, next]
}

export function moveGadget(items: Gadget[], from: number, to: number) {
  if (
    from === to ||
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length
  )
    return items
  const moved = items.slice()
  moved.splice(to, 0, ...moved.splice(from, 1))
  return moved
}

// Keep stored preferences small and never restore quote data or arbitrary object fields.
export function readGadgets(raw: unknown): Gadget[] {
  if (!Array.isArray(raw)) return []
  const result: Gadget[] = []
  for (const row of raw.slice(0, maxGadgets)) {
    if (
      !row ||
      !Number.isInteger(row.id) ||
      row.id < 1 ||
      row.id > maxGadgets ||
      result.some((x) => x.id === row.id) ||
      !kinds.includes(row.kind) ||
      !canAdd(result, row.kind)
    )
      continue
    const item: Gadget = { id: row.id, kind: row.kind, collapsed: row.collapsed === true }
    if (item.kind === 'notes' && typeof row.notes === 'string') item.notes = row.notes.slice(0, maxNotes)
    if (item.kind === 'quote' && typeof row.pin === 'string' && isSymbol(row.pin)) item.pin = row.pin
    if (item.kind === 'leaders' && ['Movers', 'Gainers', 'Losers'].includes(row.rank))
      item.rank = row.rank
    if (
      ['list', 'leaders', 'breadth'].includes(item.kind) &&
      typeof row.list === 'string' &&
      row.list.length <= 64
    )
      item.list = row.list
    result.push(item)
  }
  return result
}

export function listStats(symbols: string[], quotes: Map<string, Quote>) {
  const covered: { symbol: string; last: number; move: number }[] = []
  let up = 0,
    down = 0
  for (const symbol of new Set(symbols)) {
    const q = quotes.get(symbol)
    if (q?.symbol !== symbol || !valid(q.last)) continue
    const move = percent(q)
    if (!valid(move)) continue
    covered.push({ symbol, last: q.last, move })
    if (move > 0) up++
    if (move < 0) down++
  }
  return { covered, up, down, flat: covered.length - up - down }
}

export function rankMovers(covered: ReturnType<typeof listStats>['covered'], mode: MoversMode) {
  const score = (n: number) => (mode === 'Movers' ? Math.abs(n) : mode === 'Gainers' ? n : -n)
  return covered
    .filter((x) => score(x.move) > 0)
    .sort((a, b) => score(b.move) - score(a.move) || a.symbol.localeCompare(b.symbol))
    .slice(0, 5)
}
