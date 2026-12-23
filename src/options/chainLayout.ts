import type { OptionContract } from '../../shared/model.ts'
import { deviceStorage } from '../lib/deviceStorage.ts'
import { readSets, type ColumnSet } from '../lib/quoteColumns.ts'
import { positive, quotedPrice, visibleStrikes, type SeriesRow } from './chain.ts'
import { count, dash, decimal, ivText, price } from './display.ts'
import { intrinsic, YEAR_SECONDS } from './payoff.ts'
import { sendLabels, isSendColumn, sendColumns, type SendColumn } from './contractLinks.ts'

export const metrics = {
  delta: ['Delta', 'Delta'],
  gamma: ['Gamma', 'Gamma'],
  theta: ['Theta', 'Theta'],
  vega: ['Vega', 'Vega'],
  iv: ['IV', 'Implied volatility'],
  last: ['Last', 'Last trade'],
  volume: ['Vol', 'Volume'],
  openInterest: ['OI', 'Open interest'],
  mid: ['Mid', 'Bid / ask midpoint'],
  spread: ['Width', 'Ask minus bid'],
  spreadPct: ['Width %', 'Width as % of midpoint'],
  ratio: ['Vol/OI', 'Volume / open interest'],
  intrinsic: ['Intrinsic', 'Intrinsic value at spot'],
  extrinsic: ['Extrinsic', 'Midpoint minus intrinsic'],
  breakeven: ['B/E', 'Long breakeven at ask, at expiry'],
  move: ['B/E %', 'Spot move to long breakeven'],
} as const
export type Metric = keyof typeof metrics
export const metricKeys = Object.keys(metrics) as Metric[]
export type CustomColumn = Metric | SendColumn
export const columnLabels = {
  ...metrics,
  ...sendLabels,
  bid: ['Bid', 'Sell at bid'],
  ask: ['Ask', 'Buy at ask'],
}
export type Column = keyof typeof columnLabels

export function metricText(c: OptionContract, col: Metric, spot: number | null) {
  switch (col) {
    case 'iv':
      return ivText(c.iv)
    case 'openInterest':
    case 'volume':
      return count(c[col])
    case 'last':
      return price(c.last)
    case 'delta':
    case 'gamma':
    case 'theta':
    case 'vega':
      return decimal(c[col], col === 'gamma' ? 4 : 3)
    case 'ratio':
      return positive(c.openInterest) && c.volume !== null && c.volume >= 0
        ? decimal(c.volume / c.openInterest)
        : dash
    case 'intrinsic':
      return positive(spot) ? price(intrinsic(c.type, spot, c.strike)) : dash
  }
  const ask = quotedPrice(c, 'buy')
  const bid = quotedPrice(c, 'sell')
  if (ask === null || bid === null) return dash
  const mid = (ask + bid) / 2
  switch (col) {
    case 'mid':
      return price(mid)
    case 'spread':
      return price(ask - bid)
    case 'spreadPct':
      return decimal(((ask - bid) * 100) / mid, 1) + '%'
    case 'extrinsic':
      return positive(spot) ? decimal(mid - intrinsic(c.type, spot, c.strike), 3) : dash
    case 'breakeven':
    case 'move': {
      const level = c.strike + (c.type === 'put' ? -ask : ask)
      if (level < 0) return dash
      if (col === 'breakeven') return price(level)
      return positive(spot) ? decimal(((level - spot) * 100) / spot) + '%' : dash
    }
  }
}

export const layouts = {
  Quotes: ['gamma', 'delta', 'iv', 'last', 'openInterest', 'volume'],
  Greeks: ['iv', 'vega', 'gamma', 'theta', 'delta'],
  Activity: ['iv', 'delta', 'last', 'openInterest', 'volume'],
  Value: ['iv', 'mid', 'intrinsic', 'extrinsic', 'move', 'breakeven'],
  Liquidity: ['last', 'volume', 'openInterest', 'ratio', 'spreadPct', 'spread'],
} satisfies Record<string, Metric[]>
export const builtins = Object.keys(layouts) as (keyof typeof layouts)[]
export const customSlots = ['Custom 1', 'Custom 2', 'Custom 3'] as const
export type Slot = (typeof customSlots)[number]
export type View = keyof typeof layouts | Slot
export type Settings = { view: View; sets: Record<Slot, CustomColumn[]> }
export const isCustom = (view: View): view is Slot => customSlots.some((s) => s === view)
export const maxMetrics = 6
export const namedDefaults: ColumnSet<CustomColumn>[] = builtins.map((name) => ({
  name,
  columns: layouts[name],
}))
function validColumns(arr: unknown): arr is CustomColumn[] {
  return (
    Array.isArray(arr) &&
    arr.length > 0 &&
    arr.length <= maxMetrics + sendColumns.length &&
    arr.filter((m) => !isSendColumn(m)).length <= maxMetrics &&
    new Set(arr).size === arr.length &&
    arr.every((m) => metricKeys.includes(m) || isSendColumn(m))
  )
}
export function readChainSets(raw: unknown) {
  return readSets(raw, namedDefaults, validColumns)
}
const defaults: Settings = {
  view: 'Quotes',
  sets: {
    'Custom 1': ['iv', 'delta', 'theta', 'mid'],
    'Custom 2': ['intrinsic', 'extrinsic', 'breakeven'],
    'Custom 3': ['volume', 'openInterest', 'ratio', 'spreadPct'],
  },
}
const settingsKey = 'orbit.options.columns.v1'

