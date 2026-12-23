import type {
  IChartApi,
  IPanePrimitive,
  IPrimitivePaneRenderer,
  Time,
  UTCTimestamp,
} from 'lightweight-charts'
import type { Bar } from '../../shared/model.ts'
import type { Drawing } from './settings.ts'
import { drawingPaths, preparePath, type PathData } from './drawingPaths.ts'
import { isProjection } from './drawingOptions.ts'
import { anchoredAverage, regressionBand } from './drawingMath.ts'
import { pitchfork, timeGuide, cycleGeometry, type TimeGuide } from './drawingGeometry.ts'
import type { ChartColors } from './palette.ts'
import { priceDigits } from './studies.ts'

export function fibLevels(from: number, to: number, extension: boolean) {
  const levels = extension ? [0, 1, 1.272, 1.618, 2, 2.618] : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
  return levels.map((level) => ({
    level,
    price: extension ? from + (to - from) * level : to + (from - to) * level,
  }))
}

// Canvas coordinates follow the existing time scale. An extension or a ray
// never inserts a synthetic time point or changes the instrument's price range.
export function annotationLayer(
  chart: IChartApi,
  y: (price: number) => number | null,
  cycleHeight: (height: number) => number,
) {
  const pane = chart.panes()[0],
    time = chart.timeScale()
  let repaint: (() => void) | undefined
  let shapes: Drawing[] = []
  const regressions = new Map<Drawing, ReturnType<typeof regressionBand>>()
  const averages = new Map<Drawing, ReturnType<typeof anchoredAverage>>()
  const guides = new Map<Drawing, TimeGuide>()
  const data = new Map<Drawing, PathData>()
  let colors: ChartColors
  const renderer: IPrimitivePaneRenderer = {
    draw(target) {
      if (!shapes.length) return
      target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
        ctx.save()
        ctx.font = '11px "IBM Plex Mono",monospace'
        ctx.lineJoin = 'round'
        let brush: Drawing['stroke']
        let ink = colors.drawing
        function pen(color: string, dashed = false) {
          const pattern = brush?.pattern ?? (dashed ? 'Dashed' : 'Solid')
          const size = brush?.width ?? (dashed ? 1 : 1.6)
          ctx.setLineDash(
            pattern === 'Dashed' ? [4 * size, 3 * size] : pattern === 'Dotted' ? [size, 2 * size] : [],
          )
          ctx.strokeStyle = color
          ctx.lineWidth = size
        }
        function line(x1: number, y1: number, x2: number, y2: number, color = ink, dashed = false) {
          pen(color, dashed)
          ctx.beginPath()
          ctx.moveTo(x1, y1)
          ctx.lineTo(x2, y2)
          ctx.stroke()
        }
        function tag(x: number, y: number, value: string, color: string) {
          if (y < 0 || y > height) return
          const len = ctx.measureText(value).width
          const left = Math.max(4, Math.min(width - len - 5, x)),
            top = Math.min(height - 5, Math.max(12, y + 4))
          ctx.fillStyle = colors.background + 'ec'
          ctx.fillRect(left - 3, top - 11, len + 6, 14)
          ctx.fillStyle = color
          ctx.fillText(value, left, top, width - 6)
        }
        function head(x: number, y: number, angle: number) {
          const size = 9 + (brush?.width ?? 1) * 1.7
          ctx.fillStyle = ink
          ctx.beginPath()
          ctx.moveTo(x, y)
          for (const offset of [-0.45, 0.45]) {
            ctx.lineTo(x - size * Math.cos(angle + offset), y - size * Math.sin(angle + offset))
          }
          ctx.closePath()
          ctx.fill()
        }
        function dot(x: number, cy: number) {
          ctx.fillStyle = ink
          ctx.beginPath()
          ctx.arc(x, cy, 2.6, 0, Math.PI * 2)
          ctx.fill()
        }
        function x(t: number) {
          return time.timeToCoordinate(t as UTCTimestamp)
        }
        function drawCycles(guide: TimeGuide, x1: number, x2: number, lines: boolean) {
          const cycle = cycleGeometry(guide, time.options().barSpacing, cycleHeight(height), lines)
          if (!cycle) return
          const { width: step, period, baseline, rise, dense } = cycle
          if (dense) {
            // Subpixel repetitions would obscure the candles. Retain the two
            // anchors and show the real period without inventing a wider one.
            line(x1, 0, x1, height)
            line(x2, 0, x2, height)
          } else {
            const left = x1 + Math.floor(-x1 / step) * step
            pen(ink, lines)
            ctx.beginPath()
            for (let i = 0; i <= Math.ceil(width / step) + 1; i++) {
              const start = left + i * step
              if (start > width) break
              if (lines) {
                ctx.moveTo(start, 0)
                ctx.lineTo(start, height)
              } else {
                ctx.moveTo(start, baseline)
                ctx.quadraticCurveTo(start + step / 2, baseline - 2 * rise, start + step, baseline)
              }
            }
            ctx.stroke()
          }
          const label = period + (period === 1 ? ' bar' : ' bars') + (dense ? ' · zoom in' : '')
          tag(x1 + 5, lines || dense ? 12 : baseline - rise - 10, label, ink)
          dot(x1, baseline)
          dot(x2, baseline)
        }
        for (const shape of shapes) {
          if (shape.type === 'price') continue
          const { from, to, type } = shape
          brush = shape.stroke
          ink =
            brush?.color ?? (type === 'up' ? colors.up : type === 'down' ? colors.down : colors.drawing)
          const x1 = time.timeToCoordinate(from.time as UTCTimestamp),
            x2 = time.timeToCoordinate(to.time as UTCTimestamp)
          if (isProjection(type)) {
            const prepared = data.get(shape)
            if (!prepared || x1 === null || x2 === null) continue
            const geometry = drawingPaths(shape, prepared, x1, x2, { width, height, y })
            ctx.save()
            ctx.beginPath()
            ctx.rect(0, 0, width, height)
            ctx.clip()
            for (const { points, curve, guide, dashed } of geometry.paths) {
              brush = curve?.stroke ?? shape.stroke
              const color = brush?.color ?? (guide ? colors.axis : ink)
              pen(color, dashed)
              if (guide) ctx.setLineDash([4, 3])
              ctx.beginPath()
              ctx.moveTo(points[0].x, points[0].y)
              for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y)
              ctx.stroke()
            }
            for (const p of geometry.handles) dot(p.x, p.y)
            const occupied: { left: number; right: number; top: number }[] = []
            for (const label of geometry.labels) {
              const len = Math.min(width - 10, ctx.measureText(label.text).width)
              if (width < 36 || height < 20) break
              const left = Math.max(5, Math.min(width - len - 5, label.x + (label.right ? -len - 5 : 5)))
              const top = Math.max(8, Math.min(height - 9, label.y))
              if (
                occupied.some(
                  (box) =>
                    Math.abs(box.top - top) < 16 && box.right + 8 > left && box.left - 8 < left + len,
                )
              )
                continue
              occupied.push({ left, right: left + len, top })
              tag(left, top, label.text, label.curve?.stroke?.color ?? ink)
            }
            ctx.restore()
            continue
          }
          const y1 = y(from.price),
            y2 = y(to.price)
          if (x1 === null || x2 === null || y1 === null || y2 === null) continue
          if (type === 'avwap') {
            let last = false,
              labelled = false
            pen(ink)
            ctx.beginPath()
            const points = averages.get(shape) ?? []
            for (const point of points) {
              if (!point) {
                last = false
                continue
              }
              const px = x(point.time),
                py = y(point.price)
              if (px === null || py === null) {
                last = false
                continue
              }
              if (!labelled) {
                tag(px + 7, py - 12, shape.label ?? 'AVWAP', ink)
                labelled = true
              }
              if (last) ctx.lineTo(px, py)
              else {
                ctx.moveTo(px, py)
                ctx.lineTo(px + 1, py)
              }
              last = true
            }
            ctx.stroke()
            continue
          }
          if (type === 'regression') {
            const fit = regressions.get(shape)
            if (!fit) continue
            const a = x(fit.first),
              b = x(fit.last)
            if (a === null || b === null) continue
            for (const delta of [-fit.distance, fit.distance, 0]) {
              const first = y(fit.initial + delta),
                last = y(fit.final + delta)
              if (first === null || last === null) continue
              const end = shape.extend && b > a ? Math.max(width, b) : b
              const projected = end === b ? last : first + ((last - first) * (end - a)) / (b - a)
              line(a, first, end, projected, ink, delta !== 0)
              if (delta === 0) {
                dot(a, first)
                dot(b, last)
                tag(
                  a + 6,
                  first - 12,
                  shape.label ??
                    fit.count +
                      ' bars · ' +
                      fit.slope.toFixed(3) +
                      '/bar · ±' +
                      fit.distance.toFixed(priceDigits(fit.initial)),
                  ink,
                )
              }
            }
            continue
          }
          if (type === 'note') {
            dot(x1, y1)
            if (x1 >= 0 && x1 <= width) tag(x1 + 6, y1, shape.label ?? '', ink)
            continue
          }
          if (type === 'up' || type === 'down') {
            const direction = type === 'up' ? 1 : -1
            line(x1, y1 + direction * 20, x1, y1 + direction * 7)
            head(x1, y1, (-direction * Math.PI) / 2)
            if (shape.label && x1 >= 0 && x1 <= width) tag(x1 + 6, y1 + direction * 13, shape.label, ink)
            continue
          }
          if (type === 'pitchfork' && shape.third) {
            const tx = x(shape.third.time),
              ty = y(shape.third.price)
            if (tx === null || ty === null) continue
            const fork = pitchfork({ x: x1, y: y1 }, { x: x2, y: y2 }, { x: tx, y: ty })
            if (!fork) continue
            line(x2, y2, tx, ty, colors.axis, true)
            for (const [index, start] of fork.rays.entries()) {
              if (start.x > width) continue
              line(start.x, start.y, width, fork.at(width, start), ink, index !== 0)
            }
            dot(tx, ty)
          } else if (type === 'cycles') {
            const guide = guides.get(shape)
            if (guide) drawCycles(guide, x1, x2, !!shape.cycleLines)
            if (shape.label && x1 >= 0 && x1 <= width) tag(x1 + 5, 30, shape.label, ink)
            continue
          } else if (type === 'timeRatios' || type === 'timeExtension') {
            const guide = guides.get(shape)
            if (!guide) continue
            line(x1, y1, x2, y2, colors.axis, true)
            if (shape.third) {
              const tx = x(shape.third.time),
                ty = y(shape.third.price)
              if (tx === null || ty === null) continue
              line(x2, y2, tx, ty, colors.axis, true)
              dot(tx, ty)
            }
            const spacing = time.options().barSpacing
            let right = -Infinity
            const ordered = guide.first < guide.second ? guide.levels : [...guide.levels].reverse()
            for (const { bar, ratio } of ordered) {
              const coord = x1 + (bar - guide.first) * spacing
              if (coord < 0 || coord > width) continue
              const color =
                brush?.color ??
                (ratio === 1 || ratio === 0
                  ? colors.axis
                  : ratio === 0.618 || ratio === 1.618
                    ? colors.ema
                    : colors.blue)
              line(coord, 0, coord, height, color, true)
              const label = Math.round(ratio * 1000) / 10 + '%'
              const length = ctx.measureText(label).width
              const left = Math.min(width - length - 5, coord + 4)
              if (left >= 4 && left >= right + 7) {
                tag(left, 12, label, color)
                right = left + length
              }
            }
          } else if (type === 'vertical') line(x1, 0, x1, height, ink, true)
          else if (type === 'ellipse') {
            pen(ink)
            ctx.beginPath()
            ctx.ellipse(
              (x1 + x2) / 2,
              (y1 + y2) / 2,
              Math.abs(x1 - x2) / 2,
              Math.abs(y1 - y2) / 2,
              0,
              0,
              2 * Math.PI,
            )
            ctx.fillStyle = ink + '20'
            ctx.fill()
            ctx.stroke()
          } else if (type === 'arrow') {
            line(x1, y1, x2, y2)
            head(x2, y2, Math.atan2(y2 - y1, x2 - x1))
          } else if (type === 'channel' && shape.third && x1 !== x2) {
            const tx = x(shape.third.time),
              ty = y(shape.third.price)
            if (tx === null || ty === null) continue
            const offset = ty - y1 - ((y2 - y1) * (tx - x1)) / (x2 - x1)
            const a = Math.min(x1, x2)
            const b = Math.max(x1, x2, shape.extend ? width : -Infinity)
            const start = x1 < x2 ? y1 : y2
            const end = start + ((y2 - y1) * (b - a)) / (x2 - x1)
            line(a, start, b, end)
            line(a, start + offset, b, end + offset)
            line(a, start + offset / 2, b, end + offset / 2, ink, true)
            ctx.fillStyle = ink + '14'
            ctx.beginPath()
            ctx.moveTo(a, start)
            ctx.lineTo(b, end)
            ctx.lineTo(b, end + offset)
            ctx.lineTo(a, start + offset)
            ctx.closePath()
            ctx.fill()
            dot(tx, ty)
          } else if (type === 'horizontal') {
            if (x1 > width) continue
            line(x1, y1, width, y1)
            tag(width, y1, from.price.toFixed(priceDigits(from.price)), ink)
          } else if (type === 'zone' || type === 'ruler') {
            const color =
              brush?.color ?? (type === 'zone' ? ink : to.price >= from.price ? colors.up : colors.down)
            ctx.fillStyle = color + '20'
            ctx.fillRect(x1, y1, x2 - x1, y2 - y1)
            pen(color)
            ctx.strokeRect(x1, y1, x2 - x1, y2 - y1)
            if (type === 'ruler') {
              line(x1, y1, x2, y2, color, true)
              const bars = Math.abs(
                Number(time.timeToIndex(to.time as UTCTimestamp)) -
                  Number(time.timeToIndex(from.time as UTCTimestamp)),
              )
              const label =
                (to.price - from.price).toFixed(priceDigits(from.price)) +
                ' · ' +
                ((to.price / from.price - 1) * 100).toFixed(2) +
                '% · ' +
                bars +
                ' bars'
              tag((x1 + x2 - ctx.measureText(label).width) / 2, (y1 + y2) / 2, label, color)
            }
          } else if (type === 'fib' || type === 'extension') {
            line(x1, y1, x2, y2, colors.axis, true)
            const left = Math.min(x1, x2)
            let prev = -Infinity
            for (const { price, level } of fibLevels(from.price, to.price, type === 'extension')) {
              const coord = y(price)
              if (coord === null || coord < 0 || coord > height || left > width) continue
              const color =
                brush?.color ??
                (level === 0 || level === 1
                  ? colors.axis
                  : level === 0.618 || level === 1.618
                    ? colors.ema
                    : colors.blue)
              line(left, coord, width, coord, color, true)
              if (Math.abs(coord - prev) >= 14) {
                tag(
                  Math.max(5, left + 5),
                  coord,
                  Math.round(level * 1000) / 10 + '% · ' + price.toFixed(priceDigits(price)),
                  color,
                )
                prev = coord
              }
            }
          } else if ((type === 'ray' || (type === 'trend' && shape.extend)) && x2 !== x1) {
            const end = x2 > x1 ? Math.max(width, x2) : Math.min(0, x2)
            line(x1, y1, end, y1 + ((y2 - y1) * (end - x1)) / (x2 - x1))
          } else line(x1, y1, x2, y2)
          if (shape.label && x1 >= 0 && x1 <= width) tag(x1 + 5, y1 - 14, shape.label, ink)
          dot(x1, y1)
          if (x2 !== x1 && type !== 'arrow') dot(x2, y2)
        }
        ctx.restore()
      })
    },
  }
  const views = [{ renderer: () => renderer }]
  const primitive: IPanePrimitive<Time> = {
    attached: ({ requestUpdate }) => {
      repaint = requestUpdate
    },
    paneViews: () => views,
  }
  pane.attachPrimitive(primitive)
  return {
    set(next: Drawing[], palette: ChartColors, bars: Bar[] = []) {
      regressions.clear()
      averages.clear()
      guides.clear()
      data.clear()
      for (const item of next) {
        if (isProjection(item.type)) {
          const prepared = preparePath(item, bars)
          if (prepared) data.set(item, prepared)
          continue
        }
        const guide = timeGuide(item, bars)
        if (guide) guides.set(item, guide)
        if (item.type === 'regression')
          regressions.set(
            item,
            regressionBand(bars, item.from.time, item.to.time, item.mode, item.factor),
          )
        if (item.type === 'avwap') averages.set(item, anchoredAverage(bars, item.from.time))
      }
      shapes = next
      colors = palette
      repaint?.()
    },
    dispose() {
      pane.detachPrimitive(primitive)
    },
  }
}
