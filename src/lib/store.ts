import { defaultDocks, parseDocks, type DockSettings } from '../desktop/docks.ts'
import { deviceStorage, classicStart } from './deviceStorage.ts'
import { useState, useEffect } from 'react'
import type { Interval, Session, Source } from '../../shared/model.ts'
import { isSymbol, intervals } from '../../shared/symbols.ts'
export const lists = {
  Leaders: [
    'NVDA',
    'AAPL',
    'MSFT',
    'TSLA',
    'AMZN',
    'META',
    'GOOGL',
    'AMD',
    'AVGO',
    'PLTR',
    'NFLX',
    'COIN',
    'MSTR',
    'SOXL',
  ],
  'Indices & ETFs': [
    'SPY',
    'QQQ',
    'DIA',
    'IWM',
    'SPX',
    'VIX',
    'NDX',
    'RSP',
    'GLD',
    'TLT',
    'SMH',
    'SOXX',
    'TQQQ',
    'SQQQ',
  ],
  Sectors: ['XLK', 'XLC', 'XLY', 'XLF', 'XLE', 'XLV', 'XLU', 'XLI', 'XLB', 'XLP', 'XLRE'],
  Semiconductors: ['NVDA', 'AMD', 'AVGO', 'INTC', 'MU', 'ARM', 'SMH', 'SOXL', 'SOXX', 'TSM', 'AMAT'],
}
export const benchmarks = ['SPY', 'QQQ', 'DIA', 'IWM', 'GLD', 'VIX']
export const tabs = [
  'Charts',
  'Options',
  'Scan',
  'MarketWatch',
  'Monitor',
  'Tools',
  'Trade',
  'Analyze',
] as const
export type Tab = (typeof tabs)[number]
export const layouts = [
  'Single',
  'Side by side',
  'Stacked',
  'Triple',
  'Four charts',
  'Three stacked',
] as const
export type Layout = (typeof layouts)[number]
export const groups = [0, 1, 2] as const
export type Link = (typeof groups)[number]
function link(value: unknown): Link {
  return value === 1 || value === 2 ? value : 0
}
export interface Pane {
  group: Link
  interval: Interval
  session: Session
  pinned: string | null
}
export type Watchlist = { name: string; symbols: string[] }
export const watchFields = ['last', 'change', 'net', 'volume', 'bid', 'ask', 'spread', 'mark'] as const
export const quoteFields = [
  ...watchFields,
  'spreadPct',
  'bidSize',
  'askSize',
  'imbalance',
  'turnover',
  'prev',
  'open',
  'high',
  'low',
  'gap',
  'fromOpen',
  'range',
  'location',
  'belowHigh',
  'aboveLow',
  'lastTime',
] as const
export type WatchField = (typeof quoteFields)[number]
export function readColumns(input: unknown): [WatchField, WatchField] {
  if (
    Array.isArray(input) &&
    input.length === 2 &&
    input[0] !== input[1] &&
    input.every((k) => quoteFields.includes(k))
  )
    return [input[0], input[1]]
  return ['last', 'change']
}
export interface Workspace {
  docks: DockSettings
  classic: boolean
  columns: [WatchField, WatchField]
  symbol: string
  group: Link
  links: string[]
  benchmark: string
  sizes: { x: number; y: number }
  tab: Tab
  layout: Layout
  panes: Pane[]
  sidebar: boolean
  sideWidth: number
  ticket: boolean
  bottom: boolean
  watchlists: Watchlist[]
  activeList: string
  sort: Sort
  ladder: boolean
  dense: boolean
}
export type Sort = { key: 'symbol' | WatchField | 'manual'; direction: 1 | -1 }
export function defaultWorkspace(): Workspace {
  return {
    docks: defaultDocks(),
    classic: false,
    columns: ['last', 'change'],
    symbol: 'NVDA',
    group: 0,
    links: ['NVDA', 'SPY', 'QQQ'],
    benchmark: 'SPY',
    sizes: { x: 54, y: 50 },
    tab: 'Charts',
    layout: 'Single',
    panes: [
      { group: 0, interval: '5m', pinned: null, session: 'regular' },
      { group: 0, interval: '1d', pinned: null, session: 'regular' },
      { group: 0, interval: '15m', pinned: 'SPY', session: 'regular' },
      { group: 0, interval: '1h', pinned: 'QQQ', session: 'regular' },
    ],
    sidebar: true,
    sideWidth: 268,
    ticket: true,
    bottom: true,
    watchlists: Object.entries(lists).map(([name, symbols]) => ({ name, symbols })),
    activeList: 'Leaders',
    sort: { key: 'manual', direction: 1 },
    dense: false,
    ladder: false,
  }
}
export function parseWorkspace(data: unknown): Workspace {
  const w = defaultWorkspace()
  if (classicStart && !data) {
    w.classic = w.dense = w.ladder = true
    w.layout = 'Three stacked'
    w.bottom = false
    w.panes[0].interval = '1m'
    w.panes[1].interval = '5m'
    w.panes[2] = { interval: '1d', pinned: null, group: 0, session: 'regular' }
  }
  if (!data || typeof data !== 'object') return w
  const d = data as Partial<Workspace>
  w.docks = parseDocks(d.docks)
  w.columns = readColumns(d.columns)
  if (isSymbol(d.symbol)) w.symbol = d.symbol
  w.group = link(d.group)
  if (Array.isArray(d.links)) w.links = w.links.map((s, i) => (isSymbol(d.links?.[i]) ? d.links[i] : s))
  w.links[w.group] = w.symbol
  if (benchmarks.includes(d.benchmark ?? '')) w.benchmark = d.benchmark!
  for (const axis of ['x', 'y'] as const) {
    const size = d.sizes?.[axis]
    if (typeof size === 'number' && size >= 30 && size <= 70) w.sizes[axis] = size
  }
  if (d.tab && tabs.includes(d.tab)) w.tab = d.tab
  if (d.layout && layouts.includes(d.layout)) w.layout = d.layout
  if (Array.isArray(d.panes))
    w.panes = w.panes.map((p, i) => {
      const input = d.panes?.[i]
      if (!input || typeof input !== 'object') return p
      return {
        group: link(input.group),
        interval: intervals.includes(input.interval) ? input.interval : p.interval,
        pinned: isSymbol(input.pinned) ? input.pinned : null,
        session: input.session === 'extended' ? 'extended' : 'regular',
      }
    })
  if (
    d.sort &&
    ['symbol', ...w.columns, 'manual'].includes(d.sort.key) &&
    [1, -1].includes(d.sort.direction)
  )
    w.sort = d.sort
  for (const k of ['sidebar', 'ticket', 'bottom', 'dense', 'ladder', 'classic'] as const)
    if (typeof d[k] === 'boolean') w[k] = d[k]
  if (typeof d.sideWidth === 'number' && d.sideWidth >= 228 && d.sideWidth <= 430)
    w.sideWidth = d.sideWidth
  if (Array.isArray(d.watchlists)) {
    const rows = new Map<string, Watchlist>()
    for (const item of d.watchlists.slice(0, 24)) {
      if (!item || typeof item.name !== 'string' || !item.name.trim() || !Array.isArray(item.symbols))
        continue
      const name = item.name.trim().slice(0, 36)
      rows.set(name, { name, symbols: Array.from(new Set(item.symbols.filter(isSymbol))).slice(0, 50) })
    }
    if (rows.size) {
      w.watchlists = [...rows.values()]
      w.activeList = d.activeList && rows.has(d.activeList) ? d.activeList : w.watchlists[0].name
    }
  }
  return w
}
// Keep the active symbol in one place. Copy it into the inactive slots only at a group switch.
export function groupSymbol(w: Workspace, group: Link) {
  return group === w.group ? w.symbol : w.links[group]
}
export function panelSymbol(w: Workspace, pane: Pane) {
  return pane.pinned ?? groupSymbol(w, pane.group)
}
export function switchGroup(w: Workspace, group: Link) {
  return { group, symbol: groupSymbol(w, group), links: groups.map((g) => groupSymbol(w, g)) }
}
export function read<T>(key: string, convert: (v: unknown) => T, tab = false): T {
  try {
    return convert(JSON.parse(deviceStorage(tab).getItem('current.v1.' + key) ?? 'null'))
  } catch {
    return convert(null)
  }
}
export function write(key: string, data: unknown, tab = false) {
  try {
    deviceStorage(tab).setItem('current.v1.' + key, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}
export function useStored<T>(key: string, convert: (v: unknown) => T, tab = false) {
  const [value, set] = useState<T>(() => read(key, convert, tab))
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    setFailed(!write(key, value, tab))
  }, [key, value, tab])
  return [value, set, failed] as const
}
export const sourceChoice = (v: unknown): Source | null => (v === 'aries' || v === 'demo' ? v : null)
