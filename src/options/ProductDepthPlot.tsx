import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { useBox } from '../desktop/ChartSizing.tsx'
import { valid } from '../lib/format.ts'

export const depthColors = [
  '#67c7ff',
  '#ffbd5c',
  '#6ee0a1',
  '#da96fa',
  '#ff7f87',
  '#6adfd7',
  '#b6bcff',
  '#fc97bd',
  '#e0de71',
  '#b2f4fa',
]
export interface DepthCurve {
  label: string
  color: string
  values: (number | null)[]
  dashed?: boolean
}

const axisNumber = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5, notation: 'compact' })
const exact = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 })
export function depthNumber(n: number | null, percent = false) {
  if (!valid(n)) return '—'
  const value = n !== 0 && Math.abs(n) < 0.000001 ? n.toExponential(2) : exact.format(n)
  return value + (percent ? '%' : '')
}
function scale(values: number[], bars: boolean) {
  const low = Math.min(...values, bars ? 0 : Infinity)
  const high = Math.max(...values, bars ? 0 : -Infinity)
  // Keep almost-identical prices and underflowing model tails on a usable scale.
  const span = Math.max(high - low || Math.abs(high) * 0.1 || 1, Math.abs(high) * 1e-8, 1e-10)
  const base = 10 ** Math.floor(Math.log10(span / 4))
  const step = ([1, 2, 2.5, 5, 10].find((v) => v * base >= span / 4) ?? 10) * base
  const min = high - low < step ? low - step * 2 : Math.floor(low / step) * step
  const max = high - low < step ? min + 4 * step : Math.ceil(high / step) * step
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step)
  const labels = ticks.map((t) => {
    if (Math.abs(t) < step / 100) return '0'
    if (step < 1e-6 && Math.abs(t) < 1e-4) return t.toExponential(2)
    return Math.abs(t) > step * 10000 ? exact.format(t) : axisNumber.format(t)
  })
  return { min, max, ticks, labels }
}

