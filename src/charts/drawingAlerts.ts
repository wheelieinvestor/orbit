import type { Bar, Quote, Session } from '../../shared/model.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { checkQuote, validThreshold, type Direction, type JournalEntry } from '../journal/state.ts'
import { sessionSegments } from './aggregation.ts'
import { fibLevels } from './annotations.ts'
import type { BarClock } from './chartSync.ts'
import { regressionBand } from './drawingMath.ts'
import { pitchfork, timeGuide, cycleGeometry, segmentDistance } from './drawingGeometry.ts'
import { drawNames, timeDrawing, type Drawing } from './settings.ts'
import { drawingPaths, pathDistance, preparePath } from './drawingPaths.ts'
import { isProjection } from './drawingOptions.ts'

export type Crossing = Direction | 'either'
export type Target = { label: string; price: number }
export interface DrawingHit {
  index: number
  line: number
  connector?: true
  revision: string
  paper?: () => void
}
export type OpenDrawing = (hit: DrawingHit) => boolean
export type DrawingPlan = {
  signature: string
  start: number
  end: number
  rayStarts?: number[]
  at: (bar: number) => Target[]
}

// Chart x coordinates advance by one slot per *loaded* candle. Trading halts,
// weekends and missing sessions must not add distance to the line.
export function drawingPlan(drawing: Drawing, bars: Bar[]): DrawingPlan | null {
  if (drawing.hidden || !bars.length || timeDrawing(drawing.type) || isProjection(drawing.type))
    return null
  const label = drawNames[drawing.type]
  if (drawing.type === 'price')
    return {
      signature: 'level|' + drawing.price,
      start: 0,
      end: Infinity,
      at: () => [{ label, price: drawing.price }],
    }
  const { from, to, third, type, extend, mode, factor } = drawing
  const i = bars.findIndex((b) => b.time === from.time)
  const j = bars.findIndex((b) => b.time === to.time)
  const k = third ? bars.findIndex((b) => b.time === third.time) : 0
  if (i < 0 || j < 0 || k < 0) return null
  const start = Math.max(i, j, k)
  const signature = JSON.stringify([
    type,
    from,
    to,
    third,
    extend,
    j - i,
    third ? k - i : null,
    mode,
    factor,
  ])
  const fixed = (targets: Target[]): DrawingPlan => ({
    signature,
    start,
    end: Infinity,
    at: () => targets,
  })
  if (type === 'horizontal') return fixed([{ label, price: from.price }])
  if (i === j) return null
  if (type === 'pitchfork' && third) {
    const fork = pitchfork({ x: i, y: from.price }, { x: j, y: to.price }, { x: k, y: third.price })
    if (!fork) return null
    const names = ['Median', 'Second pivot', 'Third pivot']
    return {
      signature,
      start,
      end: Infinity,
      rayStarts: [i, j, k],
      at: (bar) =>
        fork.rays.map((ray, n) => ({
          label: label + ' · ' + names[n],
          price: fork.at(bar, ray),
        })),
    }
  }
  if (type === 'fib' || type === 'extension')
    return fixed(
      fibLevels(from.price, to.price, type === 'extension').map(({ price, level }) => ({
        label: label + ' · ' + Math.round(level * 1000) / 10 + '%',
        price,
      })),
    )
  if (type === 'ray' && j < i) return null
  const end = extend || type === 'ray' ? Infinity : Math.max(i, j)
  if (type === 'regression') {
    const fit = regressionBand(bars, from.time, to.time, mode, factor)
    if (!fit) return null
    return {
      signature: signature + JSON.stringify(fit),
      start,
      end,
      at(bar) {
        const price = fit.initial + (bar - Math.min(i, j)) * fit.slope
        return [
          { label: label + ' · Fit', price },
          { label: label + ' · Upper', price: price + fit.distance },
          { label: label + ' · Lower', price: price - fit.distance },
        ]
      },
    }
  }
  const value = (bar: number) => from.price + ((bar - i) * (to.price - from.price)) / (j - i)
  if (type === 'channel' && third) {
    const offset = third.price - value(k)
    return {
      signature,
      start,
      end,
      at(bar) {
        const price = value(bar)
        return [
          { label: label + ' · Base', price },
          { label: label + ' · Middle', price: price + offset / 2 },
          { label: label + ' · Parallel', price: price + offset },
        ]
      },
    }
  }
  if (type === 'trend' || type === 'ray')
    return { signature, start, end, at: (bar) => [{ label, price: value(bar) }] }
  return null
}

