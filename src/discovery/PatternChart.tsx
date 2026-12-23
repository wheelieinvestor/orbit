import { useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, ChartCandlestick } from 'lucide-react'
import type { Bar, Interval } from '../../shared/model.ts'
import { unitPrice } from '../lib/format.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { eventDescriptor, type PatternEvent } from './patterns.ts'
import { markerColors } from './candleRules.ts'
import { CandleFacts } from './CandleSettings.tsx'
import type { ClassicEvidence } from './classicBoundaries.ts'
import { classicMeasures } from './classicReview.ts'

const measured = (v: number) => Number(v.toPrecision(6)).toString()
function ShapeFacts({
  shape,
  confirmed,
  emerging,
}: {
  shape: ClassicEvidence
  confirmed: number
  emerging: boolean
}) {
  const { resistance, support, initialWidth, upperSlope, lowerSlope, pole, turns } = shape
  return (
    <section role="group" aria-label="Classic measurements">
      <div>
        <span>
          <b>{turns} turns</b>
        </span>
        <span>
          Close <b>{measured(confirmed)}</b>{' '}
          {emerging
            ? 'inside the boundaries'
            : confirmed > resistance
              ? 'above resistance'
              : 'below support'}
        </span>
        <span>
          Width{' '}
          <b>
            {measured(initialWidth)} → {measured(resistance - support)}
          </b>
        </span>
      </div>
      <div>
        <span>
          Resistance <b>{measured(resistance)}</b> · {measured(upperSlope)} per bar
        </span>
        <span>
          Support <b>{measured(support)}</b> · {measured(lowerSlope)} per bar
        </span>
      </div>
      {pole && (
        <div>
          <span>
            Pole{' '}
            <b>
              {pole.height > 0 ? '+' : ''}
              {measured(pole.height)}
            </b>{' '}
            over {pole.bars} {pole.bars === 1 ? 'bar' : 'bars'}
          </span>
          {!emerging && (
            <span>
              {pole.height > 0 === confirmed > resistance ? 'Break with pole' : 'Break against pole'}
            </span>
          )}
        </div>
      )}
    </section>
  )
}

export interface PatternMatch {
  symbol: string
  bars: Bar[]
  hits: PatternEvent[]
}
const date = (bar: Bar, interval: Interval) => formatTime(bar.time, isIntraday(interval))
const barLabel = (bar: Bar, interval: Interval) =>
  date(bar, interval) +
  ' · Open ' +
  unitPrice(bar.open) +
  ' · High ' +
  unitPrice(bar.high) +
  ' · Low ' +
  unitPrice(bar.low) +
  ' · Close ' +
  unitPrice(bar.close)
