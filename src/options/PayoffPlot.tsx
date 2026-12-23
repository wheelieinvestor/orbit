import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Expand, Minus, Plus, Scan } from 'lucide-react'
import { plotData } from './geometry.ts'
import {
  expiryPnl,
  scenarioPnl,
  type ExpiryProfile,
  type Leg,
  type Scenario,
  type Shares,
} from './payoff.ts'
import { count, money, price } from './display.ts'
import { positive } from './chain.ts'

interface PlotProps {
  legs: Leg[]
  shares: Shares | null
  spot: number | null
  summary: ExpiryProfile
  scenario: Scenario
  date: string
  expand?: () => void
  focusGraph?: boolean
}

function yTick(v: number) {
  return Math.abs(v) >= 1000
    ? (v < 0 ? '−' : '') + '$' + count(Math.abs(v))
    : money(Math.round(v * 100) / 100)
}

export function PayoffPlot({
  legs,
  shares,
  spot,
  summary,
  scenario,
  date,
  expand,
  focusGraph,
}: PlotProps) {
  const clipId = useId().replace(/[^A-Za-z0-9_-]/g, '')
  const host = useRef<HTMLDivElement>(null)
  const [{ width, height }, setSize] = useState({ width: 520, height: 165 })
  const [cursor, setCursor] = useState<number | null>(null)
  const [zoom, setZoom] = useState(0)
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const { ResizeObserver } = el.ownerDocument.defaultView ?? window
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.floor(entry.contentRect.width),
        h = Math.floor(entry.contentRect.height)
      if (w > 0 && h > 0) setSize({ width: w, height: h })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const data = useMemo(
    () => plotData(legs, spot, summary, scenario, 1.6 ** zoom, shares),
    [legs, shares, spot, summary, scenario, zoom],
  )
  const { from, to, samples, minY, maxY, center } = data
  const l = 52,
    r = Math.max(width - 12, l + 110)
  const t = 12,
    b = Math.max(84, height - 24)
  const x = (s: number) => l + ((s - from) * (r - l)) / (to - from)
  const y = (v: number) => b - ((v - minY) * (b - t)) / (maxY - minY)
  const path = (key: 'expiry' | 'modeled') =>
    samples
      .map(
        (point, i) =>
          (i === 0 ? 'M' : 'L') + x(point.x).toFixed(2) + ' ' + y(point[key] ?? 0).toFixed(2),
      )
      .join('')
  const line = path('expiry')
  const area = line + 'L' + r + ' ' + y(0) + 'L' + l + ' ' + y(0) + 'Z'
  const showModel = samples[0].modeled !== null && scenario.years > 0
  const spotAtCursor =
    cursor === null ? center : Math.max(from, Math.min(to, from + cursor * (to - from)))
  const valueAtCursor = expiryPnl(legs, spotAtCursor, shares)
  const modelAtCursor = showModel ? scenarioPnl(legs, spotAtCursor, scenario, shares) : null
  const columns = width > 630 ? 7 : width > 400 ? 5 : 3
  const step = (to - from) / columns
  const factor = 10 ** Math.floor(Math.log10(step))
  const ticks = [1, 2, 2.5, 5, 10].map((m) => m * factor)
  const inc = ticks.find((v) => v >= step) ?? step
  const xValues = Array.from(
    { length: columns + 1 },
    (_, i) => (Math.ceil(from / inc) + i) * inc,
  ).filter((v) => x(v) < r - 12 && x(v) > l + 3)
  const gridStep = 10 ** Math.floor(Math.log10((maxY - minY) / (height < 155 ? 3 : 5)))
  const gridInc =
    [1, 2, 2.5, 5, 10]
      .map((m) => m * gridStep)
      .find((v) => v >= (maxY - minY) / (height < 155 ? 3 : 5)) ?? gridStep
  const yValues = Array.from({ length: 8 }, (_, i) => (Math.ceil(minY / gridInc) + i) * gridInc).filter(
    (v) => v >= minY && v <= maxY,
  )
  const focus = (p: number) => setCursor(Math.max(0, Math.min(1, p)))
  return (
    <div className="op-plot">
      <div className="op-plot-head">
        <span className="op-mono op-sample">
          {cursor === null && positive(spot) ? 'Spot' : 'Price'} {price(spotAtCursor)}
        </span>
        <span className="op-legend op-exp-line">
          Expiry <b>{money(valueAtCursor)}</b>
        </span>
        {modelAtCursor !== null && (
          <span className="op-legend op-model-line">
            {date} <b>{money(modelAtCursor)}</b>
          </span>
        )}
        <div className="op-chart-tools">
          <button
            title="Zoom out"
            aria-label="Zoom payoff out"
            disabled={zoom >= 4}
            onClick={() => setZoom((z) => z + 1)}
          >
            <Minus size={13} />
          </button>
          <button
            title="Fit all strikes and breakevens"
            aria-label="Fit payoff"
            onClick={() => {
              setZoom(0)
              setCursor(null)
            }}
          >
            <Scan size={13} />
          </button>
          <button
            title="Zoom in"
            aria-label="Zoom payoff in"
            disabled={zoom <= -3}
            onClick={() => setZoom((z) => z - 1)}
          >
            <Plus size={13} />
          </button>
          {expand && (
            <button
              type="button"
              aria-haspopup="dialog"
              aria-label="Expand payoff graph"
              title="Open payoff graph"
              onClick={expand}
            >
              <Expand size={14} />
            </button>
          )}
        </div>
      </div>
      <div className="op-plot-surface" ref={host}>
        <svg
          width="100%"
          height="100%"
          viewBox={'0 0 ' + width + ' ' + height}
          role="slider"
          data-focus={focusGraph || undefined}
          aria-label="Inspect underlying price on simulated payoff graph"
          aria-valuemin={from}
          aria-valuemax={to}
          aria-valuenow={spotAtCursor}
          aria-valuetext={
            money(spotAtCursor) +
            ', expiry P/L ' +
            money(valueAtCursor) +
            (modelAtCursor !== null ? ', model P/L ' + money(modelAtCursor) : '')
          }
          tabIndex={0}
          onPointerMove={(e) =>
            focus((e.clientX - e.currentTarget.getBoundingClientRect().left - l) / (r - l))
          }
          onPointerDown={(e) =>
            focus((e.clientX - e.currentTarget.getBoundingClientRect().left - l) / (r - l))
          }
          onPointerLeave={(e) => {
            if (e.pointerType !== 'touch') setCursor(null)
          }}
          onBlur={() => setCursor(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setCursor(null)
              return
            }
            if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key))
              return
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Home' || e.key === 'End') return focus(e.key === 'Home' ? 0 : 1)
            focus(
              (spotAtCursor - from) / (to - from) +
                (e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1) / (e.shiftKey ? 20 : 200),
            )
          }}
        >
          <defs>
            <clipPath id={clipId + 'gain'}>
              <rect x={l} y={t} width={r - l} height={y(0) - t} />
            </clipPath>
            <clipPath id={clipId + 'loss'}>
              <rect x={l} y={y(0)} width={r - l} height={b - y(0)} />
            </clipPath>
          </defs>
          {xValues.map((v) => (
            <g key={v}>
              <line x1={x(v)} x2={x(v)} y1={t} y2={b} className="op-grid-line" />
              <text textAnchor="middle" x={x(v)} y={b + 16}>
                {Number(v.toFixed(3))}
              </text>
            </g>
          ))}
          {yValues.map((v) => (
            <g key={v}>
              <line
                x1={l}
                x2={r}
                y1={y(v)}
                y2={y(v)}
                className={v === 0 ? 'op-zero-line' : 'op-grid-line'}
              />
              <text textAnchor="end" x={l - 7} y={y(v) + 3.5}>
                {yTick(v)}
              </text>
            </g>
          ))}
          <path
            d={area}
            clipPath={'url(#' + clipId + 'gain)'}
            fill="currentColor"
            className="op-up"
            opacity=".118"
          />
          <path
            d={area}
            clipPath={'url(#' + clipId + 'loss)'}
            fill="currentColor"
            className="op-down"
            opacity=".128"
          />
          {positive(spot) && (
            <line
              x1={x(spot)}
              x2={x(spot)}
              y1={t}
              y2={b}
              stroke="var(--op-zero, #9eabba)"
              strokeDasharray="3 4"
              opacity=".72"
            />
          )}
          <path d={line} fill="none" stroke="var(--op-blue)" strokeWidth={1.8} strokeLinejoin="round" />
          {showModel && (
            <path
              d={path('modeled')}
              fill="none"
              stroke="var(--op-purple)"
              strokeWidth={1.7}
              strokeDasharray="5 3"
            />
          )}
          {summary.zeros
            .filter((z) => z.start === z.end && z.start >= from && z.start <= to)
            .map(({ start }) => (
              <circle
                key={start}
                cx={x(start)}
                cy={y(0)}
                r={3}
                strokeWidth={1.3}
                stroke="var(--op-blue)"
                fill="var(--op-bg)"
              >
                <title>Breakeven {money(start)}</title>
              </circle>
            ))}
          {cursor !== null && (
            <line
              x1={x(spotAtCursor)}
              x2={x(spotAtCursor)}
              y1={t}
              y2={b}
              stroke="var(--op-cursor, #c3d4ea)"
              opacity=".74"
            />
          )}
          {(cursor !== null || positive(spot)) && (
            <circle cx={x(spotAtCursor)} cy={y(valueAtCursor)} r={3} fill="var(--op-blue)" />
          )}
          {modelAtCursor !== null && (cursor !== null || positive(spot)) && (
            <circle cx={x(spotAtCursor)} cy={y(modelAtCursor)} r={3} fill="var(--op-purple)" />
          )}
        </svg>
      </div>
    </div>
  )
}
