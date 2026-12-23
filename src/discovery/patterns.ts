import type { Bar } from '../../shared/model.ts'
import { fibonacciTypes, fibonacciMatches, type RatioEvidence } from './fibonacci.ts'
import type { CandleDefinition } from './candleRules.ts'
import {
  additionalCandles,
  candleDefaults,
  candleIssue,
  candleMinimum,
  isLibraryCandle,
  type CandleSettings,
} from './candleLibrary.ts'
import { candleMatcher, type CandleMeasurement } from './candleDetection.ts'
import {
  additionalClassic,
  classicBoundaries,
  classicMinimum,
  isExtendedClassic,
  type ClassicEvidence,
} from './classicBoundaries.ts'

type Family = 'Candlestick' | 'Classic' | 'Fibonacci' | 'User defined'
export const directions = ['Bullish', 'Bearish', 'Neutral'] as const
export type PatternDirection = (typeof directions)[number]
export type Descriptor = {
  name: string
  family: Family
  direction: PatternDirection
  rule: string
  length: number
}
const candle = (name: string, direction: PatternDirection, rule: string, length = 1): Descriptor => ({
  name,
  direction,
  rule,
  length,
  family: 'Candlestick',
})
const classic = (name: string, direction: PatternDirection, rule: string): Descriptor => ({
  name,
  direction,
  rule,
  length: 1,
  family: 'Classic',
})
export const patternTypes = {
  userPattern: {
    ...candle('User pattern', 'Neutral', 'Configured custom candles.'),
    family: 'User defined',
  } as Descriptor,
  ...fibonacciTypes,
  ...additionalCandles,
  doji: candle('Doji', 'Neutral', 'Nonzero range with a body no larger than 10% of the range.'),
  inside: candle(
    'Inside bar',
    'Neutral',
    'The high is lower and the low higher than on the preceding bar.',
    2,
  ),
  hammer: candle(
    'Hammer',
    'Bullish',
    'After three falling closes, a short body at the top of the range, a lower wick at least twice the body and an upper wick no longer than half the body.',
    4,
  ),
  star: candle(
    'Shooting star',
    'Bearish',
    'After three rising closes, a short body at the bottom of the range, an upper wick at least twice the body and a lower wick no longer than half the body.',
    4,
  ),
  engulfUp: candle(
    'Bullish engulfing',
    'Bullish',
    'A falling sequence ends in a down candle. A rising body strictly covers that entire body.',
    4,
  ),
  engulfDown: candle(
    'Bearish engulfing',
    'Bearish',
    'A rising sequence ends in an up candle. A falling body strictly covers that entire body.',
    4,
  ),
  haramiUp: candle(
    'Bullish harami',
    'Bullish',
    'After three falling closes, a small rising body is contained in the preceding down body and at most half its height.',
    4,
  ),
  haramiDown: candle(
    'Bearish harami',
    'Bearish',
    'After three rising closes, a small falling body is contained in the preceding up body and at most half its height.',
    4,
  ),
  piercing: candle(
    'Piercing line',
    'Bullish',
    'After a decline, the candle opens below the previous low and closes above the midpoint but below the open of the prior down body.',
    4,
  ),
  cloud: candle(
    'Dark cloud cover',
    'Bearish',
    'After a rise, the candle opens above the previous high and closes below the midpoint but above the open of the prior up body.',
    4,
  ),
  morning: candle(
    'Morning star',
    'Bullish',
    'A downtrend ends in a long down body, a short body below it and an up candle closing above the first midpoint.',
    5,
  ),
  evening: candle(
    'Evening star',
    'Bearish',
    'An uptrend ends in a long up body, a short body above it and a down candle closing below the first midpoint.',
    5,
  ),
  soldiers: candle(
    'Three white soldiers',
    'Bullish',
    'Three long rising bodies close successively higher. Each subsequent open lies inside the prior body and all closes lie in the top quarter of their ranges.',
    3,
  ),
  crows: candle(
    'Three black crows',
    'Bearish',
    'Three long falling bodies close successively lower. Each subsequent open lies inside the prior body and all closes lie in the bottom quarter of their ranges.',
    3,
  ),
  breakUp: classic(
    'Range breakout',
    'Bullish',
    'First close above the previous range high. The comparison excludes the current bar.',
  ),
  breakDown: classic(
    'Range breakdown',
    'Bearish',
    'First close below the previous range low. The comparison excludes the current bar.',
  ),
  bottom: classic(
    'Double bottom',
    'Bullish',
    'After a decline, two similar lows and a close above the intervening peak.',
  ),
  top: classic(
    'Double top',
    'Bearish',
    'After a rise, two similar highs and a close below the intervening trough.',
  ),
  tripleBottom: classic(
    'Triple bottom',
    'Bullish',
    'Three comparable lows with two separating peaks. The close must clear both peaks.',
  ),
  tripleTop: classic(
    'Triple top',
    'Bearish',
    'Three comparable highs with two separating troughs. The close must break both troughs.',
  ),
  inverse: classic(
    'Inverse head and shoulders',
    'Bullish',
    'The middle trough is lower than both shoulders. The close crosses the line through the two intervening highs.',
  ),
  shoulders: classic(
    'Head and shoulders',
    'Bearish',
    'The middle peak is higher than both shoulders. The close crosses the line through the two intervening lows.',
  ),
  ascending: classic(
    'Ascending triangle',
    'Bullish',
    'Two similar highs and rising lows. The close breaks above both highs before the projected lines meet.',
  ),
  descending: classic(
    'Descending triangle',
    'Bearish',
    'Two similar lows and falling highs. The close breaks below both lows before the projected lines meet.',
  ),
  symmetricUp: classic(
    'Symmetrical triangle up',
    'Bullish',
    'Lower highs and higher lows converge. The close breaks above the upper boundary before the apex.',
  ),
  symmetricDown: classic(
    'Symmetrical triangle down',
    'Bearish',
    'Lower highs and higher lows converge. The close breaks below the lower boundary before the apex.',
  ),
  ...additionalClassic,
}
export type PatternId = keyof typeof patternTypes
export const patternIds: PatternId[] = (Object.keys(patternTypes) as PatternId[]).filter(
  (k) => k !== 'userPattern',
)
export interface PatternConfig extends Partial<CandleSettings> {
  ratioTolerance?: number
  within: number
  range: number
  strength: number
  tolerance: number
  minLength: number
  maxLength: number
}
export const defaultPatterns: PatternConfig = {
  ...candleDefaults,
  ratioTolerance: 5,
  within: 10,
  range: 20,
  strength: 2,
  tolerance: 1,
  minLength: 6,
  maxLength: 60,
}
export interface Point {
  index: number
  price: number
}
export interface Pivot extends Point {
  high: boolean
}
export interface PatternEvent {
  emerging?: { support: number; resistance: number; side?: 'Above' | 'Below' | 'Both' }
  shape?: ClassicEvidence
  candle?: CandleMeasurement
  descriptor?: Descriptor
  marker?: CandleDefinition['marker']
  color?: CandleDefinition['color']
  evidence?: RatioEvidence
  id: PatternId
  start: number
  end: number
  pivots: Point[]
  guides: [Point, Point][]
}
export const eventDescriptor = (event: PatternEvent) => event.descriptor ?? patternTypes[event.id]
const integer = (v: number, lo: number, hi: number) => Number.isInteger(v) && v >= lo && v <= hi
export function patternIssue(config: PatternConfig) {
  const extended = candleIssue(config)
  if (extended) return extended
  if (
    config.ratioTolerance !== undefined &&
    !(
      Number.isFinite(config.ratioTolerance) &&
      config.ratioTolerance >= 0.1 &&
      config.ratioTolerance <= 10
    )
  )
    return 'Use a ratio tolerance of 0.1–10%.'
  if (!integer(config.within, 1, 100)) return 'Use 1–100 recent bars.'
  if (!integer(config.range, 3, 100)) return 'Use 3–100 prior bars for a range break.'
  if (!integer(config.strength, 1, 5)) return 'Use 1–5 bars on each side of a swing.'
  if (!(Number.isFinite(config.tolerance) && config.tolerance >= 0.1 && config.tolerance <= 5))
    return 'Use a price tolerance of 0.1–5%.'
  if (!integer(config.minLength, 3, 120) || !integer(config.maxLength, config.minLength, 120))
    return 'Use increasing pattern lengths from 3 to 120 bars.'
  return ''
}
// A scan is an OR across the selected patterns. Require enough history for
// at least one. Equal-kind pivots must be more than strength bars apart.
export function minimumHistory(
  selected: PatternId[],
  direction: PatternDirection | 'All',
  config: PatternConfig,
) {
  const eligible = selected.filter((k) => direction === 'All' || patternTypes[k].direction === direction)
  if (!eligible.length) return 0
  return Math.min(
    ...eligible.map((k) => {
      if (isLibraryCandle(k)) return candleMinimum(k, config)
      if (isExtendedClassic(k)) return classicMinimum(k, config)
      if (patternTypes[k].family === 'Candlestick') return patternTypes[k].length
      if (patternTypes[k].family === 'Fibonacci') {
        const legs = patternTypes[k].length - 1
        const span = Math.floor(legs / 2) * (config.strength + 1) + (legs % 2)
        const length = Math.max(config.minLength, span + config.strength + 1)
        return length > config.maxLength ? Infinity : config.strength + length
      }
      if (k === 'breakUp' || k === 'breakDown') return config.range + 1
      const triangle =
        k === 'ascending' || k === 'descending' || k === 'symmetricUp' || k === 'symmetricDown'
      const double = k === 'bottom' || k === 'top'
      const pair = config.strength + 1
      const pivotSpan = triangle ? pair + 1 : double ? pair : 2 * pair
      const length = Math.max(config.minLength, pivotSpan + 1 + config.strength)
      if (length > config.maxLength) return Infinity
      return Math.max(config.strength, triangle ? 0 : 3) + length
    }),
  )
}
const body = (b: Bar) => Math.abs(b.close - b.open)
const span = (b: Bar) => b.high - b.low
const rising = (b: Bar) => b.close > b.open
const falling = (b: Bar) => b.close < b.open
const upper = (b: Bar) => b.high - Math.max(b.close, b.open)
const lower = (b: Bar) => Math.min(b.close, b.open) - b.low
const long = (b: Bar) => span(b) > 0 && body(b) >= span(b) * 0.6
const midpoint = (b: Bar) => (b.open + b.close) / 2
const trend = (bars: Bar[], end: number, sign: number) =>
  end >= 2 &&
  sign * (bars[end].close - bars[end - 1].close) > 0 &&
  sign * (bars[end - 1].close - bars[end - 2].close) > 0

