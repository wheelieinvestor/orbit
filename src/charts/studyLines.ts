import type { Bar } from '../../shared/model.ts'
import { mean, weighted } from './indicatorMath.ts'

export const methods = { ema: 'EMA', sma: 'SMA', wma: 'Weighted', hma: 'Hull', rma: 'Wilder’s' }
export const inputs = {
  close: 'Close',
  open: 'Open',
  high: 'High',
  low: 'Low',
  hl2: 'HL2',
  hlc3: 'HLC3',
  ohlc4: 'OHLC4',
}
export const patterns = ['Solid', 'Dotted', 'Dashed'] as const
export const builtInLines = ['ema', 'sma', 'vwap', 'macd', 'signal'] as const
export type BuiltInLine = (typeof builtInLines)[number]
export interface Stroke {
  color: string
  width: 1 | 2 | 3 | 4
  pattern: (typeof patterns)[number]
}
export type Strokes = Partial<Record<BuiltInLine, Stroke>>
export interface AverageTrack extends Stroke {
  method: keyof typeof methods
  input: keyof typeof inputs
  period: number
  hidden?: true
}
export const maxTracks = 6
const trackColors = ['#76d7c4', '#ff8d9d', '#d597ff', '#ffc450', '#8bb5ff', '#f0f0f0']
const trackPeriods = [21, 50, 100, 200, 8, 34]
export const stroke = (color: string): Stroke => ({ color, width: 1, pattern: 'Solid' })

export function newTrack(current: AverageTrack[]): AverageTrack {
  return {
    ...stroke(trackColors.find((c) => !current.some((x) => x.color === c)) ?? trackColors[0]),
    method: 'ema',
    period: trackPeriods.find((p) => !current.some((x) => x.period === p)) ?? 21,
    input: 'close',
  }
}

export function readStroke(raw: unknown): Stroke | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const { color, width, pattern } = raw as Stroke
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return
  if (![1, 2, 3, 4].includes(width) || !patterns.includes(pattern)) return
  return { color: color.toLowerCase(), width, pattern }
}

export function readStrokes(raw: unknown): Strokes | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return
  const strokes: Strokes = {}
  for (const key of builtInLines) {
    const brush = readStroke((raw as Strokes)[key])
    if (brush) strokes[key] = brush
  }
  return Object.keys(strokes).length ? strokes : undefined
}

export function readTracks(raw: unknown): AverageTrack[] | undefined {
  if (!Array.isArray(raw)) return
  const tracks: AverageTrack[] = []
  for (const item of raw.slice(0, maxTracks)) {
    const brush = readStroke(item)
    if (!brush) continue
    const { method, input, period, hidden } = item as AverageTrack
    if (
      typeof method !== 'string' ||
      !Object.hasOwn(methods, method) ||
      typeof input !== 'string' ||
      !Object.hasOwn(inputs, input) ||
      !Number.isInteger(period) ||
      period < 1 ||
      period > 500
    )
      continue
    tracks.push({ ...brush, method, input, period, ...(hidden === true ? { hidden: true } : {}) })
  }
  return tracks.length ? tracks : undefined
}

export function trackLabel(track: AverageTrack) {
  return (
    track.method.toUpperCase() +
    ' ' +
    track.period +
    (track.input === 'close' ? '' : ' · ' + inputs[track.input])
  )
}

export function averageTrack(bars: readonly Bar[], track: AverageTrack) {
  const { method, input, period: n } = track
  const series = bars.map((bar) => {
    switch (input) {
      case 'hl2':
        return (bar.high + bar.low) / 2
      case 'hlc3':
        return (bar.high + bar.low + bar.close) / 3
      case 'ohlc4':
        return (bar.open + bar.high + bar.low + bar.close) / 4
      default:
        return bar[input]
    }
  })
  const values = () => {
    if (method === 'wma') return weighted(series, n)
    if (method === 'hma') {
      const full = weighted(series, n)
      const half = weighted(series, Math.max(1, Math.floor(n / 2)))
      return weighted(
        full.map((x, i) => 2 * half[i] - x),
        Math.round(Math.sqrt(n)),
      )
    }
    return mean(series, n, method === 'ema' ? 2 / (n + 1) : method === 'rma' ? 1 / n : 0)
  }
  return { ...track, values: values() }
}
