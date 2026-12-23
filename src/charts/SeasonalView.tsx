import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import type { Bar } from '../../shared/model.ts'
import { seasonLines, seasonPlot, slotLabel, type SeasonView } from './seasonality.ts'
import { priceDigits, formatTime } from './studies.ts'

const palette = ['#65d2ff', '#e8b66f', '#74eca4', '#eca2ff', '#fb9699', '#acb3ff', '#ede577', '#80dfda']
const meanInk = '#f7fafb'
type ChartData = NonNullable<ReturnType<typeof seasonPlot>>
const ink = (year: number) => palette[year % palette.length]

function SeasonalPlot({
  data,
  mean,
  selected,
  onSelect,
  alignment,
  weekly,
  format,
}: {
  data: ChartData
  mean: boolean
  selected: number
  onSelect: (slot: number) => void
  alignment: SeasonView
  weekly: boolean
  format: (v: number) => string
}) {
  const target = useRef<SVGSVGElement>(null)
  const [{ width, height }, resize] = useState({ width: 620, height: 300 })
  useLayoutEffect(() => {
    const { ResizeObserver } = target.current!.ownerDocument.defaultView ?? window
    const obs = new ResizeObserver(([item]) => {
      const { width, height } = item.contentRect
      resize({ width, height })
    })
    obs.observe(target.current!)
    return () => obs.disconnect()
  }, [])
  const { high, low, slots } = data
  const ordinal = alignment === 'ordinal'
  const last = Math.max(1, ordinal ? slots[slots.length - 1] : weekly ? 52 : 365)
  const left = Math.min(width / 2, Math.max(format(low).length, format(high).length) * 7 + 15)
  const span = Math.max(1, width - left - 18)
  const end = Math.max(20, height - 26)
  const spanY = Math.max(1, end - 16)
  const margin = Math.max((high - low) * 0.07, high === low ? Math.max(Math.abs(high) * 0.05, 0.01) : 0)
  const x = (k: number) => left + (k / last) * span
  const y = (v: number) => 16 + ((high + margin - v) / (high - low + 2 * margin)) * spanY
  const label = (k: number) => slotLabel(k, weekly, alignment)
  const guide = (e: PointerEvent<SVGSVGElement>) => {
    if (!e.isPrimary) return
    const desired = ((e.clientX - e.currentTarget.getBoundingClientRect().left - left) / span) * last
    let nearest = slots[0]
    for (const s of slots) if (Math.abs(s - desired) < Math.abs(nearest - desired)) nearest = s
    onSelect(nearest)
  }
  const ticks = Math.max(2, Math.min(8, Math.floor(spanY / 46)))
  const divisions = Math.max(1, Math.min(last, Math.floor(span / 88)))
  const seen = slots.indexOf(selected)
  const line = (points: { slot: number; value: number }[], color: string, average = false) => {
    if (!points.length) return
    const cursor = points.find((p) => p.slot === selected)
    return (
      <g key={average ? 'mean' : color} stroke={color}>
        <polyline
          fill="none"
          strokeWidth={average ? 2.2 : 1.7}
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeDasharray={average ? '6 4' : undefined}
          points={points.map((p) => x(p.slot).toFixed(2) + ',' + y(p.value).toFixed(2)).join(' ')}
        />
        {(cursor || points.length === 1) && (
          <circle
            cx={x((cursor ?? points[0]).slot)}
            cy={y((cursor ?? points[0]).value)}
            r={average ? 4.5 : 3.3}
            strokeWidth="1.5"
            fill="#131820"
          />
        )}
      </g>
    )
  }
  return (
    <div className="ca-season-plot">
      <svg
        ref={target}
        role="slider"
        aria-label="Inspect seasons"
        tabIndex={0}
        aria-valuemin={1}
        aria-valuemax={slots.length}
        aria-valuenow={seen + 1}
        aria-valuetext={label(selected)}
        onPointerMove={guide}
        onPointerDown={guide}
        onKeyDown={(e) => {
          if (e.altKey || e.ctrlKey || e.metaKey) return
          const next =
            e.key === 'ArrowLeft' || e.key === 'ArrowDown'
              ? seen - (e.shiftKey ? 10 : 1)
              : e.key === 'ArrowRight' || e.key === 'ArrowUp'
                ? seen + (e.shiftKey ? 10 : 1)
                : e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? slots.length - 1
                    : null
          if (next === null) return
          e.preventDefault()
          onSelect(slots[Math.min(slots.length - 1, Math.max(0, next))])
        }}
      >
        {Array.from({ length: ticks + 1 }, (_, k) => {
          const v = low - margin + (k / ticks) * (high - low + 2 * margin)
          return (
            <g key={k}>
              <line x1={left} x2={width - 17} y1={y(v)} y2={y(v)} stroke="var(--eq-line)" />
              <text x={left - 9} y={y(v) + 4} textAnchor="end">
                {format(v)}
              </text>
            </g>
          )
        })}
        {low <= 0 && high >= 0 && (
          <line
            x1={left}
            x2={width - 17}
            y1={y(0)}
            y2={y(0)}
            stroke="var(--eq-muted)"
            strokeDasharray="4 4"
          />
        )}
        {Array.from({ length: divisions + 1 }, (_, k) => {
          const slot = Math.round((last * k) / divisions)
          return (
            <g key={k}>
              <line x1={x(slot)} x2={x(slot)} y1={16} y2={end} stroke="var(--eq-line)" opacity=".65" />
              <text
                x={x(slot)}
                y={end + 18}
                textAnchor={!k ? 'start' : k === divisions ? 'end' : 'middle'}
              >
                {label(slot)}
              </text>
            </g>
          )
        })}
        <line
          x1={x(selected)}
          x2={x(selected)}
          y1={9}
          y2={end}
          stroke="var(--eq-text)"
          strokeDasharray="3 3"
        />
        {data.series.map((s) => (
          <g key={s.year}>{line(s.points, ink(s.year))}</g>
        ))}
        {mean && line(data.mean, meanInk, true)}
      </svg>
    </div>
  )
}