function candles(bars: Bar[], i: number, add: (id: PatternId, count: number) => void) {
  const c = bars[i],
    b = bars[i - 1],
    a = bars[i - 2]
  if (!span(c)) return
  if (body(c) <= span(c) * 0.1) add('doji', 1)
  if (!b) return
  if (c.high < b.high && c.low > b.low) add('inside', 2)
  const up = trend(bars, i - 1, 1),
    down = trend(bars, i - 1, -1)
  if (body(c) > span(c) * 0.1 && body(c) <= span(c) / 3) {
    if (down && lower(c) >= body(c) * 2 && upper(c) <= body(c) * 0.5) add('hammer', 1)
    if (up && upper(c) >= body(c) * 2 && lower(c) <= body(c) * 0.5) add('star', 1)
  }
  if (down && falling(b) && rising(c)) {
    if (c.open < b.close && c.close > b.open) add('engulfUp', 2)
    if (c.open > b.close && c.close < b.open && body(c) <= body(b) / 2) add('haramiUp', 2)
    if (c.open < b.low && c.close > midpoint(b) && c.close < b.open) add('piercing', 2)
  }
  if (up && rising(b) && falling(c)) {
    if (c.open > b.close && c.close < b.open) add('engulfDown', 2)
    if (c.open < b.close && c.close > b.open && body(c) <= body(b) / 2) add('haramiDown', 2)
    if (c.open > b.high && c.close < midpoint(b) && c.close > b.open) add('cloud', 2)
  }
  if (!a || !long(a)) return
  if (body(b) <= body(a) * 0.35) {
    if (
      trend(bars, i - 2, -1) &&
      falling(a) &&
      Math.max(b.close, b.open) < a.close &&
      rising(c) &&
      c.close > midpoint(a)
    )
      add('morning', 3)
    if (
      trend(bars, i - 2, 1) &&
      rising(a) &&
      Math.min(b.close, b.open) > a.close &&
      falling(c) &&
      c.close < midpoint(a)
    )
      add('evening', 3)
  }
  if (!long(b) || !long(c)) return
  if (
    [a, b, c].every((v) => rising(v) && upper(v) <= span(v) * 0.25) &&
    a.close < b.close &&
    b.close < c.close &&
    b.open > a.open &&
    b.open < a.close &&
    c.open > b.open &&
    c.open < b.close
  )
    add('soldiers', 3)
  if (
    [a, b, c].every((v) => falling(v) && lower(v) <= span(v) * 0.25) &&
    a.close > b.close &&
    b.close > c.close &&
    b.open < a.open &&
    b.open > a.close &&
    c.open < b.open &&
    c.open > b.close
  )
    add('crows', 3)
}

