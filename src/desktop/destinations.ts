import { tabs, type Tab } from '../lib/store.ts'

export const tradeViews = [
  'All Products',
  'Active Trader',
  'Advanced Orders',
  'Pairs Trader',
  'Depth Map',
  'Futures Trader',
  'Forex Trader',
] as const
export const analyzeViews = [
  'Add Simulated Trades',
  'Risk Profile',
  'Probability Analysis',
  'IV & skew',
  'Product Depth',
  'Portfolio Risk',
  'Fundamentals',
  'Compare companies',
  'Composite Symbols',
  'Earnings',
  'Economic Data',
  'thinkBack',
] as const
export const scanViews = [
  'Stock Hacker',
  'Option Hacker',
  'Spread Hacker',
  'Study scan',
  'Patterns',
] as const
export const watchViews = [
  'Visualize',
  'Quotes',
  'Alerts',
  'Study alerts',
  'Options activity',
  'Calendar',
  'Index Watch',
  'FX Currency Map',
  'Financing Rates',
] as const
export type TradeView = (typeof tradeViews)[number]
export type AnalysisView = (typeof analyzeViews)[number]
export type ScanView = (typeof scanViews)[number]
export type WatchView = (typeof watchViews)[number]

export const toolViews = [
  'Strategy Lab',
  'Depth & Replay',
  'Market replay',
  'Print charts',
  'Depth Map',
  'Portfolio Risk',
  'News & Calendar',
  'Shared Items',
  'Market Pulse',
  'Live Tape',
] as const
export type ToolView = (typeof toolViews)[number]
export const monitorViews = [
  'Activity and Positions',
  'Account Statement',
  'Portfolio Digest',
  'Strategy Roller',
] as const
export const mobileChoices = ['Overview', 'Watchlist', 'Quick Trade', 'Positions', ...tabs] as const
export type Shortcut = (typeof mobileChoices)[number]
export const cards = [
  'Markets',
  'Watchlist',
  'Movers',
  'Paper positions',
  'Paper orders',
  'Alerts',
] as const
export type Card = (typeof cards)[number]
export const primaryTabs: readonly Tab[] = [
  'Monitor',
  'Trade',
  'Analyze',
  'Scan',
  'MarketWatch',
  'Charts',
  'Options',
  'Tools',
]
export const quickDefaults: Shortcut[] = ['Overview', 'Watchlist', 'Quick Trade', 'Positions']

export type Destination =
  | { group: 'Go to'; label: Shortcut | 'Paper orders' }
  | { group: 'Monitor'; label: (typeof monitorViews)[number] }
  | { group: 'Trade'; label: TradeView }
  | { group: 'Scan'; label: ScanView }
  | { group: 'Analyze'; label: AnalysisView }
  | { group: 'MarketWatch'; label: WatchView }
  | { group: 'Tools'; label: ToolView }
  | {
      group: 'Workspace'
      label:
        | 'Flexible Grid'
        | 'Chart grid'
        | 'Chart setup'
        | 'Arrange panels'
        | 'Window manager'
        | 'Message Center'
        | 'Header quotes'
        | 'Order gadget'
        | 'Toggle side panels'
        | 'Find a symbol'
        | 'Ticker notes'
        | 'Workspace settings'
        | 'Navigation & hot keys'
        | 'Find a tool'
        | 'Workstation guide'
    }

const group = <T extends string, L extends string>(group: T, labels: readonly L[]) =>
  labels.map((label) => ({ group, label }))
