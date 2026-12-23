import type { Bar } from '../../shared/model.ts'
import type { Descriptor, PatternConfig, PatternEvent, Pivot, Point } from './patterns.ts'

// The name describes the formation. The direction is always the observed
// breakout, including a break against a preceding flag or pennant pole.
const classicShapes = {
  channelUp: [
    'channel up',
    4,
    'Two rising lows set support. A parallel line from the first high must also fit the second high.',
  ],
  channelDown: [
    'channel down',
    4,
    'Two falling highs set resistance. A parallel line from the first low must also fit the second low.',
  ],
  rectangle: [
    'rectangle',
    4,
    'Two comparable highs and two comparable lows form a horizontal range. The fitted edges must be nearly parallel.',
  ],
  fallingWedge: [
    'falling wedge',
    5,
    'Five alternating turns define two falling lines. Resistance descends faster than support, and the lines have yet to meet.',
  ],
  risingWedge: [
    'rising wedge',
    5,
    'Five alternating turns define two rising lines. Support rises faster than resistance, and the lines have yet to meet.',
  ],
  flag: [
    'flag',
    5,
    'A steep pole leads into a smaller channel sloping the other way. The channel has at least two highs and two lows.',
  ],
  pennant: [
    'pennant',
    6,
    'A steep pole leads into a smaller, counter-sloping wedge with five alternating turns. The lines must still be apart.',
  ],
} as const
type Shape = keyof typeof classicShapes
function shape(key: Shape, up: boolean): Descriptor {
  const [name, length, description] = classicShapes[key]
  const direction = up ? 'Bullish' : 'Bearish'
  return {
    name: direction + ' ' + name,
    direction,
    family: 'Classic',
    length,
    rule:
      description + (up ? ' A close above resistance confirms.' : ' A close below support confirms.'),
  }
}
export const additionalClassic = {
  channelUpBull: shape('channelUp', true),
  channelUpBear: shape('channelUp', false),
  channelDownBull: shape('channelDown', true),
  channelDownBear: shape('channelDown', false),
  fallingWedgeBull: shape('fallingWedge', true),
  fallingWedgeBear: shape('fallingWedge', false),
  risingWedgeBull: shape('risingWedge', true),
  risingWedgeBear: shape('risingWedge', false),
  flagBull: shape('flag', true),
  flagBear: shape('flag', false),
  pennantBull: shape('pennant', true),
  pennantBear: shape('pennant', false),
  rectangleBull: shape('rectangle', true),
  rectangleBear: shape('rectangle', false),
}
type ClassicId = keyof typeof additionalClassic
export const isExtendedClassic = (id: string): id is ClassicId => Object.hasOwn(additionalClassic, id)
export function pendingGeometry(id: ClassicId) {
  const [name, , rule] = classicShapes[id.slice(0, -4) as Shape]
  return { name, rule }
}
export function classicMinimum(id: ClassicId, cfg: PatternConfig) {
  const legs = additionalClassic[id].length - 1
  // Equal-side extrema must be more than strength bars apart.
  const span = Math.floor(legs / 2) * (cfg.strength + 1) + (legs % 2)
  const n = Math.max(cfg.minLength, span + cfg.strength + 1)
  return n > cfg.maxLength ? Infinity : cfg.strength + n
}
export interface ClassicEvidence {
  resistance: number
  support: number
  upperSlope: number
  lowerSlope: number
  initialWidth: number
  turns: number
  pole?: { height: number; bars: number }
}
type Boundary = { origin: Point; slope: number }
const at = (line: Boundary, index: number) =>
  line.origin.price + (index - line.origin.index) * line.slope
const guide = (line: Boundary, start: number, end: number): [Point, Point] => [
  { index: start, price: at(line, start) },
  { index: end, price: at(line, end) },
]
function through(points: Pivot[]): Boundary {
  const origin = points[0],
    last = points.at(-1)!
  return { origin, slope: (last.price - origin.price) / (last.index - origin.index) }
}