// Hit-test against the same linear series and logical candle coordinates as
// the renderer. The most recently drawn shape wins an exact overlap.
export function closestDrawing(
  drawings: Drawing[],
  bars: Bar[],
  bar: number,
  spacing: number,
  y: number,
  coordinate: (p: number) => number | null,
  paneHeight?: number,
  viewport?: { origin: number; width: number; height: number; editOnly: boolean },
) {
  if (!Number.isFinite(bar) || !Number.isFinite(spacing) || spacing <= 0) return
  let hit: Pick<DrawingHit, 'index' | 'line' | 'connector'> | undefined
  let distance = 5
  for (const [index, mark] of drawings.entries()) {
    if (mark.hidden) continue
    if (mark.type === 'vertical') {
      // The full-height marker refers to a time, never a crossing
      // price. Offer the editor only inside the price pane.
      const at = bars.findIndex((b) => b.time === mark.from.time)
      const delta = Math.abs(at - bar) * spacing
      if (at >= 0 && delta <= distance && y >= 0 && y < (viewport?.height ?? paneHeight ?? Infinity)) {
        hit = { index, line: 0, connector: true }
        distance = delta
      }
      continue
    }
    if (mark.type !== 'price' && isProjection(mark.type)) {
      const data = preparePath(mark, bars)
      if (!data) continue
      const origin = viewport?.origin ?? 0
      const x = origin + bar * spacing
      const width = viewport?.width ?? Math.max(x + 8, bars.length * spacing)
      const height = viewport?.height ?? paneHeight ?? Math.max(y + 8, 2048)
      if (x < 0 || x > width || y < 0 || y > height) continue
      const x1 = origin + bars.findIndex((b) => b.time === mark.from.time) * spacing
      const path = drawingPaths(mark, data, x1, x1 + data.bars * spacing, {
        width,
        height,
        y: coordinate,
      })
      const delta = pathDistance(path, { x, y })
      if (delta <= distance) {
        hit = { index, line: 0, connector: true }
        distance = delta
      }
      continue
    }
    if (viewport?.editOnly) continue
    // Construction segments can be edited, but have no crossing target.
    if (mark.type === 'pitchfork' || mark.type === 'timeRatios' || mark.type === 'timeExtension') {
      const anchors = [mark.from, mark.to, ...(mark.third ? [mark.third] : [])]
      const px = anchors.map((anchor) => {
        const at = bars.findIndex((b) => b.time === anchor.time),
          py = coordinate(anchor.price)
        return at < 0 || py === null ? null : { x: at * spacing, y: py }
      })
      if (px.some((p) => !p)) continue
      for (let n = mark.type === 'pitchfork' ? 2 : 1; n < px.length; n++) {
        const delta = segmentDistance({ x: bar * spacing, y }, px[n - 1]!, px[n]!)
        if (delta <= distance) {
          hit = { index, line: 0, connector: true }
          distance = delta
        }
      }
    }
    if (timeDrawing(mark.type)) {
      const guide = timeGuide(mark, bars)
      if (!guide) continue
      const delta =
        mark.type === 'cycles'
          ? cycleGeometry(guide, spacing, paneHeight ?? 0, !!mark.cycleLines)?.distance(
              (bar - guide.first) * spacing,
              y,
            )
          : Math.min(...guide.levels.map((level) => Math.abs(bar - level.bar) * spacing))
      if (delta !== undefined && delta <= distance) {
        hit = { index, line: 0 }
        distance = delta
      }
      continue
    }
    const plan = drawingPlan(mark, bars)
    if (!plan || bar > plan.end) continue
    if (mark.type !== 'price') {
      const start = bars.findIndex((b) => b.time === Math.min(mark.from.time, mark.to.time))
      if (bar < start) continue
    }
    const targets = plan.at(bar),
      next = plan.at(bar + 1)
    targets.forEach(({ price }, line) => {
      if (plan.rayStarts && bar < plan.rayStarts[line]) return
      const at = coordinate(price),
        after = coordinate(next[line].price)
      if (at === null || after === null) return
      const delta = Math.abs(y - at) / Math.hypot(1, (after - at) / spacing)
      if (delta <= distance) {
        hit = { index, line }
        distance = delta
      }
    })
  }
  return hit
}

export interface TradeSample {
  last: number
  time: number
  bar: number
  barTime: number
  expires: number
}
export interface ChartSample {
  bars: Bar[]
  barsAsOf?: number
  quote: Quote | null
  symbol: string
  session: Session
  clock: BarClock
  now: number
}
export const freshSeconds = 15