export const destinations: Destination[] = [
  ...group('Go to', [
    ...primaryTabs,
    'Overview',
    'Watchlist',
    'Quick Trade',
    'Positions',
    'Paper orders',
  ] as const),
  ...group('Workspace', [
    'Flexible Grid',
    'Chart grid',
    'Chart setup',
    'Arrange panels',
    'Window manager',
    'Message Center',
    'Header quotes',
    'Order gadget',
    'Toggle side panels',
    'Find a symbol',
    'Ticker notes',
    'Workspace settings',
    'Navigation & hot keys',
    'Find a tool',
    'Workstation guide',
  ] as const),
  ...group('Monitor', monitorViews),
  ...group('Trade', tradeViews),
  ...group('Analyze', analyzeViews),
  ...group('Scan', scanViews),
  ...group('MarketWatch', watchViews),
  ...group('Tools', toolViews),
]
export const commandId = (d: Destination) => d.group + '/' + d.label
export function allowed(d: Destination, aries: boolean) {
  return aries || !['Market Pulse', 'Live Tape'].includes(d.label)
}
const shortcuts: Record<string, string> = {
  ...Object.fromEntries(tabs.map((tab, i) => ['Go to/' + tab, String(i + 1)])),
  'Workspace/Arrange panels': 'Shift+L',
  'Workspace/Toggle side panels': 'Shift+F',
  'Workspace/Find a tool': 'K',
  'Go to/Overview': '0',
}
// B and S already stage orders in the ticket and the replay desk.
const baseKeys = [...'0123456789', ...'ACDEFGHIJKLMNOPQRTUVWXYZ']
export const keys = [...baseKeys, ...baseKeys.map((k) => 'Shift+' + k)]
export type NavigationSettings = {
  compact: boolean
  dock: Shortcut[]
  panels: Card[]
  enabled: boolean
  bindings: Record<string, string>
}
function subset<T extends string>(
  xs: unknown,
  options: readonly T[],
  fallback: T[],
  size?: number,
): T[] {
  return Array.isArray(xs) &&
    xs.length &&
    xs.length <= options.length &&
    (!size || xs.length === size) &&
    new Set(xs).size === xs.length &&
    xs.every((x) => options.includes(x))
    ? [...xs]
    : [...fallback]
}
export function readNavigation(value: unknown): NavigationSettings {
  const p = (value && typeof value === 'object' ? value : {}) as Partial<NavigationSettings>
  const b = p.bindings
  const entries = b && typeof b === 'object' && !Array.isArray(b) ? Object.entries(b) : []
  const active = new Set(destinations.map(commandId))
  const valid =
    entries.length <= active.size &&
    entries.every(([name, key]) => active.has(name) && keys.includes(key)) &&
    new Set(entries.map(([, key]) => key)).size === entries.length
  return {
    compact: p.compact === true,
    dock: subset(p.dock, mobileChoices, quickDefaults, 4),
    panels: subset(p.panels, cards, [...cards]),
    enabled: p.enabled !== false,
    bindings:
      b && valid && !Array.isArray(b) && typeof b === 'object'
        ? Object.fromEntries(entries)
        : { ...shortcuts },
  }
}
export function shortcutFor(
  event: Pick<
    KeyboardEvent,
    'code' | 'key' | 'altKey' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'repeat' | 'isComposing'
  >,
  settings: NavigationSettings,
) {
  if (
    !settings.enabled ||
    event.repeat ||
    event.isComposing ||
    !event.altKey ||
    event.metaKey ||
    event.ctrlKey
  )
    return
  const base = /^(?:Digit[0-9]|Key[A-Z])$/.test(event.code)
    ? event.code.slice(-1)
    : event.key.toUpperCase()
  const key = (event.shiftKey ? 'Shift+' : '') + base
  return destinations.find((d) => settings.bindings[commandId(d)] === key)
}
export function searchTools(text: string, aries: boolean) {
  const tokens = text.trim().toLowerCase().split(/\s+/)
  return destinations
    .filter(
      (d) =>
        allowed(d, aries) &&
        tokens.every((q) =>
          (
            d.group +
            ' ' +
            d.label +
            (d.label === 'Workstation guide'
              ? ' help thinkorswim tos thinker swim manual comparison'
              : '')
          )
            .toLowerCase()
            .includes(q),
        ),
    )
    .sort(
      (a, b) =>
        Number(b.label.toLowerCase().startsWith(tokens[0])) -
        Number(a.label.toLowerCase().startsWith(tokens[0])),
    )
}