function boundaries(points: Pivot[], tolerance: number) {
  const peaks = points.filter((p) => p.high),
    troughs = points.filter((p) => !p.high)
  const high = through(peaks),
    low = through(troughs)
  const span = points.at(-1)!.index - points[0].index
  const ceiling = Math.max(...peaks.map((p) => p.price)),
    floor = Math.min(...troughs.map((p) => p.price))
  const eps = ceiling * Number.EPSILON * 16
  const margin = ceiling * tolerance + eps
  const gapChange = (low.slope - high.slope) * span
  const flat = (series: Pivot[]) =>
    Math.abs(series.at(-1)!.price - series[0].price) <=
    Math.max(...series.map((p) => p.price)) * tolerance + eps
  const fits = (line: Boundary, series: Pivot[]) =>
    series.every((p) => Math.abs(p.price - at(line, p.index)) <= p.price * tolerance + eps)
  if (points.length === 4 && flat(peaks) && flat(troughs) && Math.abs(gapChange) <= margin) {
    return {
      key: 'rectangle' as const,
      upper: { origin: { index: points[0].index, price: ceiling }, slope: 0 },
      lower: { origin: { index: points[0].index, price: floor }, slope: 0 },
    }
  }
  if (flat(peaks) || flat(troughs) || Math.sign(high.slope) !== Math.sign(low.slope)) return
  const rising = low.slope > 0
  if (points.length === 4) {
    const slope = rising ? low.slope : high.slope
    const upper = { ...high, slope },
      lower = { ...low, slope }
    if (Math.abs(gapChange) > margin || !fits(upper, peaks) || !fits(lower, troughs)) return
    return { key: rising ? ('channelUp' as const) : ('channelDown' as const), upper, lower }
  }
  // Wedges require three touches on one side and two on the other. Merely
  // observing two sloping sides is insufficient without real contraction.
  if (gapChange <= margin || !fits(high, peaks) || !fits(low, troughs)) return
  for (let k = 2; k < points.length; k++)
    if (rising ? points[k].price <= points[k - 2].price : points[k].price >= points[k - 2].price) return
  return { key: rising ? ('risingWedge' as const) : ('fallingWedge' as const), upper: high, lower: low }
}

function formation(
  bars: Bar[],
  end: number,
  swings: Pivot[],
  count: 4 | 5,
  config: PatternConfig,
  events: PatternEvent[],
  includeEmerging: boolean,
) {
  if (swings.length < count) return
  const points = swings.slice(-count)
  const first = points[0],
    start = first.index
  if (end - start + 1 > config.maxLength) return
  const tolerance = config.tolerance / 100
  const lines = boundaries(points, tolerance)
  if (!lines) return
  const { upper, lower, key } = lines
  const resistance = at(upper, end),
    support = at(lower, end)
  const initialWidth = at(upper, start) - at(lower, start)
  const eps = Number.EPSILON * 16 * Math.max(at(upper, start), resistance)
  if (
    at(lower, start) <= 0 ||
    support <= 0 ||
    resistance - support <= eps ||
    initialWidth < Math.max(0.005, tolerance) * at(upper, start)
  )
    return
  const above = bars[end].close > resistance + eps
  const inside = !above && bars[end].close >= support - eps
  if (inside && !includeEmerging) return
  // Test the whole bounded, already-closed segment. A re-entry and second
  // break, or a break before we knew the last swing, cannot reuse the shape.
  let peak = 0,
    trough = Infinity
  for (let j = start; j < end; j++) {
    const bar = bars[j]
    if (bar.close > at(upper, j) + eps || bar.close < at(lower, j) - eps) return
    peak = Math.max(peak, bar.high)
    trough = Math.min(trough, bar.low)
  }
  const geometry = {
    resistance,
    support,
    upperSlope: upper.slope,
    lowerSlope: lower.slope,
    initialWidth,
    turns: count,
  }
  const guides: [Point, Point][] = [guide(upper, start, end), guide(lower, start, end)]
  function emit(name: Shape, pivots: Pivot[], shape: ClassicEvidence) {
    const from = pivots[0].index
    if (end - from + 1 < config.minLength || end - from + 1 > config.maxLength) return
    if (inside) {
      // Keep the two eligible rules separate until after direction and trend
      // filters. The results table groups both into one observed formation.
      for (const side of ['Bull', 'Bear'] as const) {
        const id: ClassicId = `${name}${side}`
        events.push({ id, start: from, end, pivots, guides, shape, emerging: { support, resistance } })
      }
    } else {
      const id: ClassicId = `${name}${above ? 'Bull' : 'Bear'}`
      events.push({ id, start: from, end, pivots, guides, shape })
    }
  }
  emit(key, points, geometry)
  const anchor = swings.at(-count - 1)
  if (!anchor || key === 'rectangle') return
  const poleBars = start - anchor.index
  const poleMove = first.price - anchor.price
  if (inside) {
    peak = Math.max(peak, bars[end].high)
    trough = Math.min(trough, bars[end].low)
  }
  // A small counter-trend segment must follow an immediately preceding
  // steeper move that exceeds the entire high-low span of the pullback.
  if (
    (upper.slope < 0 ? !first.high || poleMove <= 0 : first.high || poleMove >= 0) ||
    Math.abs(poleMove) <= peak - trough + eps ||
    Math.abs(poleMove) <= poleBars * Math.max(Math.abs(upper.slope), Math.abs(lower.slope)) + eps
  )
    return
  const pole = { height: poleMove, bars: poleBars }
  emit(count === 4 ? 'flag' : 'pennant', [anchor, ...points], { ...geometry, pole })
}

// The calling detector retains at most six strict, alternating, confirmed
// pivots. This keeps both candidate counts and historic inspections bounded.
export function classicBoundaries(
  bars: Bar[],
  end: number,
  swings: Pivot[],
  config: PatternConfig,
  events: PatternEvent[],
  includeEmerging = false,
) {
  formation(bars, end, swings, 4, config, events, includeEmerging)
  formation(bars, end, swings, 5, config, events, includeEmerging)
}