export function SeasonalView({ bars, weekly }: { bars: Bar[]; weekly: boolean }) {
  const years = useMemo(() => seasonLines(bars, weekly), [bars, weekly])
  const [percent, showPercent] = useState(true)
  const [alignment, align] = useState<SeasonView>('calendar')
  const [hidden, hide] = useState<number[]>([])
  const [average, mean] = useState('all')
  const [cursor, move] = useState<number | null>(null)
  const data = useMemo(
    () => seasonPlot(years, hidden, percent, alignment, average === 'prior'),
    [years, hidden, percent, alignment, average],
  )
  const showMean = average !== 'off'
  const latest =
    data?.series
      .filter((s) => s.points.length)
      .at(-1)
      ?.points.at(-1)?.slot ?? 0
  const selected = cursor !== null && data?.slots.includes(cursor) ? cursor : latest
  const digits = percent ? 2 : priceDigits(data?.high ?? 0)
  const format = (v: number) => v.toFixed(digits) + (percent ? '%' : '')
  const avg = data?.mean.find((m) => m.slot === selected)
  const info = slotLabel(selected, weekly, alignment)
  return (
    <>
      <div className="eq-options ca-tools">
        <label>
          Plot
          <select
            aria-label="Display units"
            value={percent ? 'percent' : 'price'}
            onChange={(e) => showPercent(e.target.value === 'percent')}
          >
            <option value="percent">Percent</option>
            <option value="price">Price</option>
          </select>
        </label>
        <label>
          Align
          <select
            aria-label="Season alignment"
            value={alignment}
            onChange={(e) => {
              align(e.target.value as SeasonView)
              move(null)
            }}
          >
            <option value="calendar">{weekly ? 'ISO week' : 'Date'}</option>
            <option value="ordinal">Bar number</option>
          </select>
        </label>
        <label>
          Average
          <select value={average} onChange={(e) => mean(e.target.value)}>
            <option value="all">Visible years</option>
            <option value="prior">Exclude latest year</option>
            <option value="off">Off</option>
          </select>
        </label>
        <button type="button" disabled={!hidden.length} onClick={() => hide([])}>
          Show all
        </button>
      </div>
      <div className="eq-info">
        <span>
          <b>{info}</b>
        </span>
        {showMean && (
          <span>
            Average <b>{avg ? format(avg.value) : '—'}</b> · {avg?.observations ?? 0} observations
          </span>
        )}
        <span>
          {formatTime(bars[0].time, false)} – {formatTime(bars.at(-1)!.time, false)}
        </span>
      </div>
      {data ? (
        <SeasonalPlot
          data={data}
          mean={showMean}
          weekly={weekly}
          alignment={alignment}
          selected={selected}
          onSelect={move}
          format={format}
        />
      ) : (
        <p role="status">
          No plottable values. Show a year or choose Price if the first close was zero.
        </p>
      )}
      {data && (
        <div className="eq-managed ca-slider">
          <span>{info}</span>
          <input
            aria-label="Season position"
            type="range"
            min={1}
            max={data.slots.length}
            value={data.slots.indexOf(selected) + 1}
            aria-valuetext={info}
            onChange={(e) => move(data.slots[Number(e.target.value) - 1])}
          />
          <button type="button" disabled={cursor === null} onClick={() => move(null)}>
            Latest
          </button>
        </div>
      )}
      <div className="ca-series" role="group" aria-label="Visible years">
        {[...years].reverse().map((s) => {
          const muted = hidden.includes(s.year)
          const point = data?.series
            .find((l) => l.year === s.year)
            ?.points.find((p) => p.slot === selected)
          return (
            <label key={s.year}>
              <input
                type="checkbox"
                aria-label={'Show ' + s.year}
                checked={!muted}
                onChange={() => hide(muted ? hidden.filter((y) => y !== s.year) : [...hidden, s.year])}
              />
              <b style={{ color: muted ? undefined : ink(s.year) }}>{s.year}</b>
              <strong>{point ? format(point.value) : '—'}</strong>
              <small>
                {muted ? 'Hidden' : point ? formatTime(point.source.time, false) : 'No observation'}
              </small>
              <small>
                First {formatTime(s.points[0].time, false)} · {s.first.toFixed(priceDigits(s.first))}
              </small>
            </label>
          )
        })}
      </div>
      <div className="eq-caption">
        <span>
          {percent
            ? 'Each year starts at its first loaded close. Partial years can start midyear.'
            : 'Lines show loaded closing prices.'}
        </span>
        <span>Lines connect observations. Missing bars contribute nothing to the dashed average.</span>
        {years.length === 1 && (
          <span>Only one year loaded. {weekly ? '' : 'Weekly bars may cover more years.'}</span>
        )}
      </div>
    </>
  )
}
