import { useMemo, useRef, useState } from 'react'
import type { Bar, Interval } from '../../shared/model.ts'
import { heikinAshi } from '../charts/chartModes.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { money, unitPrice } from '../lib/format.ts'
import type { Result } from './backtest.ts'
import { signalAt } from './script.ts'
import { eventJump, eventsByBar } from './displayGeometry.ts'
import {
  booleanArrow,
  LabelRow,
  Cloud,
  Captions,
  EventPins,
  PaintedPlot,
  usePaneSize,
  type VisibleStudy,
} from './StudyDrawings.tsx'
const colors = ['var(--gold)', '#ca97ff', '#50d5ca']
type Values = ArrayLike<number>
function line(values: Values, start: number, scale: (v: number) => number) {
  let path = '',
    draw = false
  for (let i = start; i < values.length; i++) {
    if (!Number.isFinite(values[i])) {
      draw = false
      continue
    }
    path += (draw ? 'L' : 'M') + (i - start + 0.5) + ' ' + scale(values[i]).toFixed(2)
    draw = true
  }
  return path
}

function axis(range: number[], start: number, end: number) {
  let min = Infinity,
    max = -Infinity
  for (const value of range)
    if (Number.isFinite(value)) {
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
  if (!Number.isFinite(min)) {
    min = 0
    max = 1
  }
  const span = max - min || Math.max(1, Math.abs(max) * 0.02)
  const center = (max + min) / 2
  const scale = (v: number) => (start + end) / 2 - ((v - center) * (end - start)) / span
  function ticks(count: number) {
    return Array.from({ length: count }, (_, i) => {
      const fraction = i / (count - 1)
      const value = center + (0.5 - fraction) * span
      return (
        <span key={i} className="sl-axis" style={{ top: start + fraction * (end - start) + '%' }}>
          {unitPrice(value)}
        </span>
      )
    })
  }
  return { scale, ticks }
}

export function StrategyChart({
  bars,
  result,
  interval,
  seek,
}: {
  bars: readonly Bar[]
  result: Result
  interval: Interval
  seek: (index: number) => void
}) {
  const [mode, change] = useState<'Price' | 'Equity'>('Price')
  const [span, resize] = useState(120)
  const [focus, inspect] = useState<number | null>(null)
  const price = mode === 'Price'
  const canvas = useRef<HTMLDivElement>(null)
  const { width, height } = usePaneSize(canvas)
  const [decorated, toggle] = useState(true)
  const [lastValues, showValues] = useState(false)
  const display = price && decorated ? result.series.display : undefined
  const priceVisible = price && !display?.hidePrice
  const first = Math.max(0, bars.length - span)
  const n = bars.length - first
  const i = focus === null ? bars.length - 1 : Math.max(first, Math.min(bars.length - 1, focus))
  const paused = bars[i]
  const chart = display?.chartType ?? 'candle'
  const displayBars = useMemo(() => (chart === 'heikin_ashi' ? heikinAshi(bars) : bars), [bars, chart])
  const visible = displayBars.slice(first)
  const isLine = chart === 'line' || chart === 'area' || n > 250
  const trend = chart === 'candle_trend'
  const plots: VisibleStudy[] = price
    ? result.series.plots
        .map(({ color, ...plot }, j) => ({ ...plot, color: color ?? colors[j] }))
        .filter((p) => !p.hidden)
    : [
        { name: 'Strategy', values: result.equity, color: 'var(--blue)' },
        { name: 'Buy & hold', values: result.benchmark, color: 'var(--gold)' },
      ]
  const titles = plots.filter((p) => !p.hideTitle)
  const events = useMemo(
    () => eventsByBar(display?.markers ?? [], first, bars.length),
    [display, first, bars.length],
  )
  const eventBars = Array.from(events.keys())
  const notes =
    events
      .get(i)
      ?.map(({ marker }) => marker.text(i) || (marker.kind === 'line' ? 'Vertical line' : 'Bubble')) ??
    []
  const move = (direction: -1 | 1) => inspect(eventJump(eventBars, i, direction))
  const lower =
    priceVisible &&
    (plots.length > 0 || !!display?.clouds.length || events.size > 0) &&
    (result.series.pane === 'lower' ||
      (!result.series.pane && plots.length === 1 && plots[0].name === 'scan'))
  const values = plots
    .filter((p) => !booleanArrow(p))
    .flatMap((p) => Array.from(p.values.slice(first)).filter(Number.isFinite))
  if (plots.some((p) => p.painting === 'histogram')) values.push(0)
  if (display) {
    for (const c of display.clouds) {
      for (let k = first; k < bars.length; k++) {
        if (Number.isFinite(c.first[k]) && Number.isFinite(c.second[k]))
          values.push(c.first[k], c.second[k])
      }
    }
    for (const [k, entries] of events)
      for (const { marker } of entries) if (marker.kind === 'bubble') values.push(marker.price[k])
  }
  const range = priceVisible || plots.some(booleanArrow) ? visible.flatMap((b) => [b.low, b.high]) : []
  if (!lower) for (const v of values) range.push(v)
  const main = axis(range, lower ? 7 : 11, lower ? 54 : 89)
  const indicator = lower && values.length ? axis(values, 69, 94) : null
  const scale = main.scale
  const view = { first, n, width, height, scale: indicator?.scale ?? scale }
  const lastMarks =
    price && lastValues
      ? plots
          .filter((p) => !p.hideBubble && !booleanArrow(p) && Number.isFinite(p.values.at(-1)))
          .map((p) => ({ p, y: (height * view.scale(p.values.at(-1)!)) / 100 }))
          .sort((a, b) => a.y - b.y)
      : []
  for (let k = 0; k < lastMarks.length; k++)
    lastMarks[k].y = Math.max(k ? lastMarks[k - 1].y + 21 : 10, lastMarks[k].y)
  for (let k = lastMarks.length - 1; k >= 0; k--)
    lastMarks[k].y = Math.min(
      k === lastMarks.length - 1 ? height - 10 : lastMarks[k + 1].y - 21,
      lastMarks[k].y,
    )
  const currentSignal = signalAt(result.series, i)
  const signal = price && currentSignal !== '—' && currentSignal !== 'Study' ? currentSignal : null
  const stamp = (index: number) => formatTime(bars[index].time, isIntraday(interval))
  const fmt = price ? unitPrice : money
  const fills = result.trades
    .flatMap((t) => [
      { index: t.entry, up: result.series.side !== 'short' },
      ...(t.exit === undefined ? [] : [{ index: t.exit, up: result.series.side === 'short' }]),
    ])
    .filter((t) => t.index >= first)
  return (
    <div className="sl-chart" data-lower={lower || undefined} data-decorated={!!display || undefined}>
      <div className="sl-bar">
        {(['Price', 'Equity'] as const).map((v) => (
          <button key={v} aria-pressed={mode === v} onClick={() => change(v)}>
            {v}
          </button>
        ))}
        {price && result.series.display && (
          <button aria-pressed={decorated} onClick={() => toggle(!decorated)}>
            Drawings
          </button>
        )}
        {price && plots.some((p) => !p.hideBubble && !booleanArrow(p)) && (
          <button aria-pressed={lastValues} onClick={() => showValues(!lastValues)}>
            Last values
          </button>
        )}
        <span className="sl-grow" />
        <select aria-label="Chart range" value={span} onChange={(e) => resize(+e.target.value)}>
          <option value={50}>50 bars</option>
          <option value={120}>120 bars</option>
          <option value={2500}>All bars</option>
        </select>
      </div>
      {display && <LabelRow labels={display.labels} edge="top" />}
      <div className="sl-legend">
        {display?.chartType && (
          <strong>
            {chart.replaceAll('_', ' ')}
            {n > 250 && chart !== 'line' && chart !== 'area' ? ' · close line' : ''}
          </strong>
        )}
        <span>{stamp(i)}</span>
        {price && (
          <span>
            O {unitPrice(paused.open)} H {unitPrice(paused.high)} L {unitPrice(paused.low)} C{' '}
            {unitPrice(paused.close)}
          </span>
        )}
        {signal && <strong className="sl-signal">{signal}</strong>}
        {titles.map((p) => (
          <span key={p.name} style={{ color: p.valueColor?.(i) ?? p.color }}>
            {p.name} {fmt(p.values[i])}
          </span>
        ))}
      </div>
      <div
        className="sl-canvas"
        ref={canvas}
        style={display?.background ? { backgroundColor: display.background + '50' } : undefined}
        aria-label="Inspect historical bars. Press Enter to replay from this bar."
        role="slider"
        tabIndex={0}
        aria-valuemin={first + 1}
        aria-valuemax={bars.length}
        aria-valuenow={i + 1}
        aria-valuetext={[
          stamp(i),
          fmt(price ? paused.close : result.equity[i]),
          ...titles.map((p) => p.name + ' ' + fmt(p.values[i])),
          ...notes,
          signal,
        ]
          .filter(Boolean)
          .join(' · ')}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            e.stopPropagation()
            if (e.altKey && events.size) move(e.key === 'ArrowLeft' ? -1 : 1)
            else
              inspect(Math.max(first, Math.min(bars.length - 1, i + (e.key === 'ArrowLeft' ? -1 : 1))))
          } else if (e.key === 'Enter') {
            seek(i)
            inspect(null)
          }
        }}
        onPointerLeave={() => inspect(null)}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          inspect(first + Math.floor((n * (e.clientX - rect.left)) / rect.width))
        }}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          seek(
            Math.max(
              first,
              Math.min(bars.length - 1, first + Math.floor((n * (e.clientX - rect.left)) / rect.width)),
            ),
          )
          inspect(null)
        }}
      >
        <svg aria-hidden="true" viewBox={'0 0 ' + n + ' 100'} preserveAspectRatio="none">
          {display?.clouds.map((cloud, j) => (
            <Cloud key={j} cloud={cloud} start={first} scale={view.scale} />
          ))}
          {priceVisible && (
            <g data-study-chart={chart}>
              {!isLine &&
                visible.map((b, j) => {
                  const prior = displayBars[first + j - 1]?.close
                  const compare = trend ? prior : b.open
                  const color =
                    display?.priceColor?.(first + j) ??
                    (compare === undefined || b.close === compare
                      ? 'var(--muted)'
                      : b.close > compare
                        ? 'var(--up)'
                        : 'var(--down)')
                  if (chart === 'bar')
                    return (
                      <path
                        key={b.time}
                        d={
                          'M' +
                          (j + 0.5) +
                          ' ' +
                          scale(b.low) +
                          'V' +
                          scale(b.high) +
                          'M' +
                          (j + 0.16) +
                          ' ' +
                          scale(b.open) +
                          'h0.34M' +
                          (j + 0.5) +
                          ' ' +
                          scale(b.close) +
                          'h0.34'
                        }
                        stroke={color}
                        fill="none"
                        vectorEffect="non-scaling-stroke"
                      />
                    )
                  return (
                    <g key={b.time}>
                      <line
                        x1={j + 0.5}
                        x2={j + 0.5}
                        y1={scale(b.high)}
                        y2={scale(b.low)}
                        stroke={color}
                        vectorEffect="non-scaling-stroke"
                      />
                      <rect
                        x={j + 0.16}
                        width={0.68}
                        y={scale(Math.max(b.open, b.close))}
                        height={Math.max(0.42, Math.abs(scale(b.open) - scale(b.close)))}
                        fill={trend && b.close >= b.open ? 'var(--desk-canvas,var(--deep))' : color}
                        stroke={trend ? color : undefined}
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  )
                })}
              {isLine && chart === 'area' && (
                <path
                  d={
                    line(
                      displayBars.map((b) => b.close),
                      first,
                      scale,
                    ) +
                    'V' +
                    (lower ? 58 : 100) +
                    'H0.5Z'
                  }
                  fill="var(--blue)"
                  fillOpacity=".19"
                />
              )}
              {isLine && (
                <PaintedPlot
                  plot={{
                    name: 'Close',
                    color: 'var(--blue)',
                    values: displayBars.map((b) => b.close),
                    valueColor: display?.priceColor,
                  }}
                  bars={bars}
                  {...view}
                  scale={scale}
                />
              )}
            </g>
          )}
          {plots.map((p) => (
            <PaintedPlot
              key={p.name}
              plot={p}
              bars={bars}
              {...view}
              scale={booleanArrow(p) ? scale : view.scale}
            />
          ))}
          {!!events.size && <EventPins events={events} {...view} focus={i} />}
        </svg>
        {!!events.size && <Captions events={events} focus={i} {...view} />}
        {main.ticks(lower ? 4 : 5)}
        {lower && (
          <span className="sl-lower" aria-label="Lower study pane">
            {!indicator && 'Warm-up'}
          </span>
        )}
        {indicator?.ticks(3)}
        {priceVisible &&
          fills.map((m) => (
            <span
              key={m.index}
              className={'sl-pin ' + (m.up ? 'positive' : 'negative')}
              style={{
                left: (100 * (m.index - first + 0.5)) / n + '%',
                top: scale(m.up ? bars[m.index].low : bars[m.index].high) + (m.up ? 5 : -5) + '%',
              }}
            >
              {m.up ? '▲' : '▼'}
            </span>
          ))}
        {lastMarks.map(({ p, y }) => (
          <span
            key={p.name}
            className="sl-last"
            style={{
              top: y,
              color: p.valueColor?.(bars.length - 1) ?? p.color,
            }}
            title={p.name + ' · ' + fmt(p.values[bars.length - 1])}
          >
            {fmt(p.values[bars.length - 1])}
          </span>
        ))}
        <span className="sl-cross" style={{ left: (100 * (i - first + 0.5)) / n + '%' }} />
      </div>
      {display && <LabelRow labels={display.labels} edge="bottom" />}
      {!!events.size && (
        <div className="sl-events">
          <button aria-label="Previous annotation" onClick={() => move(-1)}>
            ‹
          </button>
          <button aria-label="Next annotation" onClick={() => move(1)}>
            ›
          </button>
          <span>
            {events.size} {events.size === 1 ? 'marked bar' : 'marked bars'}
            {events.size > width / 8 ? ' · grouped' : ''}
          </span>
          {notes.length ? (
            <span aria-live="polite">
              {stamp(i)} · {notes.join(' · ')}
            </span>
          ) : (
            <span>Alt + ← / → to inspect</span>
          )}
        </div>
      )}
      <div className="sl-axis-time">
        <span>{stamp(first)}</span>
        <span>{stamp(bars.length - 1)}</span>
      </div>
    </div>
  )
}