// The candidate at i-strength becomes knowable only when bar i closes. Never
// mark its historical position as a signal or revisit a previously emitted hit.
function confirmedSwing(bars: Bar[], i: number, strength: number): Pivot | null {
  if (i < 2 * strength) return null
  const index = i - strength
  const v = bars[index]
  let high = true,
    low = true
  for (let k = i - 2 * strength; k <= i; k++) {
    if (k === index) continue
    high = high && v.high > bars[k].high
    low = low && v.low < bars[k].low
  }
  return high === low ? null : { index, price: high ? v.high : v.low, high }
}
function line(a: Point, b: Point, t: number) {
  return a.price + ((b.price - a.price) * (t - a.index)) / (b.index - a.index)
}
const horizontal = (start: number, end: number, price: number): [Point, Point] => [
  { index: start, price },
  { index: end, price },
]
const projected = (a: Point, b: Point, end: number): [Point, Point] => [
  a,
  { index: end, price: line(a, b, end) },
]

function structures(
  bars: Bar[],
  i: number,
  swings: Pivot[],
  config: PatternConfig,
  seen: Set<string>,
  events: PatternEvent[],
  includeEmerging: boolean,
) {
  if (swings.length < 3) return
  const latest = swings.at(-1)!
  // A sign change mirrors tops and bottoms. Positive means a breakout above
  // resistance after the last low, negative a breakdown after the last high.
  const sign = latest.high ? -1 : 1
  const bullish = sign === 1
  const z = (p: Point) => sign * p.price
  const tolerance = config.tolerance / 100
  const alike = (...p: Point[]) => {
    const prices = p.map((v) => v.price)
    return Math.max(...prices) - Math.min(...prices) <= Math.max(...prices) * tolerance
  }
  const height = (p: Point) => p.price * Math.max(0.005, tolerance)
  const priorTrend = (p: Point) =>
    p.index >= 3 && sign * (bars[p.index - 3].close - bars[p.index - 1].close) > 0
  const emit = (
    id: PatternId,
    points: Point[],
    guides: [Point, Point][],
    prior = guides[0][1].price,
  ) => {
    const start = points[0].index
    const [origin, end] = guides[0]
    const inside = sign * (bars[i].close - end.price) <= 0
    if (inside ? !includeEmerging : sign * (bars[i - 1].close - prior) > 0) return
    const key = id + '/' + points.map((v) => v.index).join('/')
    if (i - start + 1 < config.minLength || i - start + 1 > config.maxLength || seen.has(key)) return
    // The opposite edge of a reversal is the most extreme peak/trough.
    // A setup expires on any prior close through either edge, even before
    // its last pivot became observable. Only the confirming close can break out.
    const opposite = guides[1] ?? horizontal(start, i, sign * Math.min(...points.map(z)))
    const through = inside ? i : i - 1
    for (let j = start; j <= through; j++) {
      const trigger = line(origin, end, j)
      const other = line(opposite[0], opposite[1], j)
      if (
        trigger <= 0 ||
        other <= 0 ||
        sign * (trigger - other) <= 0 ||
        sign * (bars[j].close - trigger) > 0 ||
        sign * (bars[j].close - other) < 0
      )
        return
    }
    if (!inside) {
      events.push({ id, start, end: i, pivots: points, guides })
      seen.add(key)
      return
    }
    const [upper, lower] = bullish ? [guides[0], opposite] : [opposite, guides[0]]
    events.push({
      id,
      start,
      end: i,
      pivots: points,
      guides: [upper, lower],
      emerging: { resistance: upper[1].price, support: lower[1].price },
    })
  }
  const [a, b, c] = swings.slice(-3)
  if (priorTrend(a) && alike(a, c) && z(b) - Math.max(z(a), z(c)) >= height(b))
    emit(bullish ? 'bottom' : 'top', [a, b, c], [horizontal(b.index, i, b.price)])
  if (swings.length >= 4) {
    const [r1, s1, r2, s2] = swings.slice(-4)
    const slope = z(s2) - z(s1)
    const flat = sign * Math.max(z(r1), z(r2))
    const lowerEdge = line(s1, s2, i)
    const upperEdge = line(r1, r2, i)
    if (slope >= height(s1) && z(r2) > z(s2)) {
      if (alike(r1, r2) && sign * (flat - lowerEdge) > 0)
        emit(
          bullish ? 'ascending' : 'descending',
          [r1, s1, r2, s2],
          [horizontal(r1.index, i, flat), projected(s1, s2, i)],
        )
      if (!alike(r1, r2) && z(r1) - z(r2) >= height(r1) && sign * (upperEdge - lowerEdge) > 0)
        emit(
          bullish ? 'symmetricUp' : 'symmetricDown',
          [r1, s1, r2, s2],
          [projected(r1, r2, i), projected(s1, s2, i)],
          line(r1, r2, i - 1),
        )
    }
  }
  if (swings.length < 5) return
  const [left, first, head, second, right] = swings.slice(-5)
  if (!priorTrend(left) || !alike(left, right)) return
  const peaks = Math.min(z(first), z(second))
  if (peaks - Math.max(z(left), z(head), z(right)) < height(head)) return
  const level = sign * Math.max(z(first), z(second))
  const points = [left, first, head, second, right]
  if (alike(left, head, right))
    emit(bullish ? 'tripleBottom' : 'tripleTop', points, [horizontal(first.index, i, level)])
  const neck = line(first, second, i)
  if (
    !alike(left, head, right) &&
    Math.min(z(left), z(right)) - z(head) >= height(head) &&
    sign * neck > z(right)
  )
    emit(
      bullish ? 'inverse' : 'shoulders',
      points,
      [projected(first, second, i)],
      line(first, second, i - 1),
    )
}

