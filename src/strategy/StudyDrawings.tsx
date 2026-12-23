import { ink } from './studyDisplay.ts'
import { useLayoutEffect, useState, type RefObject } from 'react'
import type { Bar } from '../../shared/model.ts'
import type { PlotStroke } from './script.ts'
import type { StudyLabel, StudyCloud, PlotDisplay } from './studyDisplay.ts'
import { captionLayout, cloudPaths, type Scale, type StudyEvent } from './displayGeometry.ts'
import './studyDrawings.css'

export const dash: Record<NonNullable<PlotStroke['pattern']>, string | undefined> = {
  Solid: undefined,
  Dotted: '1 3',
  Dashed: '4 3',
  SparseDotted: '7 4',
  LargeDashed: '12 6',
}
export type VisibleStudy = {
  name: string
  color: string
  values: Float64Array | number[]
} & PlotStroke &
  PlotDisplay
export function usePaneSize(canvas: RefObject<HTMLDivElement | null>) {
  const [size, set] = useState({ width: 500, height: 220 })
  useLayoutEffect(() => {
    const root = canvas.current
    if (!root) return
    const { ResizeObserver } = root.ownerDocument.defaultView ?? window
    const observer = new ResizeObserver(
      ([
        {
          contentRect: { width, height },
        },
      ]) => {
        if (width > 0 && height > 0) set({ width, height })
      },
    )
    observer.observe(root)
    return () => observer.disconnect()
  }, [canvas])
  return size
}
export function LabelRow({ labels, edge }: { labels: StudyLabel[]; edge: 'top' | 'bottom' }) {
  const items = labels.filter((l) => l.location.startsWith(edge))
  if (!items.length) return null
  const rows: StudyLabel[][] = []
  for (const item of items) {
    if (!rows.length || item.own || rows.at(-1)![0].own) rows.push([])
    rows.at(-1)!.push(item)
  }
  return (
    <div className={'sl-labels sl-labels-' + edge} role="group" aria-label={'Study labels at ' + edge}>
      {rows.map((row, j) => (
        <div key={j}>
          {['left', 'right'].map((side) => (
            <div key={side}>
              {row
                .filter((l) => l.location.endsWith(side))
                .map((label, k) => (
                  <span
                    key={k}
                    className="sl-label"
                    style={{
                      backgroundColor: label.color,
                      color: ink(label.color),
                      fontSize: label.size,
                    }}
                  >
                    {label.text}
                  </span>
                ))}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
export function Cloud({ cloud, start, scale }: { cloud: StudyCloud; start: number; scale: Scale }) {
  const paths = cloudPaths(cloud, start, scale)
  return (
    <g className="sl-cloud">
      {(['below', 'above'] as const).map((side) =>
        paths[side] ? (
          <path
            key={side}
            data-side={side}
            d={paths[side]}
            fill={cloud[side]}
            fillOpacity=".27"
            stroke={cloud.border ? cloud[side] : 'none'}
            strokeWidth="1"
            vectorEffect="non-scaling-stroke"
          />
        ) : null,
      )}
    </g>
  )
}
interface Metrics {
  first: number
  n: number
  width: number
  height: number
  scale: Scale
}
type Events = Map<number, StudyEvent[]>
export function EventPins({
  events,
  first,
  n,
  width,
  height,
  scale,
  focus,
}: { events: Events; focus: number } & Metrics) {
  const dots = new Map<string, string>()
  const vert = new Map<string, { d: string; color: string; pattern: PlotStroke['pattern'] }>()
  const rx = (2.6 * n) / width,
    ry = 260 / height
  const dense = events.size > width / 8
  let prior = -1
  for (const [i, entries] of events) {
    const x = i - first + 0.5
    const cell = Math.floor((x * width) / n / 8)
    if (dense && prior === cell && i !== focus) continue
    prior = cell
    for (const { marker } of entries) {
      const color = marker.color(i) ?? '#FF0000'
      if (marker.kind === 'line') {
        const key = color + marker.stroke
        const row = vert.get(key) ?? { color, pattern: marker.stroke, d: '' }
        row.d += 'M' + x + ' 0V100'
        vert.set(key, row)
      } else {
        const y = scale(marker.price[i]).toFixed(2)
        const delta = marker.up[i] ? -ry : ry
        const triangle =
          'M' +
          x +
          ' ' +
          y +
          'l' +
          rx.toFixed(3) +
          ' ' +
          (2 * delta).toFixed(3) +
          'h' +
          (-2 * rx).toFixed(3) +
          'Z'
        dots.set(color, (dots.get(color) ?? '') + triangle)
      }
    }
  }
  return (
    <g className="sl-event-pins">
      {Array.from(vert, ([key, { color, d, pattern }]) => (
        <path
          key={key}
          className="sl-event-line"
          d={d}
          stroke={color}
          opacity={events.size > width / 8 ? 0.34 : 0.8}
          strokeDasharray={dash[pattern ?? 'Dashed']}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {Array.from(dots, ([color, d]) => (
        <path key={color} d={d} fill={color} />
      ))}
    </g>
  )
}
export function Captions({
  events,
  focus,
  first,
  n,
  width,
  height,
  scale,
}: { events: Events; focus: number } & Metrics) {
  const captions = captionLayout(events, focus, first, n, width)
  return (
    <div className="sl-captions" aria-hidden="true">
      {captions.map(({ marker, index, center, width: w, text }) => {
        const color = marker.color(index) ?? '#FF0000'
        const bubble = marker.kind === 'bubble'
        const h = 17 + 12 * Math.min(text.split('\n').length - 1, 2)
        const y = bubble ? (height * scale(marker.price[index])) / 100 : 0
        const above = bubble && !!marker.up[index]
        const left = center - w / 2
        const top = Math.min(height - h - 1, Math.max(1, above ? y - h - 8 : y + 8))
        return (
          <span
            key={index}
            className={bubble ? 'sl-bubble' : 'sl-vertical-caption'}
            data-active={focus === index || undefined}
            style={{
              left,
              top,
              width: w,
              height: h,
              color: bubble ? ink(color) : 'var(--text)',
              backgroundColor: bubble ? color : 'var(--panel)',
              borderColor: color,
            }}
          >
            {text}
          </span>
        )
      })}
    </div>
  )
}
export function booleanArrow(plot: VisibleStudy) {
  return !!plot.painting?.startsWith('boolean_arrow')
}

// Batch glyphs into SVG paths by color. The number of DOM elements stays
// bounded even if every bar is a marker or toggles the plot's color.
export function PaintedPlot({
  plot: p,
  bars,
  first,
  n,
  scale,
  width,
  height,
}: { plot: VisibleStudy; bars: readonly Bar[] } & Metrics) {
  const kind = p.painting ?? 'line'
  const line = kind === 'line' || kind.startsWith('line_vs_')
  const arrow = kind.includes('arrow')
  const signs = booleanArrow(p)
  const up = kind.endsWith('up')
  const weight = p.width ?? 1.55
  const xs = ((weight + 2) * n) / width,
    ys = ((weight + 2) * 100) / height
  const lines = new Map<string, string>(),
    shapes = new Map<string, string>()
  let previous = '',
    lastColor = ''
  for (let j = first; j < p.values.length; j++) {
    const v = p.values[j]
    if (!Number.isFinite(v) || (signs && !v)) {
      if (!p.approximate) previous = ''
      continue
    }
    const x = j - first + 0.5
    const y = scale(signs ? (up ? bars[j].low : bars[j].high) : v)
    const color = p.valueColor?.(j) ?? p.color
    const position = x + ' ' + y.toFixed(2)
    if (line) {
      const d = lastColor === color && previous ? 'L' : previous ? 'M' + previous + 'L' : 'M'
      lines.set(color, (lines.get(color) ?? '') + d + position)
      previous = position
      lastColor = color
    }
    if (kind === 'line') continue
    let shape: string
    if (kind === 'histogram') shape = 'M' + position + 'V' + scale(0).toFixed(2)
    else if (kind === 'dashes') shape = 'M' + (x - 0.38) + ' ' + y.toFixed(2) + 'h0.76'
    else if (arrow) {
      const offset = up ? ys : -ys
      shape =
        'M' +
        position +
        'l' +
        xs +
        ' ' +
        offset +
        'h' +
        -2 * xs +
        'ZM' +
        x +
        ' ' +
        (y + offset) +
        'v' +
        offset
    } else if (kind.endsWith('triangles'))
      shape = 'M' + x + ' ' + (y - ys) + 'l' + xs + ' ' + 2 * ys + 'h' + -2 * xs + 'Z'
    else shape = 'M' + position + 'v0.001'
    shapes.set(color, (shapes.get(color) ?? '') + shape)
  }
  const hollow = kind === 'histogram' || kind === 'dashes'
  const points = kind.endsWith('points') || kind.endsWith('squares')
  return (
    <g data-painting={kind}>
      {Array.from(lines, ([color, d]) => (
        <path
          key={color}
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={weight}
          strokeDasharray={dash[p.pattern ?? 'Solid']}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {Array.from(shapes, ([color, d]) => (
        <path
          key={'shape' + color}
          d={d}
          stroke={color}
          fill={hollow || points ? 'none' : color}
          strokeLinecap={points ? (kind.endsWith('points') ? 'round' : 'square') : 'butt'}
          strokeWidth={points ? weight + 2 : weight}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </g>
  )
}