// Numeric x positions keep a skipped expiry month or a wider strike interval visible.
export function ProductDepthPlot({
  title,
  axis,
  labels,
  curves,
  cursor,
  inspect,
  percent = false,
  spot,
  split,
  bars = false,
}: {
  title: string
  axis: number[]
  labels: string[]
  curves: DepthCurve[]
  cursor: number
  inspect: (index: number) => void
  percent?: boolean
  spot?: number | null
  split?: boolean
  bars?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const size = useBox(host)
  const width = Math.max(220, size.width)
  const height = Math.max(125, size.height)
  const data = curves.flatMap((c) => c.values.filter(valid))
  if (!axis.length || !data.length)
    return (
      <div ref={host} className="pd-plot pd-gap" role="status">
        No {title.toLowerCase()} values for this selection.
      </div>
    )
  const { min, max, ticks, labels: levels } = scale(data, bars)
  const left = 35,
    right =
      width - Math.min(width * 0.45, Math.max(52, 24 + 7 * Math.max(...levels.map((s) => s.length))))
  const top = 15,
    bottom = height - 27
  const first = axis[0],
    last = axis.at(-1)!
  const x = (v: number) =>
    first === last ? (right + left) / 2 : left + ((v - first) / (last - first)) * (right - left)
  const y = (v: number) => bottom - ((v - min) / (max - min)) * (bottom - top)
  const selectedX = x(axis[cursor])
  let lastTick = -Infinity
  const marks = axis.map((n, i) => {
    const position = x(n),
      final = i === axis.length - 1
    if (!final && (position - lastTick < 62 || right - position < 62)) return null
    lastTick = position
    return (
      <g key={n}>
        <line x1={position} x2={position} y1={top} y2={bottom} stroke="var(--soft)" />
        {Math.abs(position - selectedX) > 55 && (
          <text x={position} y={bottom + 17} textAnchor="middle">
            {labels[i]}
          </text>
        )}
      </g>
    )
  })
  function point(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const pos = ((event.clientX - rect.left) / rect.width) * width
    const index = axis.reduce(
      (best, n, i) => (Math.abs(x(n) - pos) < Math.abs(x(axis[best]) - pos) ? i : best),
      0,
    )
    if (index !== cursor) inspect(index)
  }
  function move(event: KeyboardEvent<SVGSVGElement>) {
    const keys: Record<string, number> = {
      ArrowLeft: cursor - 1,
      ArrowDown: cursor - 1,
      ArrowRight: cursor + 1,
      ArrowUp: cursor + 1,
      PageDown: cursor - 5,
      PageUp: cursor + 5,
      Home: 0,
      End: axis.length - 1,
    }
    if (!Object.hasOwn(keys, event.key) || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    inspect(Math.max(0, Math.min(axis.length - 1, keys[event.key])))
  }
  const barWidth = Math.min(24, ((right - left) / (last - first + 1)) * 0.82) / curves.length
  return (
    <div ref={host} className="pd-plot">
      <svg
        width="100%"
        height="100%"
        viewBox={'0 0 ' + width + ' ' + height}
        role="slider"
        tabIndex={0}
        aria-label={title}
        aria-valuemin={1}
        aria-valuemax={axis.length}
        aria-valuenow={cursor + 1}
        aria-valuetext={[
          labels[cursor],
          ...curves.map((c) => c.label + ' ' + depthNumber(c.values[cursor], percent)),
        ].join(', ')}
        onPointerMove={point}
        onPointerDown={point}
        onKeyDown={move}
      >
        {marks}
        {ticks.map((n, i) => (
          <g key={i}>
            <line
              x1={left}
              x2={right}
              y1={y(n)}
              y2={y(n)}
              stroke={levels[i] === '0' ? 'var(--muted)' : 'var(--line)'}
            />
            <text x={right + 16} y={y(n) + 4}>
              {levels[i]}
              {percent ? '%' : ''}
            </text>
          </g>
        ))}
        {valid(spot) && spot >= first && spot <= last && (
          <line
            x1={x(spot)}
            x2={x(spot)}
            y1={top}
            y2={bottom}
            stroke="var(--brand)"
            strokeDasharray="3 4"
          />
        )}
        <line x1={selectedX} x2={selectedX} y1={top} y2={bottom} stroke="var(--text)" opacity={0.65} />
        {curves.map(({ label, color, values, dashed }, idx) => {
          const path = values
            .map((n, i) => {
              if (!valid(n)) return ''
              const crossing = split && valid(spot) && axis[i - 1] < spot && axis[i] > spot
              return (valid(values[i - 1]) && !crossing ? 'L' : 'M') + x(axis[i]) + ' ' + y(n)
            })
            .join(' ')
          return (
            <g key={label} fill={color}>
              {!bars && (
                <path
                  d={path}
                  stroke={color}
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  strokeDasharray={dashed ? '5 4' : undefined}
                  fill="none"
                />
              )}
              {values.map(
                (n, i) =>
                  valid(n) &&
                  (bars ? (
                    <rect
                      key={i}
                      x={x(axis[i]) + (idx - curves.length / 2) * barWidth}
                      width={barWidth}
                      y={Math.min(y(n), y(0))}
                      height={Math.abs(y(n) - y(0))}
                    />
                  ) : (
                    <circle
                      key={i}
                      cx={x(axis[i])}
                      cy={y(n)}
                      r={i === cursor ? 4 : axis.length <= 41 ? 2.2 : 1.45}
                      stroke={i === cursor ? 'var(--deep)' : 'none'}
                      strokeWidth={1.5}
                    />
                  )),
              )}
            </g>
          )
        })}
        <rect x={selectedX - 32} y={bottom + 3} width={64} height="21" rx={2} fill="var(--text)" />
        <text x={selectedX} y={bottom + 17} textAnchor="middle" style={{ fill: 'var(--deep)' }}>
          {labels[cursor]}
        </text>
      </svg>
    </div>
  )
}
