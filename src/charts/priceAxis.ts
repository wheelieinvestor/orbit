import type {
  AutoscaleInfo,
  IChartApi,
  IPanePrimitive,
  IPrimitivePaneRenderer,
  PriceRange,
  Time,
  UTCTimestamp,
} from 'lightweight-charts'
import type { Bar } from '../../shared/model.ts'
import type { Appearance } from './appearance.ts'
import { relativeLabel, type PriceBounds } from './chartModes.ts'
import type { ChartColors } from './palette.ts'

interface Edge {
  time: number
  price: number
}
export interface Extrema {
  high: Edge
  low: Edge
}

// Always read the displayed series. Line/area have a close only, and the HA
// renderer supplies its own bars. First occurrence wins a tie deterministically.
export function extremes(
  bars: readonly Bar[],
  closes: boolean,
  first = 0,
  last = bars.length - 1,
): Extrema | null {
  let high: Edge | undefined, low: Edge | undefined
  const end = Math.min(bars.length - 1, Math.floor(last))
  for (let i = Math.max(0, Math.ceil(first)); i <= end; i++) {
    const bar = bars[i]
    const hi = closes ? bar.close : bar.high
    const lo = closes ? bar.close : bar.low
    if (!Number.isFinite(hi) || !Number.isFinite(lo) || hi < lo) continue
    if (!high || hi > high.price) high = { time: bar.time, price: hi }
    if (!low || lo < low.price) low = { time: bar.time, price: lo }
  }
  return high && low ? { high, low } : null
}

export function fitRange(
  loaded: Extrema | null,
  levels: readonly { price: number }[],
): PriceRange | null {
  let minValue = loaded?.low.price ?? Infinity
  let maxValue = loaded?.high.price ?? -Infinity
  for (const { price } of levels) {
    if (!Number.isFinite(price) || price <= 0) continue
    minValue = Math.min(minValue, price)
    maxValue = Math.max(maxValue, price)
  }
  return minValue <= maxValue ? { minValue, maxValue } : null
}

// Preserve the renderer's own margins, including any attached series markers.
export function includeRange(info: AutoscaleInfo | null, fit: PriceRange | null): AutoscaleInfo | null {
  if (!fit || !info?.priceRange) return info
  return {
    ...info,
    priceRange: {
      minValue: Math.min(info.priceRange.minValue, fit.minValue),
      maxValue: Math.max(info.priceRange.maxValue, fit.maxValue),
    },
  }
}

interface BubbleSource {
  bars: Bar[]
  closes: boolean
  loaded: Extrema | null
  display: Appearance
  precision: number
  zero: number | null
  bounds: PriceBounds | null
  colors: ChartColors
}

// Pane primitives participate in chart pictures and follow every native pan,
// zoom and resize. Never pin an offscreen extremum to a different time.
export function priceBubbles(
  chart: IChartApi,
  y: (value: number) => number | null,
  priceHeight: (height: number) => number,
) {
  const pane = chart.panes()[0]
  const time = chart.timeScale()
  let source: BubbleSource | null = null
  let repaint: (() => void) | undefined
  let cached: { first: number; last: number; points: Extrema | null } | undefined
  const renderer: IPrimitivePaneRenderer = {
    draw(target) {
      if (!source) return
      const { display, bars, closes, loaded, precision, zero, bounds, colors } = source
      let points = loaded
      if (display.bubbles === 'visible') {
        const range = time.getVisibleLogicalRange()
        if (!range) return
        const first = Math.ceil(range.from),
          last = Math.floor(range.to)
        if (!cached || first !== cached.first || last !== cached.last)
          cached = { first, last, points: extremes(bars, closes, first, last) }
        points = cached.points
      }
      if (!points) return
      const { high, low } = points
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
        const area = priceHeight(height)
        if (width < 64 || area < 42) return
        ctx.save()
        ctx.font = '11px "IBM Plex Mono",monospace'
        ctx.textBaseline = 'middle'
        ctx.lineWidth = 1
        ctx.setLineDash([])
        const top = area >= 84 && display.legend ? 23 : 2
        const bottom = area - 18
        const tags = []
        for (const edge of high.price === low.price ? [high] : [high, low]) {
          if (bounds && (edge.price < bounds.from || edge.price > bounds.to)) continue
          const px = time.timeToCoordinate(edge.time as UTCTimestamp)
          const py = y(edge.price)
          if (px === null || py === null || px < 0 || py < 0 || px > width || py > height) continue
          const label =
            (high.price === low.price ? 'H/L ' : edge === high ? 'Hi ' : 'Lo ') +
            (display.percentBubbles && zero !== null
              ? relativeLabel(edge.price, zero)
              : edge.price.toFixed(precision))
          const size = Math.min(width - 4, Math.ceil(ctx.measureText(label).width) + 10)
          const left = Math.max(
            2,
            Math.min(width - size - 2, px + size + 12 <= width ? px + 8 : px - size - 8),
          )
          const above = (edge === high) !== display.inverted
          const row = Math.min(bottom, Math.max(top, py + (above ? -21 : 5)))
          tags.push({ px, py, label, size, left, row })
        }
        // Separate stacked labels on a shallow pane or nearly flat series.
        if (tags.length === 2) {
          const [a, b] = display.inverted ? [tags[1], tags[0]] : tags
          if (b.row - a.row < 18 && a.left < b.left + b.size + 2 && b.left < a.left + a.size + 2) {
            a.row = Math.max(top, Math.min(bottom - 18, a.row))
            b.row = a.row + 18
          }
        }
        for (const { px, py, label, size, left, row } of tags) {
          ctx.strokeStyle = colors.axis
          ctx.beginPath()
          ctx.moveTo(px, py)
          ctx.lineTo(left > px ? left : left + size, row + 8)
          ctx.stroke()
          ctx.fillStyle = colors.background
          ctx.fillRect(left, row, size, 16)
          ctx.strokeStyle = colors.cursor
          ctx.strokeRect(Math.round(left) + 0.5, Math.round(row) + 0.5, size - 1, 15)
          ctx.fillStyle = colors.axis
          ctx.fillText(label, left + 5, row + 8, size - 10)
        }
        ctx.restore()
      })
    },
  }
  const views = [{ renderer: () => renderer, zOrder: () => 'top' as const }]
  const primitive: IPanePrimitive<Time> = {
    attached: (e) => {
      repaint = e.requestUpdate
    },
    paneViews: () => views,
  }
  pane.attachPrimitive(primitive)
  return {
    set(next: BubbleSource | null) {
      if (!next && !source) return
      source = next
      cached = undefined
      repaint?.()
    },
    dispose() {
      pane.detachPrimitive(primitive)
    },
  }
}
