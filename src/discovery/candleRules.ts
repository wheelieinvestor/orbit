import type { Bar } from '../../shared/model.ts'
import type { Descriptor, PatternDirection, PatternEvent, Point } from './patterns.ts'

export const maxCandles = 8,
  maxRelations = 16,
  maxDefinitions = 12
export const candleDirections = ['Any', 'Up', 'Down', 'Doji'] as const
export const points = [
  'open',
  'high',
  'low',
  'close',
  'midpoint',
  'body',
  'range',
  'upper',
  'lower',
] as const
export const comparisons = ['>', '≥', '<', '≤', '=', '≠', 'Near'] as const
export const markerTypes = ['Arrow', 'Circle', 'Square'] as const
export const markerColors = {
  Signal: '',
  Blue: 'var(--blue)',
  Gold: 'var(--gold,#ffca75)',
  Green: 'var(--up)',
  Red: 'var(--down)',
}
export const extrema = ['None', 'Highest high', 'Lowest low'] as const
export const ranges = ['body', 'upper', 'lower'] as const
export type PricePoint = (typeof points)[number]
export type CandleRule = {
  direction: (typeof candleDirections)[number]
  extreme: (typeof extrema)[number]
  body: [number, number]
  upper: [number, number]
  lower: [number, number]
}
export type CandleRelation = {
  left: number
  from: PricePoint
  op: (typeof comparisons)[number]
  right: number
  to: PricePoint
  tolerance: number
}
export interface CandleDefinition {
  name: string
  direction: PatternDirection
  candles: CandleRule[]
  relations: CandleRelation[]
  color: keyof typeof markerColors
  marker: (typeof markerTypes)[number]
}
export const blankCandle = (direction: CandleRule['direction'] = 'Any'): CandleRule => ({
  direction,
  extreme: 'None',
  body: [0, 100],
  upper: [0, 100],
  lower: [0, 100],
})
export const blankDefinition = (): CandleDefinition => ({
  name: '',
  direction: 'Neutral',
  candles: [blankCandle('Up'), blankCandle('Up')],
  relations: [],
  color: 'Signal',
  marker: 'Arrow',
})

function finitePercent(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100
}
function limits(value: unknown) {
  return Array.isArray(value) && value.length === 2 && value.every(finitePercent) && value[0] <= value[1]
}
function shape(c: CandleRule) {
  if (
    !c ||
    !candleDirections.includes(c.direction) ||
    !extrema.includes(c.extreme) ||
    !ranges.every((k) => limits(c[k]))
  )
    return false
  const minBody = c.body[0]
  const maxBody = Math.min(c.body[1], c.direction === 'Doji' ? 10 : 100)
  if (
    (c.direction === 'Up' || c.direction === 'Down') &&
    (maxBody === 0 || c.upper[0] + c.lower[0] >= 100)
  )
    return false
  return (
    minBody <= maxBody &&
    minBody + c.upper[0] + c.lower[0] <= 100 + 1e-9 &&
    maxBody + c.upper[1] + c.lower[1] >= 100 - 1e-9
  )
}
function validRelation(r: CandleRelation, n: number) {
  return (
    !!r &&
    points.includes(r.from) &&
    points.includes(r.to) &&
    comparisons.includes(r.op) &&
    Number.isInteger(r.left) &&
    r.left >= 0 &&
    r.left < n &&
    Number.isInteger(r.right) &&
    r.right >= 0 &&
    r.right < n &&
    (r.left !== r.right || r.from !== r.to) &&
    finitePercent(r.tolerance)
  )
}
export function definitionIssue({ candles, relations, direction, color, marker }: CandleDefinition) {
  if (!Array.isArray(candles) || candles.length < 1 || candles.length > maxCandles)
    return 'Use one to eight candles.'
  if (
    !['Bullish', 'Bearish', 'Neutral'].includes(direction) ||
    typeof color !== 'string' ||
    !Object.hasOwn(markerColors, color) ||
    !markerTypes.includes(marker)
  )
    return 'Choose a valid signal and marker.'
  for (const [i, c] of candles.entries()) {
    if (!shape(c))
      return (
        'Check candle ' +
        (i + 1) +
        '. The body and both wicks must be able to total 100%. A doji body can span up to 10%.'
      )
  }
  if (
    !Array.isArray(relations) ||
    relations.length > maxRelations ||
    !relations.every((r) => validRelation(r, candles.length))
  )
    return 'Choose different points to compare, and use 0–100% for Near.'
  return ''
}
export function validName(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 36 && !/\p{Cc}/u.test(v)
}
// Never treat imported storage as executable expressions. Reconstruct only
// bounded numeric shapes and known enum values, ignoring unrecognized fields.
export function readDefinitions(raw: unknown) {
  const saved: CandleDefinition[] = []
  if (!Array.isArray(raw)) return saved
  for (const v of raw.slice(0, maxDefinitions)) {
    if (!v || !validName(v.name) || definitionIssue(v)) continue
    const name = v.name.trim()
    if (saved.some((w) => w.name.toLowerCase() === name.toLowerCase())) continue
    const { direction, color, marker, candles, relations } = v as CandleDefinition
    saved.push({
      name,
      direction,
      color,
      marker,
      candles: candles.map(({ direction, extreme, body, upper, lower }) => ({
        direction,
        extreme,
        body,
        upper,
        lower,
      })),
      relations: relations.map(({ left, from, op, right, to, tolerance }) => ({
        left,
        from,
        op,
        right,
        to,
        tolerance,
      })),
    })
  }
  return saved
}
// Price references travel with the candle on reorder. Deleting a candle
// drops its relations instead of silently pointing them at its neighbor.
export function rearrange(def: CandleDefinition, index: number, destination: number | null) {
  const indices = def.candles.map((_, i) => i)
  if (
    !indices.includes(index) ||
    (destination === null ? indices.length === 1 : !indices.includes(destination))
  )
    return def
  indices.splice(index, 1)
  if (destination !== null) indices.splice(destination, 0, index)
  return {
    ...def,
    candles: indices.map((i) => def.candles[i]),
    relations: def.relations
      .map((r) => ({ ...r, left: indices.indexOf(r.left), right: indices.indexOf(r.right) }))
      .filter((r) => r.left >= 0 && r.right >= 0),
  }
}