export function parseSettings(serialized: string | null): Settings {
  if (!serialized || serialized.length > 1024) return defaults
  try {
    const data = JSON.parse(serialized)
    const all = [...builtins, ...customSlots]
    if (!all.includes(data?.view)) return defaults
    const sets = { ...defaults.sets }
    for (const slot of customSlots) {
      const arr = data.sets?.[slot]
      if (!validColumns(arr)) return defaults
      sets[slot] = arr
    }
    return { view: data.view, sets }
  } catch {
    return defaults
  }
}
export function loadSettings() {
  try {
    return parseSettings(deviceStorage().getItem(settingsKey))
  } catch {
    return defaults
  }
}
export function saveSettings(settings: Settings) {
  try {
    deviceStorage().setItem(settingsKey, JSON.stringify(settings))
  } catch {
    /* Keep the active layout usable when local storage is unavailable. */
  }
}

export function columnsFor({ view, sets }: Settings, width: number): Column[] {
  if (isCustom(view)) return [...sets[view], 'bid', 'ask']
  const max =
    width < 400
      ? 2
      : width < 535
        ? 3
        : width < 680
          ? 4
          : width < 820
            ? 5
            : width < 980
              ? 6
              : width < 1170
                ? 7
                : 8
  if (view !== 'Quotes' && max < 4) {
    if (view === 'Greeks') return max === 2 ? ['delta', 'theta'] : ['iv', 'delta', 'theta']
    return layouts[view].slice(-max)
  }
  if (view === 'Quotes' && max <= 5)
    return max === 2
      ? ['bid', 'ask']
      : max === 3
        ? ['iv', 'bid', 'ask']
        : max === 4
          ? ['delta', 'iv', 'bid', 'ask']
          : ['volume', 'delta', 'iv', 'bid', 'ask']
  return [...layouts[view].slice(-(max - 2)), 'bid', 'ask']
}

export type StrikeWindow = { kind: 'count' | 'percent' | 'sigma'; value: number }
export const strikeWindows: StrikeWindow[] = [
  ...[4, 10, 20, 30, 50, 0].map((value) => ({ kind: 'count' as const, value })),
  ...[5, 10, 20].map((value) => ({ kind: 'percent' as const, value })),
  ...[0.5, 1, 2].map((value) => ({ kind: 'sigma' as const, value })),
]
export function strikeLabel({ kind, value }: StrikeWindow) {
  return kind === 'count'
    ? (value || 'All') + ' strikes'
    : '±' + value + (kind === 'percent' ? '%' : 'σ')
}

export function strikeWindow(
  rows: SeriesRow[],
  center: number,
  range: StrikeWindow,
  spot: number | null,
  iv: number | null,
  seconds: number,
) {
  if (range.kind === 'count') return { shown: visibleStrikes(rows, center, range.value), reason: '' }
  if (!positive(spot)) return { shown: [], reason: 'Underlying price unavailable for this range.' }
  const factor =
    range.kind === 'percent'
      ? 0.01
      : positive(iv) && positive(seconds)
        ? iv * Math.sqrt(seconds / YEAR_SECONDS)
        : null
  if (!positive(factor)) return { shown: [], reason: 'This range needs ATM IV and time before expiry.' }
  const reach = spot * range.value * factor
  const shown = rows.filter((r) => Math.abs(r.strike - spot) <= reach + 1e-9)
  return {
    shown,
    reason: shown.length
      ? ''
      : 'No listed strikes from ' +
        price(Math.max(0, spot - reach)) +
        ' to ' +
        price(spot + reach) +
        '.',
  }
}