function Candles({
  match,
  hit,
  interval,
  after,
  zoom,
  guide,
  reference,
  onInspect,
}: {
  match: PatternMatch
  hit: PatternEvent
  interval: Interval
  after: boolean
  zoom: boolean
  guide: string
  reference: number | null
  onInspect: boolean
}) {
  const node = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(500)
  const [cursor, move] = useState<number | null>(null)
  useLayoutEffect(() => {
    const element = node.current!
    resize(Math.max(208, Math.floor(element.getBoundingClientRect().width)))
    const observer = new ResizeObserver(([entry]) =>
      resize(Math.max(208, Math.floor(entry.contentRect.width))),
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const { bars, hits, symbol } = match
  const first = Math.max(
    0,
    zoom ? hit.start - 3 : Math.min(hit.start - 8, hit.end - (width < 450 ? 24 : 44)),
  )
  const end = Math.min(bars.length - 1, hit.end + (after ? 15 : 0))
  const high = bars.slice(first, end + 1)
  const guides = hit.guides.flatMap((points) => points.map((p) => p.price))
  if (reference !== null) guides.push(reference)
  const min = Math.min(...high.map((b) => b.low), ...guides)
  const max = Math.max(...high.map((b) => b.high), ...guides)
  const span = Math.max(0.000001, max - min)
  const top = 27,
    bottom = 203
  const right = width - Math.max(62, unitPrice(max).length * 7 + 9)
  const gap = (right - 10) / high.length
  const x = (index: number) => 10 + gap * (index - first + 0.5)
  const y = (price: number) => bottom - ((price - min) / span) * (bottom - top)
  const focus = cursor === null || cursor < first || cursor > end ? hit.end : cursor
  const active = bars[focus]
  const left = x(hit.start) - gap / 2
  const previous = [...new Set(hits.map((h) => h.end).filter((i) => i >= first && i < hit.end))]
  const jump = (value: number) => move(Math.max(first, Math.min(end, value)))
  const inspectAt = (svg: SVGSVGElement, clientX: number) => {
    // Tall/narrow layouts can letterbox the SVG. Convert from actual
    // screen space rather than assuming each pixel equals one viewBox unit.
    const matrix = svg.getScreenCTM()
    if (matrix && matrix.a > 0) jump(first + Math.floor(((clientX - matrix.e) / matrix.a - 10) / gap))
  }
  const color =
    (hit.emerging ? 'var(--gold,#ffca75)' : hit.color && markerColors[hit.color]) ||
    (eventDescriptor(hit).direction === 'Bullish'
      ? 'var(--up)'
      : eventDescriptor(hit).direction === 'Bearish'
        ? 'var(--down)'
        : 'var(--blue)')
  return (
    <div className="pt-chart" ref={node}>
      <div className="pt-ohlc" aria-live="off">
        <strong>{date(active, interval)}</strong>
        {(['open', 'high', 'low', 'close'] as const).map((key) => (
          <span key={key}>
            {key[0].toUpperCase()} <b>{unitPrice(active[key])}</b>
          </span>
        ))}
      </div>
      <svg
        tabIndex={0}
        role="slider"
        aria-label={symbol + ' marked candles'}
        aria-valuemin={first + 1}
        aria-valuemax={end + 1}
        aria-valuenow={focus + 1}
        aria-valuetext={barLabel(active, interval)}
        viewBox={'0 0 ' + width + ' 232'}
        onKeyDown={(e) => {
          if (
            !['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'Home', 'End', 'Escape'].includes(e.key)
          )
            return
          e.stopPropagation()
          e.preventDefault()
          if (e.key === 'Escape') move(null)
          else if (e.key === 'Home' || e.key === 'End') jump(e.key === 'Home' ? first : end)
          else jump(focus + (['ArrowRight', 'ArrowUp'].includes(e.key) ? 1 : -1))
        }}
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' || e.buttons) inspectAt(e.currentTarget, e.clientX)
        }}
        onPointerDown={(e) => inspectAt(e.currentTarget, e.clientX)}
        onPointerLeave={(e) => {
          if (e.pointerType === 'mouse') move(null)
        }}
        onBlur={() => move(null)}
      >
        <rect
          x={left}
          width={x(hit.end) + gap / 2 - left}
          y={top - 7}
          height={bottom - top + 14}
          fill="var(--blue)"
          opacity=".09"
        />
        {[0, 1, 2, 3, 4].map((i) => {
          const v = min + (span * i) / 4
          return (
            <g key={i}>
              <line x1={8} x2={right} y1={y(v)} y2={y(v)} stroke="var(--desk-rule,var(--line))" />
              <text x={width - 6} y={y(v) + 4} textAnchor="end">
                {unitPrice(v)}
              </text>
            </g>
          )
        })}
        {high.map((b, j) => {
          const at = first + j
          const color = b.close > b.open ? 'var(--up)' : b.close < b.open ? 'var(--down)' : 'var(--text)'
          const size = Math.max(1, Math.min(42, gap * 0.65))
          return (
            <g key={b.time} data-bar={b.time}>
              <line x1={x(at)} x2={x(at)} y1={y(b.high)} y2={y(b.low)} stroke={color} />
              <rect
                x={x(at) - size / 2}
                width={size}
                y={y(Math.max(b.open, b.close))}
                height={Math.max(1, Math.abs(y(b.open) - y(b.close)))}
                fill={color}
              />
            </g>
          )
        })}
        {hit.pivots.length > 0 && (
          <polyline
            points={hit.pivots.map((p) => x(p.index) + ',' + y(p.price)).join(' ')}
            fill="none"
            stroke="var(--blue)"
            strokeWidth="1.5"
          />
        )}
        {hit.shape?.pole && (
          <line
            data-classic-pole=""
            x1={x(hit.pivots[0].index)}
            x2={x(hit.pivots[1].index)}
            y1={y(hit.pivots[0].price)}
            y2={y(hit.pivots[1].price)}
            stroke="var(--blue)"
            strokeWidth="3"
          />
        )}
        {hit.pivots.map((p) => (
          <circle
            key={p.index}
            cx={x(p.index)}
            cy={y(p.price)}
            r={3}
            fill="var(--blue)"
            stroke="var(--panel)"
          />
        ))}
        {hit.evidence &&
          hit.pivots.map((p, i) => {
            const above = y(p.price) < y((match.bars[p.index].low + match.bars[p.index].high) / 2)
            const nearest = Math.min(
              p.index - (hit.pivots[i - 1]?.index ?? -Infinity),
              (hit.pivots[i + 1]?.index ?? Infinity) - p.index,
            )
            return nearest * gap >= 10 ? (
              <text
                className="pt-point-label"
                key={'label' + i}
                x={x(p.index)}
                y={y(p.price) + (above ? -8 : 14)}
                textAnchor="middle"
              >
                {hit.evidence!.labels[i]}
              </text>
            ) : null
          })}
        {hit.guides.map(([a, b], i) => (
          <line
            key={i}
            data-classic-guide={
              hit.shape || hit.emerging ? (i === 0 ? 'resistance' : 'support') : undefined
            }
            x1={x(a.index) - (hit.evidence ? gap / 2 : 0)}
            y1={y(a.price)}
            x2={x(b.index) + (hit.evidence ? gap / 2 : 0)}
            y2={y(b.price)}
            stroke={guide}
            strokeWidth="1.5"
            strokeDasharray="5 3"
          />
        ))}
        {reference !== null && (!onInspect || cursor !== null) && (
          <line
            data-move-reference={reference}
            x1={8}
            x2={right}
            y1={y(reference)}
            y2={y(reference)}
            stroke={color}
            strokeWidth={2}
            strokeDasharray="2 3"
          />
        )}
        {previous.map((index) => (
          <circle key={index} cx={x(index)} cy={12} r={2.5} fill="var(--muted)" />
        ))}
        <g
          data-confirmation={hit.emerging ? undefined : bars[hit.end].time}
          data-emerging={hit.emerging ? bars[hit.end].time : undefined}
        >
          <line
            x1={x(hit.end)}
            x2={x(hit.end)}
            y1={18}
            y2={bottom + 5}
            stroke={color}
            strokeDasharray="3 4"
          />
          {hit.emerging ? (
            <circle cx={x(hit.end)} cy={11} r={4} stroke={color} strokeWidth={1.5} fill="none" />
          ) : hit.marker === 'Circle' ? (
            <circle cx={x(hit.end)} cy={11} r={4} fill={color} />
          ) : hit.marker === 'Square' ? (
            <rect x={x(hit.end) - 4} y={7} width={8} height={8} fill={color} />
          ) : (
            <path d={'M ' + (x(hit.end) - 5) + ' 7 h 10 l -5 8 z'} fill={color} />
          )}
          <circle
            cx={x(hit.end)}
            cy={y(bars[hit.end].close)}
            r={5}
            fill="none"
            stroke={color}
            strokeWidth="1.5"
          />
        </g>
        {cursor !== null && (
          <g stroke="var(--muted)" strokeDasharray="3 3">
            <line x1={x(focus)} x2={x(focus)} y1={top - 8} y2={bottom + 5} />
            <line x1={8} x2={right} y1={y(active.close)} y2={y(active.close)} />
          </g>
        )}
        <text x={8} y={226}>
          {date(bars[first], interval)}
        </text>
        <text x={width - 6} y={226} textAnchor="end">
          {date(bars[end], interval)}
        </text>
      </svg>
    </div>
  )
}

export function PatternChart({
  match,
  interval,
  inspect,
  guide,
}: {
  match: PatternMatch
  interval: Interval
  inspect: () => void
  guide: string
}) {
  const [position, set] = useState(0)
  const [after, show] = useState(false)
  const [zoom, adjust] = useState<boolean | null>(null)
  const [measurement, measure] = useState('Off')
  const index = Math.min(position, match.hits.length - 1)
  const hit = match.hits[index]
  const descriptor = eventDescriptor(hit)
  const classic = descriptor.family === 'Classic'
  const stats = classic ? classicMeasures(hit, match.bars) : null
  const reference = measurement !== 'Off' ? (stats?.reference ?? null) : null
  const mixed = match.hits.some((h) => h.emerging)
  const pct = (n: number | null) => (n === null ? '—' : Number(n.toFixed(2)) + '%')
  const closeUp = zoom ?? (!!hit.evidence || !!hit.candle || !!hit.shape || hit.id === 'userPattern')
  const bar = match.bars[hit.end]
  return (
    <section className="pt-detail" aria-label="Pattern evidence">
      <div className="pt-row">
        <strong>
          {match.symbol} · {interval}
        </strong>
        <button
          aria-label="Earlier pattern"
          title="Earlier pattern"
          onClick={() => set(index + 1)}
          disabled={index >= match.hits.length - 1}
        >
          <ChevronLeft size={14} />
        </button>
        <select aria-label="Review pattern" value={index} onChange={(e) => set(+e.target.value)}>
          {match.hits.map((h, i) => (
            <option key={i} value={i}>
              {eventDescriptor(h).name} · {date(match.bars[h.end], interval)}
            </option>
          ))}
        </select>
        <button
          aria-label="Later pattern"
          title="Later pattern"
          onClick={() => set(index - 1)}
          disabled={!index}
        >
          <ChevronRight size={14} />
        </button>
        <button type="button" className="pt-open" onClick={inspect}>
          <ChartCandlestick size={14} />
          Open chart
        </button>
      </div>
      <div className="pt-line">
        <span className={hit.emerging ? 'pt-warn' : 'pt-' + descriptor.direction}>
          {descriptor.name}
        </span>
        <span>
          {hit.emerging ? 'Observed' : 'Confirmed'} {date(bar, interval)} · {unitPrice(bar.close)}
        </span>
        <label>
          <input type="checkbox" checked={closeUp} onChange={(e) => adjust(e.target.checked)} />
          Zoom to pattern
        </label>
        {!hit.emerging && (
          <label>
            <input type="checkbox" checked={after} onChange={(e) => show(e.target.checked)} />
            Show later bars
          </label>
        )}
        {stats && stats.reference !== null && (
          <label>
            Measured move
            <select
              value={measurement}
              aria-label="Measured move"
              onChange={(e) => measure(e.target.value)}
            >
              <option>Off</option>
              <option>Always</option>
              <option>On inspection</option>
            </select>
          </label>
        )}
      </div>
      {hit.emerging && (
        <div className="pt-proportions pt-observation" role="group" aria-label="Breakout watch">
          <div>
            <strong>No confirmed break</strong>
            <span>
              Watching{' '}
              {hit.emerging.side === 'Both'
                ? 'both edges'
                : hit.emerging.side === 'Above'
                  ? 'resistance'
                  : 'support'}
            </span>
            <span>
              Resistance <b>{measured(hit.emerging.resistance)}</b>
            </span>
            <span>
              Support <b>{measured(hit.emerging.support)}</b>
            </span>
          </div>
        </div>
      )}
      <Candles
        key={index + '-' + bar.time}
        match={match}
        hit={hit}
        interval={interval}
        after={!hit.emerging && after}
        zoom={closeUp}
        reference={reference}
        onInspect={measurement === 'On inspection'}
        guide={classic ? guide : 'var(--gold,#ffca75)'}
      />
      <p>{descriptor.rule}</p>
      <CandleFacts hit={hit} bars={match.bars} />
      {stats && (
        <div className="pt-proportions">
          {hit.shape && <ShapeFacts shape={hit.shape} confirmed={bar.close} emerging={!!hit.emerging} />}
          <section role="group" aria-label="Classic sensitivity">
            <div>
              <span>
                Prior move <b>{pct(stats.initial)}</b>
                {!hit.emerging && stats.trend ? ' · ' + stats.trend : ''}
              </span>
              {!hit.emerging && (
                <>
                  <span>
                    Breakout <b>{pct(stats.breakout)}</b>
                  </span>
                  <span>
                    Volume change <b>{pct(stats.volume)}</b>
                  </span>
                </>
              )}
              <span>
                Uniformity <b>{pct(stats.uniformity)}</b>
              </span>
              <span>
                Clarity <b>{pct(stats.clarity)}</b>
              </span>
            </div>
            {reference !== null && stats.level !== null && (
              <div>
                <span>
                  Measured move{' '}
                  <b>
                    {measured(stats.level)} {descriptor.direction === 'Bullish' ? '+' : '−'}{' '}
                    {measured(stats.height)} = {measured(reference)}
                  </b>
                </span>
                <span>
                  The dotted line offsets the breakout level by one prior high-low range. It carries no
                  forecast or time estimate.
                </span>
              </div>
            )}
          </section>
        </div>
      )}
      {hit.evidence && (
        <div className="pt-proportions" role="group" aria-label="Fibonacci measurements">
          <div>
            {hit.pivots.map((point, i) => (
              <span key={i}>
                {hit.evidence!.labels[i]} <b>{unitPrice(point.price)}</b>
              </span>
            ))}
          </div>
          <div>
            {hit.evidence.checks.map((test) => (
              <span key={test.label}>
                {test.label} <b>{(100 * test.actual).toFixed(2)}%</b> · target{' '}
                {(100 * test.target).toFixed(1)}%
              </span>
            ))}
          </div>
          <div>
            <span>Final swing retracement</span>
            {hit.evidence.levels.map((level) => (
              <span key={level.ratio}>
                {(100 * level.ratio).toFixed(1)}% <b>{unitPrice(level.price)}</b>
              </span>
            ))}
          </div>
        </div>
      )}
      <small>
        {hit.emerging
          ? 'The open circle marks the latest observed bar.'
          : 'The top marker shows confirmation.'}{' '}
        Dots mark earlier matches. Shading spans the formation.
        {hit.evidence
          ? ' Gold marks a 61.8% retracement of the last leg.'
          : hit.shape?.pole
            ? ' The heavier blue line shows the pole. Dashed lines mark support and resistance.'
            : hit.guides.length > 0
              ? ' Dashed lines show the tested levels.'
              : ''}
      </small>
      {match.hits.length > 1 && (
        <div
          className="pt-log"
          role="group"
          aria-label={mixed ? 'Pattern history' : 'Confirmation history'}
        >
          <div className="pt-line">
            <strong>{mixed ? 'Pattern history' : 'Confirmation history'}</strong> · {match.hits.length}{' '}
            matches
          </div>
          {match.hits.map((event, i) => {
            const definition = eventDescriptor(event)
            return (
              <button
                type="button"
                key={event.id + '-' + definition.name + '-' + event.end}
                aria-pressed={i === index}
                onClick={() => set(i)}
              >
                <span className={event.emerging ? 'pt-warn' : 'pt-' + definition.direction}>
                  {definition.name}
                </span>
                <time>{date(match.bars[event.end], interval)}</time>
                <span>{match.bars.length - 1 - event.end} ago</span>
              </button>
            )
          })}
        </div>
      )}
    </section>
  )
}
