import type { Bar } from '../../shared/model.ts'
import { timeGuides, paintTimeGuides, type DateGuides } from './timeGuides.ts'
import type {
  IChartApi,
  IPanePrimitive,
  IPrimitivePaneRenderer,
  Logical,
  Time,
  UTCTimestamp,
} from 'lightweight-charts'
import type { IndicatorData } from './indicators.ts'
import type { ChartColors } from './palette.ts'
import { priceDigits } from './studies.ts'

// Allocate each bar's volume uniformly across its high-low span, weighting
// partially overlapped rows. This estimates a profile without trade prints.
export function volumeProfile(bars: readonly Bar[], count: number) {
  if (!bars.length || !Number.isInteger(count) || count < 1 || count > 100) return null
  let low = Infinity,
    high = -Infinity,
    total = 0
  for (const bar of bars) {
    if (bar.volume === null || !Number.isFinite(bar.volume) || bar.volume < 0) return null
    low = Math.min(low, bar.low)
    high = Math.max(high, bar.high)
    total += bar.volume
  }
  if (!total) return null
  const rows = high === low ? 1 : count,
    step = (high - low) / rows
  const bins = Array<number>(rows).fill(0)
  const bin = (value: number) =>
    step ? Math.max(0, Math.min(rows - 1, Math.floor((value - low) / step))) : 0
  for (const bar of bars) {
    const from = bin(bar.low),
      to = bin(bar.high)
    if (from === to) bins[from] += bar.volume!
    else
      for (let i = from; i <= to; i++) {
        const overlap = Math.min(bar.high, low + (i + 1) * step) - Math.max(bar.low, low + i * step)
        bins[i] += (bar.volume! * Math.max(0, overlap)) / (bar.high - bar.low)
      }
  }
  const poc = bins.indexOf(Math.max(...bins))
  let left = poc,
    right = poc,
    sum = bins[poc]
  while (sum < 0.7 * total && (left > 0 || right < rows - 1)) {
    if ((bins[left - 1] ?? -1) >= (bins[right + 1] ?? -1)) sum += bins[--left]
    else sum += bins[++right]
  }
  return { low, step, bins, total, poc, left, right }
}

export function studyBackdrop(
  chart: IChartApi,
  y: (value: number) => number | null,
  cloudY: (value: number) => number | null = y,
) {
  const pane = chart.panes()[0],
    time = chart.timeScale()
  let bars: Bar[] = [],
    rows = 0,
    cloud: IndicatorData | undefined,
    colors: ChartColors
  let cache: ReturnType<typeof volumeProfile> = null,
    key = ''
  let guides: ReturnType<typeof timeGuides> = null
  let previous: DateGuides | undefined
  let frequency: Parameters<typeof timeGuides>[1] | undefined
  let repaint: (() => void) | undefined
  const renderer: IPrimitivePaneRenderer = {
    draw(target) {
      if (!bars.length || (!rows && !cloud && !guides)) return
      const range = time.getVisibleLogicalRange()
      if (!range) return
      const first = Math.max(0, Math.ceil(range.from)),
        last = Math.min(bars.length - 1, Math.floor(range.to))
      if (last < first) return
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
        ctx.save()
        if (guides) {
          // Lightweight Charts accepts only whole logical indices. Interpolate
          // session boundaries halfway between adjacent candle centers.
          const x0 = time.logicalToCoordinate(0 as Logical)
          const x1 = time.logicalToCoordinate(1 as Logical)
          if (x0 !== null && x1 !== null)
            paintTimeGuides(
              ctx,
              guides,
              colors,
              (i) => x0 + i * (x1 - x0),
              width,
              height,
              range.from,
              range.to,
            )
        }
        if (cloud) {
          const a = cloud.lines[2].values,
            b = cloud.lines[3].values
          let prior: { x: number; a: number; b: number } | undefined
          for (let i = Math.max(0, first - 1); i <= Math.min(bars.length - 1, last + 1); i++) {
            if (!Number.isFinite(a[i]) || !Number.isFinite(b[i])) {
              prior = undefined
              continue
            }
            const x = time.timeToCoordinate(bars[i].time as UTCTimestamp),
              top = cloudY(a[i]),
              bottom = cloudY(b[i])
            if (x === null || top === null || bottom === null) continue
            if (prior) {
              ctx.fillStyle = (a[i] >= b[i] ? colors.up : colors.down) + '29'
              ctx.beginPath()
              ctx.moveTo(prior.x, prior.a)
              ctx.lineTo(x, top)
              ctx.lineTo(x, bottom)
              ctx.lineTo(prior.x, prior.b)
              ctx.closePath()
              ctx.fill()
            }
            prior = { x, a: top, b: bottom }
          }
        }
        if (rows) {
          const next = first + '-' + last
          if (key !== next) {
            cache = volumeProfile(bars.slice(first, last + 1), rows)
            key = next
          }
          ctx.font = '10px "IBM Plex Mono", monospace'
          if (cache) {
            const { low, step, bins, poc, left, right } = cache
            const span = Math.min(152, width * 0.23)
            for (let i = 0; i < bins.length; i++) {
              const a = y(low + step * i),
                b = y(low + step * (i + 1))
              if (!bins[i] || a === null || b === null) continue
              ctx.fillStyle =
                i === poc
                  ? colors.ema + 'b0'
                  : i >= left && i <= right
                    ? colors.blue + '73'
                    : colors.axis + '40'
              ctx.fillRect(
                0,
                Math.min(a, b),
                (span * bins[i]) / bins[poc],
                Math.max(1, Math.abs(a - b) - 0.65),
              )
            }
            const point = low + (poc + 0.5) * step,
              level = y(point)
            if (level !== null && level >= 0 && level <= height) {
              ctx.strokeStyle = colors.ema + 'ab'
              ctx.setLineDash([2, 4])
              ctx.beginPath()
              ctx.moveTo(span, level)
              ctx.lineTo(width, level)
              ctx.stroke()
              const label = 'POC ≈ ' + point.toFixed(priceDigits(point))
              const tx = 4,
                ty = level > 21 ? level - 5 : level + 12
              ctx.fillStyle = colors.background + 'dd'
              ctx.fillRect(tx - 1, ty - 10, ctx.measureText(label).width + 4, 13)
              ctx.fillStyle = colors.ema
              ctx.fillText(label, tx, ty)
            }
          } else {
            ctx.fillStyle = colors.axis
            ctx.fillText('Profile · volume unavailable', 6, height - 7)
          }
        }
        ctx.restore()
      })
    },
  }
  const views = [{ renderer: () => renderer, zOrder: () => 'bottom' as const }]
  const primitive: IPanePrimitive<Time> = {
    attached: (e) => {
      repaint = e.requestUpdate
    },
    paneViews: () => views,
  }
  pane.attachPrimitive(primitive)
  return {
    set(
      next: Bar[],
      count: number,
      ichimoku: IndicatorData | undefined,
      palette: ChartColors,
      dates: DateGuides,
      mode: Parameters<typeof timeGuides>[1],
    ) {
      if (next !== bars || previous !== dates || mode !== frequency) {
        guides = timeGuides(next, mode, dates)
        previous = dates
        frequency = mode
      }
      if (next !== bars || count !== rows) key = ''
      bars = next
      rows = count
      cloud = ichimoku
      colors = palette
      repaint?.()
    },
    dispose() {
      pane.detachPrimitive(primitive)
    },
  }
}
