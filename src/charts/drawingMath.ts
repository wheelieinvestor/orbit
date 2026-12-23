import type { Bar } from '../../shared/model.ts'
import {
  onePoint,
  threePoint,
  readDrawings,
  isPrice,
  type Anchor,
  type Drawing,
  type DrawingKind,
  type Deviation,
} from './settings.ts'

// Fit the actual closes in the selected bar interval. Pointer prices determine
// neither the fitted line nor the channel width. No projection past either end.
export function regressionBand(
  bars: Bar[],
  start: number,
  end: number,
  mode: Deviation = 'residual',
  factor = 1,
) {
  const left = bars.findIndex((b) => b.time === Math.min(start, end))
  const right = bars.findIndex((b) => b.time === Math.max(start, end))
  if (left < 0 || right <= left || !Number.isFinite(factor) || factor < 0.1 || factor > 10) return null
  const count = right - left + 1,
    center = (count - 1) / 2
  let sum = 0,
    covariance = 0
  for (let i = left; i <= right; i++) {
    sum += bars[i].close
    covariance += (i - left - center) * bars[i].close
  }
  const mean = sum / count,
    slope = covariance / ((count * (count * count - 1)) / 12)
  const initial = mean - center * slope
  let spread = 0
  for (let i = left; i <= right; i++) {
    const { close, high, low } = bars[i],
      fit = initial + (i - left) * slope,
      residual = Math.abs(close - fit)
    switch (mode) {
      case 'standard':
        spread += (close - mean) ** 2
        break
      case 'residual':
        spread += residual ** 2
        break
      case 'mean':
        spread += residual
        break
      case 'raff':
        spread = Math.max(spread, residual)
        break
      case 'extremes':
        spread = Math.max(spread, Math.abs(high - fit), Math.abs(low - fit))
        break
    }
  }
  if (mode === 'mean') spread /= count
  if (mode === 'standard' || mode === 'residual') spread = Math.sqrt(spread / count)
  if (!Number.isFinite(spread) || !Number.isFinite(slope)) return null
  return {
    first: bars[left].time,
    last: bars[right].time,
    initial,
    final: mean + center * slope,
    slope,
    count,
    distance: spread * factor,
  }
}

// Session changes do not reset a user anchor. A missing-volume bar never
// receives a made-up VWAP value. Unknown volume invalidates later totals.
export function anchoredAverage(bars: Bar[], start: number) {
  const at = bars.findIndex((b) => b.time === start)
  const points: Array<Anchor | null> = []
  if (at < 0) return points
  let amount = 0,
    volume = 0
  for (let i = at; i < bars.length; i++) {
    const bar = bars[i]
    if (bar.volume === null || bar.volume < 0 || !Number.isFinite(bar.volume)) break
    if (bar.volume === 0) {
      points.push(null)
      continue
    }
    amount += (bar.volume * (bar.high + bar.low + bar.close)) / 3
    volume += bar.volume
    const price = amount / volume
    points.push(isPrice(price) ? { time: bar.time, price } : null)
  }
  return points
}

export type Handle = 'from' | 'to' | 'third'
export type DrawingStart = {
  type: DrawingKind
  label?: string
  edit?: { index: number; handle: Handle }
}
export type Placement = DrawingStart & { start?: Anchor; second?: Anchor }

export function replaceHandle(current: Drawing, handle: Handle, point: Anchor) {
  if (current.locked || !isPrice(point.price)) return
  if (current.type === 'price') return { ...current, price: point.price }
  const updated = { ...current }
  if (onePoint(updated.type)) updated.from = updated.to = point
  else {
    if (handle === 'third' && !threePoint(updated.type)) return
    updated[handle] = point
    if (updated.type === 'trend' && updated.from.time > updated.to.time)
      [updated.from, updated.to] = [updated.to, updated.from]
  }
  return readDrawings([updated])[0]
}

export function placeDrawing(
  tool: Placement,
  point: Anchor,
  times: ReadonlyMap<number, unknown>,
): { mark: Drawing } | { next: Placement } {
  const { type, start, second, label } = tool
  if (!times.has(point.time) || !isPrice(point.price)) return { next: tool }
  if (type === 'price') return { mark: { type, price: point.price } }
  if (onePoint(type)) return { mark: { type, from: point, to: point, ...(label ? { label } : {}) } }
  if (!start || !times.has(start.time)) return { next: { type, start: point } }
  if (threePoint(type)) {
    if (second && times.has(second.time)) {
      if (type !== 'channel' && point.time <= second.time) return { next: tool }
      return { mark: { type, from: start, to: second, third: point } }
    }
    if (type !== 'channel' && point.time <= start.time) return { next: { type, start } }
    if (point.time !== start.time) return { next: { type, start, second: point } }
  }
  if (point.time === start.time) return { next: { type, start: point } }
  const [from, to] = type === 'trend' && point.time < start.time ? [point, start] : [start, point]
  return { mark: { type, from, to } }
}

export function placementHint(tool: Placement) {
  if (tool.edit && (tool.type === 'pitchfork' || tool.type === 'timeExtension'))
    return 'Move anchor · keep bars in order'
  if (tool.edit) return tool.type === 'price' ? 'Choose a new price' : 'Choose a new anchor'
  if (tool.type === 'price') return 'Choose a price level'
  if (onePoint(tool.type)) return 'Choose an anchor bar'
  if (tool.type === 'pitchfork')
    return tool.second
      ? 'Choose a later third pivot'
      : tool.start
        ? 'Choose a later second pivot'
        : 'Choose the first pivot'
  if (tool.type === 'timeExtension')
    return tool.second
      ? 'Choose a later projection start'
      : tool.start
        ? 'Choose a later interval end'
        : 'Choose an interval start'
  if (tool.type === 'cycles')
    return tool.start ? 'Choose the next cycle boundary' : 'Choose a cycle start'
  if (tool.type === 'fibArcs')
    return tool.start ? 'Choose the circle center on another bar' : 'Choose the radius start'
  if (tool.type === 'fibSpiral')
    return tool.start ? 'Choose the first radius on another bar' : 'Choose the first center'
  if (tool.type === 'quadrant')
    return tool.start ? 'Choose the 0% end on another bar' : 'Choose the 100% start'
  if (tool.type === 'fibFans' || tool.type === 'gannFans')
    return tool.start ? 'Choose the trend end on another bar' : 'Choose the fan origin'
  if (tool.type === 'regressionLine' || tool.type === 'timeSeries')
    return tool.start ? 'Choose a different ending bar' : 'Choose the starting bar'
  if (tool.second) return 'Choose the channel width'
  return tool.start ? 'Choose a second bar' : 'Choose the first point'
}