// A current quote must belong to the last plotted bar. Wait for a new candle
// at a bucket boundary instead of inventing a slot or using a prior close.
export function chartTrade({
  bars,
  barsAsOf,
  quote,
  symbol,
  session,
  clock,
  now,
}: ChartSample): TradeSample | null {
  const tick = checkQuote(quote, symbol, now)
  const bar = bars.at(-1)
  const intraday = typeof clock === 'number'
  if (
    !tick ||
    now - tick.time > freshSeconds ||
    !bar ||
    !barsAsOf ||
    !Number.isFinite(barsAsOf) ||
    barsAsOf > now ||
    now - barsAsOf > (intraday ? 30 : 120)
  )
    return null
  const day = tradingDay(tick.time)
  if (day < '2021-01-01' || day > '2028-12-31') return null
  const segment = sessionSegments(tick.time, session).find((s) => tick.time >= s.start && now < s.end)
  if (!segment) return null
  if (intraday) {
    if (tick.time < bar.time || tick.time >= bar.time + clock * 60) return null
  } else {
    const stamp = Date.parse(day + 'T00:00:00Z') / 1000
    const monday = stamp - ((new Date(stamp * 1000).getUTCDay() + 6) % 7) * 86400
    if (Math.floor(bar.time / 86400) * 86400 !== (clock === 'day' ? stamp : monday)) return null
  }
  return { ...tick, bar: bars.length - 1, barTime: bar.time, expires: segment.end }
}

export function crossing(previous: number, current: number, direction: Crossing): Direction | null {
  if (direction !== 'below' && previous < 0 && current >= 0) return 'above'
  if (direction !== 'above' && previous > 0 && current <= 0) return 'below'
  return null
}

export function priorCrossings(plan: DrawingPlan, bars: Bar[], line: number, direction: Crossing) {
  let count = 0
  let latest: { time: number; price: number; level: number; direction: Direction } | undefined
  let previous: number | undefined
  let observations = 0
  // Exclude the last, potentially unfinished bar. Do not back-project any
  // drawing before its anchors were available.
  for (let i = plan.start; i < bars.length - 1 && i <= plan.end; i++) {
    const level = plan.at(i)[line]?.price
    if (!validThreshold(level) || !validThreshold(bars[i].close)) {
      previous = undefined
      continue
    }
    const relative = bars[i].close - level
    if (previous !== undefined) {
      observations++
      const hit = crossing(previous, relative, direction)
      if (hit) {
        count++
        latest = { time: bars[i].time, price: bars[i].close, level, direction: hit }
      }
    }
    previous = relative
  }
  return { count, latest, observations }
}

type Observation = { time: number; price: number; barTime: number; level: number; signature: string }
export interface Watch {
  id: string
  drawingId: string
  scope: string
  symbol: string
  target: string
  line: number
  direction: Crossing
  note: string
  sound: boolean
  expires: number
  last?: Observation
  through?: number
}
type Result = { watch?: Watch; event?: JournalEntry; reason?: string }

// Discard any sample that could have been delivered during a blind interval.
export function pauseWatch(rule: Watch, now: number): Watch {
  const through = Math.max(rule.through ?? 0, now)
  return !rule.last && through === rule.through ? rule : { ...rule, last: undefined, through }
}

export function sampleLine(
  rule: Watch,
  plan: DrawingPlan | null,
  tick: TradeSample | null,
  now: number,
): Result {
  if (now >= rule.expires) return { reason: 'Expired' }
  if (!plan) return { reason: 'Drawing unavailable' }
  if (plan.end !== Infinity) return { reason: 'Line no longer extends right' }
  if (!tick) return { watch: pauseWatch(rule, now) }
  if (rule.through !== undefined && tick.time <= rule.through) {
    if (!rule.last) return { watch: rule }
    if (
      tick.time < rule.through ||
      tick.last !== rule.last.price ||
      plan.signature !== rule.last.signature ||
      tick.barTime !== rule.last.barTime
    )
      return { watch: { ...rule, last: undefined } }
    return { watch: rule }
  }
  const item = plan.at(tick.bar)[rule.line]
  if (
    !item ||
    item.label !== rule.target ||
    tick.bar < plan.start ||
    tick.bar > plan.end ||
    !validThreshold(item.price)
  )
    return { reason: 'Line out of range' }
  const last: Observation = {
    time: tick.time,
    price: tick.last,
    barTime: tick.barTime,
    level: item.price,
    signature: plan.signature,
  }
  const previous = rule.last
  if (
    !previous ||
    previous.signature !== plan.signature ||
    tick.time - previous.time > freshSeconds ||
    tick.time < previous.time ||
    tick.barTime < previous.barTime ||
    (tick.barTime === previous.barTime && item.price !== previous.level)
  ) {
    return { watch: { ...rule, last, through: tick.time } }
  }
  const direction = crossing(previous.price - previous.level, tick.last - item.price, rule.direction)
  if (!direction) return { watch: { ...rule, last, through: tick.time } }
  return {
    event: {
      id: rule.id + '.cross',
      alertId: rule.id,
      symbol: rule.symbol,
      drawing: item.label,
      ...(rule.note ? { drawingNote: rule.note } : {}),
      direction,
      threshold: item.price,
      price: tick.last,
      at: now,
      quoteTime: tick.time,
      read: false,
    },
  }
}
