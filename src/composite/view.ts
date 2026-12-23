import type { Bar } from '../../shared/model.ts'
import { defaults, readSettings, type Settings } from '../charts/settings.ts'
import { calculate, newStudy } from '../charts/indicators.ts'
import { macd, movingAverage } from '../charts/studies.ts'
import type { Averages } from '../charts/plot.ts'
import type { Component } from './expression.ts'

export type SpreadView = Pick<
  Settings,
  'style' | 'ema' | 'sma' | 'emaPeriod' | 'smaPeriod' | 'volume' | 'macd'
> & {
  bands: boolean
  rsi: boolean
  grids: boolean
  magnet: boolean
}
export function readView(raw: unknown): SpreadView {
  const { style, ema, sma, emaPeriod, smaPeriod, volume, macd } = readSettings(raw)
  const input = raw as Partial<SpreadView> | null
  return {
    style,
    ema,
    sma,
    emaPeriod,
    smaPeriod,
    volume,
    macd,
    bands: input?.bands === true,
    rsi: input?.rsi === true,
    grids: input?.grids !== false,
    magnet: input?.magnet === true,
  }
}
export function preferences(view: SpreadView): Settings {
  const { ema, sma, emaPeriod, smaPeriod, volume, macd, style, grids, magnet } = view
  const indicators = []
  if (view.bands) indicators.push(newStudy('bb'))
  if (view.rsi) indicators.push(newStudy('rsi'))
  return {
    ...defaults,
    style,
    sma,
    ema,
    smaPeriod,
    emaPeriod,
    volume,
    indicators,
    vwap: false,
    macd,
    appearance: {
      ...defaults.appearance,
      horizontalGrid: grids,
      verticalGrid: grids,
      crosshair: magnet ? 'close' : 'free',
    },
  }
}
export function overlays(bars: Bar[], prefs: Settings): Averages {
  return {
    sma: prefs.sma ? movingAverage(bars, prefs.smaPeriod, 'sma') : new Map(),
    ema: prefs.ema ? movingAverage(bars, prefs.emaPeriod, 'ema') : new Map(),
    macd: prefs.macd ? macd(bars, prefs.macdFast, prefs.macdSlow, prefs.macdSignal) : null,
    indicators: prefs.indicators.map((item) => calculate(bars, item)),
    vwap: new Map(),
    tracks: [],
    breakAfter: new Set(),
  }
}
export function digits(legs: Component[]): 4 | 6 | 8 {
  const lightest = Math.min(...legs.map((row) => Math.abs(row.weight)))
  return lightest >= 1 ? 4 : lightest >= 0.01 ? 6 : 8
}
const displays = new Map<number, Intl.NumberFormat>()
export function decimal(value: number | null | undefined, digits = 4) {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—'
  let fmt = displays.get(digits)
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: digits })
    displays.set(digits, fmt)
  }
  if (value !== 0 && Math.abs(value) < 0.5 * 10 ** -digits) return value.toExponential(2)
  return fmt.format(value === 0 ? 0 : value)
}
