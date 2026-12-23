import type { Bar } from '../../shared/model.ts'
import type { Averages } from './plot.ts'
import type { Settings } from './settings.ts'
import { studies } from './indicators.ts'
import { trackLabel } from './studyLines.ts'
import { relativeLabel } from './chartModes.ts'
import { priceDigits } from './studies.ts'

export type DataBoxMode = 'Off' | 'Fixed' | 'Floating'
export type DataBoxConfig = { mode: DataBoxMode; x: number; y: number }
const position = (n: unknown, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1 ? n : fallback
export function readDataBox(raw: unknown): DataBoxConfig {
  const item = raw as Partial<DataBoxConfig> | null
  return {
    mode: item?.mode === 'Fixed' || item?.mode === 'Floating' ? item.mode : 'Off',
    x: position(item?.x, 0.02),
    y: position(item?.y, 0.1),
  }
}
const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
const price = (n: number) => n.toFixed(priceDigits(Math.abs(n)))
const display = (n: number | null | undefined, digits?: number) =>
  n !== null && n !== undefined && Number.isFinite(n)
    ? digits !== undefined
      ? n.toFixed(digits)
      : number.format(n)
    : '—'

export function dataRows(
  bars: Bar[],
  index: number,
  prefs: Settings,
  values: Averages,
  zero: number | null,
  intraday: boolean,
) {
  const bar = bars[index]
  if (!bar) return []
  const { time, open, high, low, close, volume } = bar
  const last = bars[index - 1]?.close
  const rows: [string, string][] = [
    ['Open', price(open)],
    ['High', price(high)],
    ['Low', price(low)],
    ['Close', price(close)],
    ['Range', display(high - low, priceDigits(close))],
    [
      'Change',
      last === undefined
        ? '—'
        : display(close - last, priceDigits(close)) + ' · ' + relativeLabel(close, last),
    ],
    ['Volume', display(volume)],
  ]
  if (zero !== null) rows.push(['From 0% bar', relativeLabel(close, zero)])
  for (const id of ['ema', 'sma', 'vwap'] as const) {
    if (!prefs[id] || (id === 'vwap' && !intraday)) continue
    const name =
      id === 'vwap' ? 'VWAP' : id.toUpperCase() + ' ' + prefs[id === 'sma' ? 'smaPeriod' : 'emaPeriod']
    rows.push([name, display(values[id].get(time), priceDigits(close))])
  }
  for (const line of values.tracks)
    rows.push([trackLabel(line), display(line.values[index], priceDigits(close))])
  if (values.macd) {
    const point = values.macd.get(time)
    rows.push(
      ['MACD', display(point?.value)],
      ['Signal', display(point?.signal)],
      ['Histogram', display(point?.diff)],
    )
  }
  for (const item of values.indicators) {
    const name = studies[item.id].short + (item.period ? ' ' + item.period : '')
    for (const line of item.lines)
      rows.push([name + (item.lines.length > 1 ? ' · ' + line.label : ''), display(line.values[index])])
  }
  if (values.formula)
    for (const line of values.formula.lines)
      rows.push([values.formula.name + ' · ' + line.title, display(line.values[index])])
  return rows
}