export function measurement(b: Bar, k: PricePoint) {
  switch (k) {
    case 'midpoint':
      return (b.open + b.close) / 2
    case 'body':
      return Math.abs(b.open - b.close)
    case 'range':
      return b.high - b.low
    case 'upper':
      return b.high - Math.max(b.open, b.close)
    case 'lower':
      return Math.min(b.open, b.close) - b.low
    default:
      return b[k]
  }
}
function compare(a: number, b: number, r: CandleRelation) {
  const margin = Number.EPSILON * 16 * Math.max(Math.abs(a), Math.abs(b))
  switch (r.op) {
    case '>':
      return a > b + margin
    case '<':
      return a < b - margin
    case '≥':
      return a >= b - margin
    case '≤':
      return a <= b + margin
    case '=':
      return Math.abs(a - b) <= margin
    case '≠':
      return Math.abs(a - b) > margin
    case 'Near':
      return Math.abs(a - b) <= (Math.abs(b) * r.tolerance) / 100 + margin
  }
}
function matches(def: CandleDefinition, bars: Bar[], end: number) {
  const start = end - def.candles.length + 1
  if (start < 0) return false
  for (const [i, c] of def.candles.entries()) {
    const b = bars[start + i],
      span = b.high - b.low
    if (!(span > 0)) return false
    if (c.direction === 'Up' && !(b.close > b.open)) return false
    if (c.direction === 'Down' && !(b.close < b.open)) return false
    if (c.direction === 'Doji' && measurement(b, 'body') > span * (0.1 + 1e-12)) return false
    for (const k of ranges) {
      const share = (measurement(b, k) * 100) / span
      if (share < c[k][0] - 1e-9 || share > c[k][1] + 1e-9) return false
    }
    if (c.extreme !== 'None')
      for (let j = start; j <= end; j++) {
        if (c.extreme === 'Highest high' ? bars[j].high > b.high : bars[j].low < b.low) return false
      }
  }
  return def.relations.every((r) =>
    compare(measurement(bars[start + r.left], r.from), measurement(bars[start + r.right], r.to), r),
  )
}
export function describeDefinition(def: CandleDefinition) {
  const conditions = def.candles.map((c, i) => {
    const details = [c.direction + (c.extreme === 'None' ? '' : ' · ' + c.extreme)]
    for (const k of ranges)
      if (c[k][0] > 0 || c[k][1] < 100) details.push(k + ' ' + c[k].join('–') + '%')
    return '#' + (i + 1) + ' ' + details.join(' · ')
  })
  for (const r of def.relations)
    conditions.push(
      '#' +
        (r.left + 1) +
        ' ' +
        r.from +
        ' ' +
        r.op +
        (r.op === 'Near' ? ' ±' + r.tolerance + '%' : '') +
        ' #' +
        (r.right + 1) +
        ' ' +
        r.to,
    )
  return conditions.join('. ') + '.'
}
const pricePoint = (k: PricePoint) => !['body', 'range', 'upper', 'lower'].includes(k)
// Call only after the scanner validates the complete source series. The
// editor and scanner both use this same predicate and the same completed bars.
export function customHits(def: CandleDefinition, bars: Bar[], within: number) {
  if (definitionIssue(def)) return []
  const descriptor: Descriptor = {
    name: def.name,
    rule: describeDefinition(def),
    family: 'User defined',
    direction: def.direction,
    length: def.candles.length,
  }
  const hits: PatternEvent[] = []
  for (let end = Math.max(def.candles.length - 1, bars.length - within); end < bars.length; end++) {
    if (!matches(def, bars, end)) continue
    const start = end - def.candles.length + 1
    const point = (index: number, field: PricePoint): Point => ({
      index: start + index,
      price: measurement(bars[start + index], field),
    })
    const guides: [Point, Point][] = def.relations
      .filter((r) => pricePoint(r.from) && pricePoint(r.to))
      .map((r) => [point(r.left, r.from), point(r.right, r.to)])
    hits.push({
      id: 'userPattern',
      descriptor,
      marker: def.marker,
      color: def.color,
      start,
      end,
      pivots: [],
      guides,
    })
  }
  return hits
}
