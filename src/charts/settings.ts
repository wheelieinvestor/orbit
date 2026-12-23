import { readBucket, type Bucket } from './aggregation.ts'
import { readSpan, type ChartSpan } from './chartModes.ts'
import {
  readStroke,
  type Stroke,
  readStrokes,
  readTracks,
  type AverageTrack,
  type Strokes,
} from './studyLines.ts'
import { readTools, type QuickTool } from './toolActions.ts'
import { defaultAppearance, readAppearance, type Appearance } from './appearance.ts'
import { selections, type Selection } from './indicators.ts'
import { axisOptions, type AxisId } from './studyAxis.ts'
import {
  isProjection,
  projectionNames,
  projectionOptions,
  type ProjectionOptions,
} from './drawingOptions.ts'

export const styleNames = {
  candles: 'Candlesticks',
  bars: 'OHLC bars',
  line: 'Line',
  area: 'Area',
  candleTrend: 'Candle Trend',
  heikin: 'Heikin Ashi',
} as const
export type Style = keyof typeof styleNames
export type Study = 'sma' | 'ema' | 'vwap' | 'volume' | 'macd'
export interface Settings {
  appearance: Appearance
  leftStudy?: AxisId
  style: Style
  tracks?: AverageTrack[]
  strokes?: Strokes
  tools?: QuickTool[]
  span?: ChartSpan
  bucket?: Bucket
  indicators: Selection[]
  volume: boolean
  profile: boolean
  profileRows: number
  sma: boolean
  ema: boolean
  vwap: boolean
  macd: boolean
  macdFast: number
  macdSlow: number
  macdSignal: number
  previousClose: boolean
  smaPeriod: number
  emaPeriod: number
}
export interface Anchor {
  time: number
  price: number
}
export const drawNames = {
  price: 'Horizontal level',
  trend: 'Trend line',
  ray: 'Trend ray',
  fib: 'Fibonacci retracement',
  extension: 'Fibonacci extension',
  timeRatios: 'Fibonacci time ratios',
  timeExtension: 'Fibonacci time extensions',
  cycles: 'Cycle brackets',
  zone: 'Rectangle',
  ruler: 'Measure move',
  vertical: 'Vertical line',
  horizontal: 'Horizontal ray',
  note: 'Text note',
  up: 'Up arrow',
  down: 'Down arrow',
  arrow: 'Arrow line',
  ellipse: 'Ellipse',
  channel: 'Parallel channel',
  pitchfork: 'Andrews’ pitchfork',
  regression: 'Regression channel',
  avwap: 'Anchored VWAP',
  ...projectionNames,
} as const
export const deviations = {
  standard: 'Standard deviation',
  residual: 'Residual deviation',
  mean: 'Mean absolute error',
  raff: 'Raff close',
  extremes: 'Raff high/low',
} as const
export type Deviation = keyof typeof deviations
export type DrawingKind = keyof typeof drawNames
export const onePoint = (type: DrawingKind) =>
  ['vertical', 'horizontal', 'note', 'up', 'down', 'avwap'].includes(type)
export const threePoint = (type: DrawingKind) =>
  type === 'channel' || type === 'pitchfork' || type === 'timeExtension'
export const timeDrawing = (type: DrawingKind) =>
  type === 'cycles' || type === 'timeRatios' || type === 'timeExtension' || type === 'timeSeries'
export const minimumBars = (type: DrawingKind) =>
  onePoint(type) || type === 'price' ? 1 : threePoint(type) && type !== 'channel' ? 3 : 2
export type Drawing = (
  | { type: 'price'; price: number }
  | { type: Exclude<DrawingKind, 'price'>; from: Anchor; to: Anchor; third?: Anchor }
) &
  ProjectionOptions & {
    stroke?: Stroke
    label?: string
    hidden?: true
    locked?: true
    extend?: true
    drawingId?: string
    mode?: Deviation
    factor?: number
    cycleLines?: true
    elapsed?: true
  }
export const MAX_DRAWINGS = 32
export const defaults: Settings = {
  appearance: defaultAppearance,
  style: 'candles',
  indicators: [],
  previousClose: false,
  volume: true,
  profile: false,
  profileRows: 36,
  sma: false,
  ema: true,
  vwap: true,
  macd: false,
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  smaPeriod: 20,
  emaPeriod: 9,
}

export function validPeriod(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 500
}

export function validMacdPeriods(fast: number, slow: number, signal: number) {
  return validPeriod(fast) && validPeriod(slow) && fast < slow && validPeriod(signal)
}

