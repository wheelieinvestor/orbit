import type { Bar, Interval, Session } from '../../shared/model.ts'
import { isSymbol, supportsExtended } from '../../shared/symbols.ts'
import { prepareBars } from './studies.ts'

export const compareColor = '#e59eff'
export function compareSymbol(input: string, primary: string, interval: Interval, session: Session) {
  const symbol = input.trim().toUpperCase()
  if (!isSymbol(symbol)) return { error: 'Enter a valid ticker.' }
  if (symbol === primary) return { error: 'Choose a different symbol.' }
  if (session === 'extended' && !supportsExtended(symbol, interval))
    return { error: 'Switch to regular hours to compare this symbol.' }
  return { symbol }
}

export interface ComparisonPoint {
  time: number
  scaled: number
  primary: number
  benchmark: number
  breakAfter: boolean
}

// Primary bars are already validated, sorted and sliced at the replay cursor.
// A discontinuity on either side breaks the line. Never fill a missing close.
export function compareCloses(primary: readonly Bar[], benchmark: readonly Bar[], anchorTime?: number) {
  const points = new Map<number, ComparisonPoint>()
  if (!primary.length || !benchmark.length) return points
  const cursor = primary.at(-1)!.time
  const series = prepareBars(benchmark.filter((b) => b && b.time <= cursor))
  let j = 0,
    anchor = 0,
    base = 0
  if (anchorTime !== undefined) {
    // A percentage axis has one explicit origin, including when the user
    // picked a later bar. Never shift that origin around missing samples.
    anchor = primary.find((bar) => bar.time === anchorTime)?.close ?? 0
    base = series.find((bar) => bar.time === anchorTime)?.close ?? 0
    if (!(anchor > 0 && base > 0)) return points
  }
  let prior: ComparisonPoint | undefined
  for (const bar of primary) {
    while (j < series.length && series[j].time < bar.time) {
      if (prior) prior.breakAfter = true
      j++
    }
    if (j >= series.length) break
    if (series[j].time !== bar.time) {
      if (prior) prior.breakAfter = true
      continue
    }
    const value = series[j++].close
    if (!(value > 0 && bar.close > 0)) {
      if (prior) prior.breakAfter = true
      continue
    }
    if (!points.size && anchorTime === undefined) {
      anchor = bar.close
      base = value
    }
    prior = {
      time: bar.time,
      scaled: anchor * (value / base),
      primary: 100 * (bar.close / anchor - 1),
      benchmark: 100 * (value / base - 1),
      breakAfter: false,
    }
    points.set(bar.time, prior)
  }
  return points
}