export function usableBars(bars: Bar[], ceiling = 253402300799) {
  if (!Array.isArray(bars) || !bars.length) return false
  for (let i = 0; i < bars.length; i++) if (!Object.hasOwn(bars, i)) return false
  return bars.every(
    (v, i) =>
      !!v &&
      Number.isSafeInteger(v.time) &&
      v.time > 0 &&
      v.time <= ceiling &&
      (!i || v.time > bars[i - 1].time) &&
      [v.open, v.close, v.low, v.high].every((n) => Number.isFinite(n) && n > 0 && n <= 1e12) &&
      v.low <= Math.min(v.open, v.close) &&
      v.high >= Math.max(v.open, v.close),
  )
}

export function detectPatterns(
  bars: Bar[],
  config: PatternConfig = defaultPatterns,
  includeEmerging = false,
): PatternEvent[] {
  if (patternIssue(config) || !Array.isArray(bars) || bars.length > 300 || !usableBars(bars)) return []
  const hits: PatternEvent[] = []
  const swings: Pivot[] = []
  const seen = new Set<string>()
  const scanCandles = candleMatcher(bars, config)
  let above = false,
    below = false
  for (let i = 0; i < bars.length; i++) {
    scanCandles(i, hits)
    candles(bars, i, (id, count) =>
      hits.push({ id, start: i - count + 1, end: i, pivots: [], guides: [] }),
    )
    if (i >= config.range) {
      let high = -Infinity,
        low = Infinity
      for (let k = i - config.range; k < i; k++) {
        high = Math.max(high, bars[k].high)
        low = Math.min(low, bars[k].low)
      }
      const over = bars[i].close > high,
        under = bars[i].close < low
      if (over && !above)
        hits.push({
          id: 'breakUp',
          start: i - config.range,
          end: i,
          pivots: [],
          guides: [horizontal(i - config.range, i, high)],
        })
      if (under && !below)
        hits.push({
          id: 'breakDown',
          start: i - config.range,
          end: i,
          pivots: [],
          guides: [horizontal(i - config.range, i, low)],
        })
      above = over
      below = under
    }
    const point = confirmedSwing(bars, i, config.strength)
    if (point) {
      const tail = swings.at(-1)
      if (!tail || tail.high !== point.high) swings.push(point)
      else if (point.high ? point.price > tail.price : point.price < tail.price)
        swings[swings.length - 1] = point
      if (swings.length > 6) swings.shift()
      hits.push(...fibonacciMatches(swings, i, config))
    }
    const forming = includeEmerging && i === bars.length - 1
    classicBoundaries(bars, i, swings, config, hits, forming)
    structures(bars, i, swings, config, seen, hits, forming)
  }
  return hits
}
export function recentPatterns(
  events: PatternEvent[],
  count: number,
  within: number,
  selected: PatternId[],
  direction: PatternDirection | 'All',
) {
  const picked = new Set(selected)
  return events
    .filter(
      (event) =>
        event.end >= count - within &&
        event.end < count &&
        picked.has(event.id) &&
        (direction === 'All' || eventDescriptor(event).direction === direction),
    )
    .reverse()
}

// As each new symbol arrives, reuse the detections for prior immutable bars.
// The cache belongs to a single configuration and holds no history alive.
export function patternDetector(config: PatternConfig, includeEmerging = false) {
  const results = new WeakMap<Bar[], PatternEvent[]>()
  return (bars: Bar[]) => {
    const known = results.get(bars)
    if (known) return known
    const events = detectPatterns(bars, config, includeEmerging)
    results.set(bars, events)
    return events
  }
}