export function readSettings(input: unknown): Settings {
  const result = { ...defaults }
  if (!input || typeof input !== 'object') return result
  const s = input as Partial<Settings>
  result.appearance = readAppearance(s.appearance)
  if (typeof s.style === 'string' && Object.hasOwn(styleNames, s.style)) result.style = s.style
  const tracks = readTracks(s.tracks),
    strokes = readStrokes(s.strokes),
    tools = readTools(s.tools),
    span = readSpan(s.span)
  if (tracks) result.tracks = tracks
  if (strokes) result.strokes = strokes
  if (tools) result.tools = tools
  if (span) result.span = span
  const bucket = readBucket(s.bucket)
  if (bucket) result.bucket = bucket
  for (const study of ['volume', 'profile', 'sma', 'ema', 'vwap', 'previousClose', 'macd'] as const) {
    if (typeof s[study] === 'boolean') result[study] = s[study]
  }
  if (
    typeof s.profileRows === 'number' &&
    Number.isInteger(s.profileRows) &&
    s.profileRows >= 8 &&
    s.profileRows <= 100
  )
    result.profileRows = s.profileRows
  result.indicators = selections(s.indicators)
  if (validPeriod(s.smaPeriod)) result.smaPeriod = s.smaPeriod
  if (validPeriod(s.emaPeriod)) result.emaPeriod = s.emaPeriod
  const { macdFast, macdSlow, macdSignal } = s
  if (
    typeof macdFast === 'number' &&
    typeof macdSlow === 'number' &&
    typeof macdSignal === 'number' &&
    validMacdPeriods(macdFast, macdSlow, macdSignal)
  )
    Object.assign(result, { macdFast, macdSlow, macdSignal })
  if (s.leftStudy && axisOptions(result).some(({ id }) => id === s.leftStudy))
    result.leftStudy = s.leftStudy
  return result
}

export const isPrice = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 && value < 1e12
const isAnchor = (p: Anchor | null) =>
  !!p && Number.isSafeInteger(p.time) && p.time > 0 && p.time < 253402300800 && isPrice(p.price)

export function drawingLabel(input: unknown) {
  if (typeof input !== 'string' || input.length > 128 || /[\p{Cc}\p{Cf}]/u.test(input)) return ''
  const name = input.trim().normalize('NFC')
  return name.length <= 64 ? name : ''
}

const anchor = ({ time, price }: Anchor) => ({ time, price })
export function readDrawings(input: unknown): Drawing[] {
  if (!Array.isArray(input)) return []
  const result: Drawing[] = []
  const ids = new Set<string>()
  for (const d of input.slice(-MAX_DRAWINGS) as Drawing[]) {
    if (!d || typeof d.type !== 'string' || !Object.hasOwn(drawNames, d.type)) continue
    const { type } = d
    let mark: Drawing
    if (d.type === 'price') {
      if (!isPrice(d.price)) continue
      mark = { type: 'price', price: d.price }
    } else {
      if (!isAnchor(d.from) || !isAnchor(d.to)) continue
      const from = anchor(d.from),
        to = anchor(d.to)
      if (
        onePoint(type)
          ? from.time !== to.time
          : type === 'trend'
            ? from.time >= to.time
            : from.time === to.time
      )
        continue
      mark = { type: d.type, from, to: onePoint(type) ? from : to }
      if (isProjection(type)) {
        const options = projectionOptions(type, d)
        if (!options) continue
        Object.assign(mark, options)
      }
      if (threePoint(type)) {
        if (!d.third || !isAnchor(d.third)) continue
        if (type !== 'channel' && !(from.time < to.time && to.time < d.third.time)) continue
        mark.third = anchor(d.third)
      }
      if (type === 'cycles' && d.cycleLines === true) mark.cycleLines = true
      if ((type === 'timeRatios' || type === 'timeExtension') && d.elapsed === true) mark.elapsed = true
      if (type === 'regression') {
        if (typeof d.mode === 'string' && Object.hasOwn(deviations, d.mode)) mark.mode = d.mode
        if (
          typeof d.factor === 'number' &&
          Number.isFinite(d.factor) &&
          d.factor >= 0.1 &&
          d.factor <= 10
        )
          mark.factor = d.factor
      }
    }
    const label = drawingLabel(d.label)
    if (type === 'note' && !label) continue
    if (label) mark.label = label
    const stroke = readStroke(d.stroke)
    if (stroke) mark.stroke = stroke
    if (d.hidden === true) mark.hidden = true
    if (d.locked === true) mark.locked = true
    if (
      d.extend === true &&
      ['trend', 'channel', 'regression', 'regressionLine', 'quadrant'].includes(type)
    )
      mark.extend = true
    if (
      typeof d.drawingId === 'string' &&
      /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(d.drawingId) &&
      !ids.has(d.drawingId)
    ) {
      ids.add(d.drawingId)
      mark.drawingId = d.drawingId
    }
    result.push(mark)
  }
  return result
}

export function visibleDrawings(drawings: Drawing[], times: Set<number>) {
  return drawings.filter(
    (d) =>
      !d.hidden &&
      (d.type === 'price' ||
        (times.has(d.from.time) && times.has(d.to.time) && (!d.third || times.has(d.third.time)))),
  )
}
