import { chartColors, type ChartColors } from './palette.ts'

export const colorLabels = {
  up: 'Up candle',
  down: 'Down candle',
  volumeUp: 'Up volume',
  volumeDown: 'Down volume',
  blue: 'Line / area',
  grid: 'Grid',
  cursor: 'Cursor',
} as const
export const axisLabels = {
  fitHighLow: 'Fit high/low',
  fitStudies: 'Fit studies',
  fitLevels: 'Fit paper & alerts',
  inverted: 'Invert price scale',
} as const
export const timeLabels = {
  shadeExtended: 'Shade extended hours',
  rollover: 'Session breaks',
  expirationFriday: 'Third Fridays',
  markYears: 'Year breaks',
} as const
export const visibilityLabels = {
  horizontalGrid: 'Horizontal grid',
  verticalGrid: 'Vertical grid',
  priceAxis: 'Price axis',
  timeAxis: 'Time axis',
  navigator: 'Chart Navigator',
  legend: 'Study legends',
  ohlc: 'OHLC strip',
  lastLine: 'Last price line',
  lastLabel: 'Last price label',
  hollow: 'Hollow up candles',
  wicks: 'Show wicks',
  matchVolume: 'Match volume',
  ...axisLabels,
  ...timeLabels,
} as const
export type ColorSlot = keyof typeof colorLabels
export type Visibility = keyof typeof visibilityLabels
export type Appearance = Record<Visibility, boolean> & {
  leftAxis?: true
  colors: Partial<Record<ColorSlot, string>>
  scale: 'linear' | 'log' | 'percent'
  background: 'theme' | 'black' | 'navy' | 'charcoal'
  crosshair: 'free' | 'close' | 'ohlc' | 'hidden' | 'horizontal' | 'vertical'
  bubbles: 'off' | 'loaded' | 'visible'
  percentBubbles: boolean
  lineWidth: 1 | 2 | 3 | 4
  upperMargin: number | null
  lowerMargin: number | null
  expansion: number
}
export const defaultAppearance: Appearance = {
  colors: {},
  scale: 'linear',
  background: 'theme',
  crosshair: 'free',
  upperMargin: null,
  lowerMargin: null,
  expansion: 3,
  horizontalGrid: true,
  verticalGrid: true,
  priceAxis: true,
  timeAxis: true,
  navigator: false,
  legend: true,
  ohlc: true,
  lastLine: true,
  lastLabel: true,
  hollow: false,
  wicks: true,
  matchVolume: false,
  fitHighLow: false,
  fitStudies: true,
  fitLevels: false,
  shadeExtended: false,
  rollover: false,
  expirationFriday: false,
  markYears: false,
  inverted: false,
  bubbles: 'off',
  percentBubbles: false,
  lineWidth: 2,
}
export const maxExpansion = 1000
export const maxMargin = 30
export const slots = Object.keys(colorLabels) as ColorSlot[]
export const toggles = Object.keys(visibilityLabels) as Visibility[]
export const axisKeys = Object.keys(axisLabels) as (keyof typeof axisLabels)[]
export const timeKeys = Object.keys(timeLabels) as (keyof typeof timeLabels)[]
export const displayKeys = toggles.filter(
  (name) => !Object.hasOwn(axisLabels, name) && !Object.hasOwn(timeLabels, name),
)
const hex = /^#[0-9a-f]{6}$/i
export const validDisplayNumber = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max

export function readAppearance(raw: unknown): Appearance {
  const result = { ...defaultAppearance, colors: {} as Appearance['colors'] }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return result
  const input = raw as Partial<Appearance>
  if (input.leftAxis === true) result.leftAxis = true
  if (input.scale === 'log' || input.scale === 'percent') result.scale = input.scale
  if (input.bubbles === 'loaded' || input.bubbles === 'visible') result.bubbles = input.bubbles
  if (typeof input.percentBubbles === 'boolean') result.percentBubbles = input.percentBubbles
  if (input.lineWidth === 1 || input.lineWidth === 3 || input.lineWidth === 4)
    result.lineWidth = input.lineWidth
  if (input.background === 'black' || input.background === 'navy' || input.background === 'charcoal')
    result.background = input.background
  if (
    input.crosshair === 'hidden' ||
    input.crosshair === 'horizontal' ||
    input.crosshair === 'vertical' ||
    input.crosshair === 'close' ||
    input.crosshair === 'ohlc'
  )
    result.crosshair = input.crosshair
  if (validDisplayNumber(input.expansion, maxExpansion)) result.expansion = input.expansion
  for (const k of ['upperMargin', 'lowerMargin'] as const) {
    if (validDisplayNumber(input[k], maxMargin)) result[k] = input[k]
  }
  for (const k of toggles) if (typeof input[k] === 'boolean') result[k] = input[k]
  for (const slot of slots) {
    const value = input.colors?.[slot]
    if (typeof value === 'string' && hex.test(value)) result.colors[slot] = value.toLowerCase()
  }
  return result
}

export function displayColors(classic: boolean | undefined, appearance: Appearance): ChartColors {
  const base = chartColors(classic)
  const custom = appearance.colors
  if (appearance.background === 'theme' && !Object.keys(custom).length) return base
  const background =
    appearance.background === 'theme'
      ? base.background
      : { black: '#000000', navy: '#0b1625', charcoal: '#1b1b1b' }[appearance.background]
  return {
    ...base,
    ...custom,
    background,
    ...(custom.blue ? { areaTop: custom.blue + '55', areaBottom: custom.blue + '05' } : {}),
  }
}

// Native color inputs accept opaque hex. Preserve the default translucent volume
// paints until the user explicitly picks a replacement.
export function colorInput(value: string) {
  if (hex.test(value)) return value
  const rgb = value.match(/^rgba\((\d+),(\d+),(\d+),/)
  return rgb
    ? '#' +
        rgb
          .slice(1)
          .map((n) => Number(n).toString(16).padStart(2, '0'))
          .join('')
    : '#ffffff'
}

export function priceMargins(a: Appearance, compact: boolean, volume: boolean) {
  const top = a.upperMargin ?? (compact ? 12 : 10)
  const bottom = a.lowerMargin ?? (volume ? 22 : 8)
  return { top: top / 100, bottom: Math.max(volume ? 20 : 0, bottom) / 100 }
}

// A very close zoom can be narrower than the requested empty space.
// Leave at least one real bar in view during a seek or zoom.
export function rightEdge(count: number, expansion: number, width = Infinity) {
  return count + Math.min(expansion, Math.max(0, width - 1)) - 0.5
}
