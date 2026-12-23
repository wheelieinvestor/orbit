import { indices, isSymbol } from '../../shared/symbols.ts'
import type { AlertRule } from '../journal/state.ts'
import { workingLevels, stopLevels, SCALE, units } from '../ladder/levels.ts'
import type { PaperBook } from './engine.ts'

export const defaults = { basis: true, limits: true, stops: true, alerts: true }
export type ChartLayers = typeof defaults
export type PaperChartLine = { price: number; color: string; title: string }
export const MAX_CHART_LEVELS = 40
type Label = { text: string; color: string }
const colors = {
  basis: '#75bfff',
  buy: '#48d990',
  sell: '#ff7575',
  stop: '#ffc45e',
  alert: '#d4a1ff',
  mixed: '#a8caf4',
}

// Chart coordinate conversion yields fractional prices. Clamp only precision,
// never the actual range. Typed prices reject excess decimals instead.
export function chartPrice(value: number) {
  if (!Number.isFinite(value) || value <= 0 || value >= 1e8) return null
  const price = Math.round(value * SCALE) / SCALE
  return price > 0 && price < 1e8 ? price : null
}
export function typedPrice(text: string) {
  const value = text.trim()
  if (!/^(?:\d{1,8}(?:\.\d{0,4})?|\.\d{1,4})$/.test(value)) return null
  return chartPrice(Number(value))
}
export function canStageSymbol(symbol: string) {
  return isSymbol(symbol) && !indices.has(symbol)
}

// Put one line at each distinct price. Attached OCO pairs share one lot in
// the book and show separate trigger/target levels here. Never create synthetic
// orders for children whose parent has yet to fill.
export function chartLevels(
  book: PaperBook,
  alerts: readonly AlertRule[],
  symbol: string,
  visible: ChartLayers = defaults,
): PaperChartLine[] {
  if (!isSymbol(symbol)) return []
  const levels = new Map<number, Label[]>()
  function add(level: number | null, text: string, color: string) {
    if (level === null || !Number.isSafeInteger(level) || level <= 0) return
    const labels = levels.get(level) ?? []
    if (!labels.some((x) => x.text === text)) labels.push({ text, color })
    levels.set(level, labels)
  }
  if (visible.basis) {
    const position = book.positions.find((p) => p.symbol === symbol)
    if (position && Number.isSafeInteger(position.quantity) && position.quantity > 0)
      add(
        units(chartPrice(position.averageCost)),
        'Paper avg · ' + position.quantity + ' sh',
        colors.basis,
      )
  }
  for (const stop of [true, false]) {
    if (!(stop ? visible.stops : visible.limits)) continue
    const working = (stop ? stopLevels : workingLevels)(book.orders, symbol)
    for (const [level, qty] of working)
      for (const side of ['buy', 'sell'] as const) {
        if (Number.isSafeInteger(qty[side]) && qty[side] > 0)
          add(
            level,
            'Paper ' + side + ' ' + qty[side] + (stop ? ' STP' : ' LMT'),
            stop ? colors.stop : colors[side],
          )
      }
  }
  if (visible.alerts)
    for (const a of alerts) {
      if (a.symbol !== symbol || !a.enabled || (a.direction !== 'above' && a.direction !== 'below'))
        continue
      const field = a.field ?? 'last'
      if (field !== 'last' && field !== 'bid' && field !== 'ask') continue
      add(units(a.threshold), 'Alert ' + field + (a.direction === 'above' ? ' ↑' : ' ↓'), colors.alert)
    }
  return [...levels].map(([level, labels]) => ({
    price: level / SCALE,
    title: labels.map((l) => l.text).join(' · '),
    color: labels.every((l) => l.color === labels[0].color) ? labels[0].color : colors.mixed,
  }))
}
