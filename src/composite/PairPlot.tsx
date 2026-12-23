import { useMemo, useState, type PointerEvent } from 'react'
import { formatTime } from '../charts/studies.ts'
import { pairStudies, type Kind, type PairSpec, type Sample } from './pairStudies.ts'
import { decimal } from './view.ts'

const format = (v = NaN) =>
  Math.abs(v) >= 1e8 && Number.isFinite(v) ? v.toExponential(4) : decimal(v, 6)
const tick = (v: number) => String(+v.toPrecision(5))
const x = (i: number, count: number) => (count > 1 ? (1000 * i) / (count - 1) : 500)

function geometry(points: Sample[], kind: Kind) {
  const values = points.flatMap((p) => [p.value, p.fast, p.slow]).filter(Number.isFinite)
  if (!values.length) return null
  const top = kind === 'correlation' ? 1 : Math.max(...values)
  const bottom = kind === 'correlation' ? -1 : Math.min(...values)
  const y = (v: number) => (top === bottom ? 64 : 8 + 112 * ((top - v) / (top - bottom)))
  const paths = { value: '', up: '', down: '', fast: '', slow: '' }
  const initial = points.findIndex((p) => Number.isFinite(p.value))
  const base = kind === 'strength' ? points[initial]?.value : undefined
  // A gap in both histories has no row to display. The new run still needs
  // a move-to, otherwise the trace would imply observations across the gap.
  for (const name of ['value', 'fast', 'slow'] as const) {
    let previous = ''
    points.forEach((p, i) => {
      const v = p[name]
      if (!Number.isFinite(v)) {
        previous = ''
        return
      }
      const next = x(i, points.length).toFixed(2) + ' ' + y(v).toFixed(2)
      if (!previous || p.run === 1) paths[name] += 'M' + next + 'h0.01'
      else if (name === 'value' && kind === 'price')
        paths[v > points[i - 1].value ? 'up' : 'down'] += 'M' + previous + 'L' + next
      else paths[name] += 'L' + next
      previous = next
    })
  }
  return { paths, top, bottom, base, initial, y }
}

export function PairPlot({
  samples,
  spec,
  a,
  b,
  intraday,
  range,
}: {
  samples: Sample[]
  spec: PairSpec
  a: string
  b: string
  intraday: boolean
  range: number
}) {
  const points = useMemo(() => samples.slice(-range), [range, samples])
  const { kind } = spec
  const chart = useMemo(() => geometry(points, kind), [points, kind])
  const [cursor, setCursor] = useState<number | null>(null)
  const last = points.length - 1
  const chosen = cursor === null ? -1 : points.findIndex((p) => p.time === cursor)
  const i = chosen < 0 ? last : chosen
  const p = points[i]
  const time = (point: Sample) => formatTime(point.time, intraday)
  const inspect = (index: number) => setCursor(index >= last ? null : points[Math.max(index, 0)].time)
  function point(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    if (box.width) inspect(Math.round((last * (event.clientX - box.left)) / box.width))
  }
  const price = kind === 'price'
  const labelA = a + ' ' + (price ? spec.first : 'close')
  const labelB = b + ' ' + (price ? spec.second : 'close')
  const reference = chart && chart.initial <= i ? chart.base : undefined
  const main = pairStudies[kind] + ' ' + format(p.value)
  const description = [
    time(p),
    main,
    labelA + ' ' + format(p.a),
    labelB + ' ' + format(p.b),
    p.issue,
    price && 'Fast ' + format(p.fast) + ', slow ' + format(p.slow),
    kind === 'strength' && 'Initial ' + format(reference),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      <div className="cx-pair-reading" role="group" aria-label="Pair reading">
        <time>{time(p)}</time>
        <strong>{main}</strong>
        <span>
          {labelA} <b>{format(p.a)}</b>
        </span>
        <span>
          {labelB} <b>{format(p.b)}</b>
        </span>
        {price && (
          <>
            <span className="cx-pair-fast">
              Fast {spec.fast} · {format(p.fast)}
            </span>
            <span className="cx-pair-slow">
              Slow {spec.slow} · {format(p.slow)}
            </span>
          </>
        )}
        {kind === 'strength' && <span className="cx-pair-fast">Initial · {format(reference)}</span>}
        {p.issue && <span className="cx-warn">{p.issue}</span>}
        <button type="button" onClick={() => setCursor(null)} aria-label="Latest pair reading">
          Latest
        </button>
      </div>
      <div className="cx-pair-plot">
        <div
          className="cx-pair-surface"
          role="slider"
          tabIndex={0}
          aria-label="Inspect pair study"
          aria-valuemin={1}
          aria-valuemax={points.length}
          aria-valuenow={i + 1}
          aria-valuetext={description}
          onPointerDown={point}
          onPointerMove={(e) => {
            if (e.pointerType !== 'touch' || e.buttons) point(e)
          }}
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return
            const step = e.shiftKey ? 10 : 1
            const keys: Record<string, number> = {
              Home: 0,
              End: last,
              ArrowLeft: i - step,
              ArrowDown: i - step,
              ArrowRight: i + step,
              ArrowUp: i + step,
              PageUp: i + 10,
              PageDown: i - 10,
            }
            if (!Object.hasOwn(keys, e.key)) return
            e.preventDefault()
            e.stopPropagation()
            inspect(keys[e.key])
          }}
        >
          {chart ? (
            <>
              <svg aria-hidden="true" viewBox="0 0 1000 128" preserveAspectRatio="none">
                <path
                  className="cx-pair-grid"
                  d="M0 8H1000 M0 64H1000 M0 120H1000 M250 0V128 M500 0V128 M750 0V128"
                />
                {chart.base !== undefined && (
                  <line
                    x1={x(chart.initial, points.length)}
                    x2={1000}
                    y1={chart.y(chart.base)}
                    y2={chart.y(chart.base)}
                    strokeDasharray="4 4"
                    className="cx-pair-fast"
                  />
                )}
                {Object.entries(chart.paths).map(
                  ([name, d]) => d && <path key={name} className={'cx-pair-' + name} d={d} />,
                )}
              </svg>
              <span className="cx-pair-cursor" style={{ left: x(i, points.length) / 10 + '%' }}>
                {Number.isFinite(p.value) && <i style={{ top: (chart.y(p.value) * 100) / 128 + '%' }} />}
              </span>
            </>
          ) : (
            <span className="cx-pair-empty">No study values in this range. {p.issue}</span>
          )}
        </div>
        {chart && (
          <div className="cx-pair-axis" aria-hidden="true">
            {chart.top !== chart.bottom && <span>{tick(chart.top)}</span>}
            <span>{tick((chart.top + chart.bottom) / 2)}</span>
            {chart.top !== chart.bottom && <span>{tick(chart.bottom)}</span>}
          </div>
        )}
      </div>
      <div className="cx-pair-dates">
        <time>{time(points[0])}</time>
        <span>Arrows move one bar · Shift moves ten · Home / End</span>
        {last > 0 && <time>{time(points[last])}</time>}
      </div>
    </>
  )
}
