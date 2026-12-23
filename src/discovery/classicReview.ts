import type { Bar } from '../../shared/model.ts'
import { isExtendedClassic, pendingGeometry } from './classicBoundaries.ts'
import { eventDescriptor, patternTypes, type PatternEvent, type PatternId } from './patterns.ts'

export const stages = ['Completed', 'Emerging', 'Both'] as const
export type BreakoutStage = (typeof stages)[number]
export const trends = ['Either', 'Continuation', 'Reversal'] as const
export const strengths = [
  ['initial', 'Initial trend', 0.2],
  ['breakout', 'Breakout strength', 0.2],
  ['volume', 'Volume increase', 20],
  ['uniformity', 'Uniformity', 20],
  ['clarity', 'Clarity', 20],
] as const
export type Measure = (typeof strengths)[number][0]
export type Sensitivity = { trend: (typeof trends)[number] } & Record<Measure, number>
export const standard: Sensitivity = {
  trend: 'Either',
  initial: 0,
  breakout: 0,
  volume: 0,
  uniformity: 0,
  clarity: 0,
}
export interface ClassicFilters {
  baseline: Sensitivity
  custom: Partial<Record<PatternId, Sensitivity>>
}
export const defaultFilters: ClassicFilters = { baseline: standard, custom: {} }
export const canForm = (k: PatternId) =>
  patternTypes[k].family === 'Classic' && k !== 'breakUp' && k !== 'breakDown'
export const activeRule = (s: Sensitivity) => s.trend !== 'Either' || strengths.some(([k]) => s[k] > 0)
export const ruleFor = (rules: ClassicFilters, id: PatternId) => rules.custom[id] ?? rules.baseline
export const lineTints = {
  Gold: 'var(--gold,#ffca75)',
  Blue: 'var(--blue)',
  Green: 'var(--up)',
  Red: 'var(--down)',
  White: 'var(--text)',
} as const

function relative(change: number, base: number) {
  const percent = (change / base) * 100
  return base > 0 && Number.isFinite(percent) ? percent : null
}

// Only use observations through the hit. The initial move ends immediately
// before the first pivot. A flag's own measured pole supplies its initial move.
export function classicMeasures(hit: PatternEvent, bars: Bar[]) {
  const { start, end, shape, pivots, guides } = hit
  const pole = shape?.pole
  const initial = pole
    ? relative(pole.height, pivots[0].price)
    : start >= 2
      ? relative(
          bars[start - 1].close - bars[Math.max(0, start - 5)].close,
          bars[Math.max(0, start - 5)].close,
        )
      : null
  const upward = patternTypes[hit.id].direction === 'Bullish'
  const trend = !initial ? null : initial > 0 === upward ? 'Continuation' : 'Reversal'
  const level = hit.emerging
    ? null
    : shape
      ? upward
        ? shape.resistance
        : shape.support
      : (guides[0]?.[1].price ?? null)
  const breakout = level !== null ? relative(Math.abs(bars[end].close - level), level) : null
  const points = pole ? pivots.slice(1) : pivots
  let shortest = Infinity,
    longest = 0,
    legs = 0,
    variation = 0
  for (let i = 1; i < points.length; i++) {
    const first = points[i - 1].index,
      last = points[i].index
    shortest = Math.min(shortest, last - first)
    longest = Math.max(longest, last - first)
    legs += Math.abs(bars[last].close - bars[first].close)
    for (let j = first + 1; j <= last; j++) variation += Math.abs(bars[j].close - bars[j - 1].close)
  }
  const uniformity = relative(shortest, longest)
  const clarity = relative(legs, variation)
  let sum: number | null = 0,
    high = -Infinity,
    low = Infinity
  for (let i = start; i < end; i++) {
    high = Math.max(high, bars[i].high)
    low = Math.min(low, bars[i].low)
    const vol = bars[i].volume
    if (vol === null || !Number.isFinite(vol) || vol < 0) sum = null
    else if (sum !== null) sum += vol
  }
  const current = bars[end].volume
  const mean = sum !== null ? sum / (end - start) : null
  const volume =
    hit.emerging || current === null || !Number.isFinite(current) || current < 0 || !mean
      ? null
      : relative(current - mean, mean)
  // A single historical height translated from the observed breakout line.
  // Never uses future bars, estimates a likelihood or extrapolates time.
  const height = high - low
  const translated = level !== null ? level + (upward ? height : -height) : 0
  const reference = height > 0 && translated > 0 && Number.isFinite(translated) ? translated : null
  return { initial, trend, level, breakout, volume, uniformity, clarity, height, reference }
}

export function passesSensitivity(hit: PatternEvent, bars: Bar[], criteria: Sensitivity) {
  if (!activeRule(criteria)) return true
  const measures = classicMeasures(hit, bars)
  if (criteria.trend !== 'Either' && criteria.trend !== measures.trend) return false
  return strengths.every(([k, , scale]) => {
    if (!criteria[k] || (hit.emerging && (k === 'breakout' || k === 'volume'))) return true
    const value = measures[k]
    return value !== null && (k === 'initial' ? Math.abs(value) : value) + 1e-9 >= criteria[k] * scale
  })
}

function pendingDescription(id: PatternId) {
  if (isExtendedClassic(id)) return pendingGeometry(id)
  const name =
    id === 'symmetricUp' || id === 'symmetricDown' ? 'Symmetrical triangle' : patternTypes[id].name
  const rule =
    id === 'bottom'
      ? 'Two similar lows surround an intervening peak after a decline.'
      : id === 'top'
        ? 'Two similar highs surround an intervening trough after a rise.'
        : patternTypes[id].rule.split('.')[0] + '.'
  return { name, rule }
}
export function reviewBreakouts(
  events: PatternEvent[],
  bars: Bar[],
  stage: BreakoutStage,
  filters: ClassicFilters = defaultFilters,
) {
  const result: PatternEvent[] = []
  const seen = new Map<string, PatternEvent>()
  for (const hit of events) {
    if (!hit.emerging && stage === 'Emerging') continue
    if (eventDescriptor(hit).family !== 'Classic') {
      result.push(hit)
      continue
    }
    if (hit.emerging && (stage === 'Completed' || hit.end !== bars.length - 1)) continue
    if (!passesSensitivity(hit, bars, ruleFor(filters, hit.id))) continue
    if (!hit.emerging) {
      result.push(hit)
      continue
    }
    const desc = patternTypes[hit.id]
    const { name, rule } = pendingDescription(hit.id)
    const identity = name + '/' + hit.pivots.map((p) => p.index).join('/')
    const earlier = seen.get(identity)
    const side = desc.direction === 'Bullish' ? 'Above' : 'Below'
    if (earlier?.emerging) {
      if (earlier.emerging.side !== side) earlier.emerging.side = 'Both'
      continue
    }
    const observed: PatternEvent = {
      ...hit,
      emerging: { ...hit.emerging, side },
      descriptor: { ...desc, direction: 'Neutral', name: 'Emerging · ' + name, rule },
    }
    seen.set(identity, observed)
    result.push(observed)
  }
  return result
}
