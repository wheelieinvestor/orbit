import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react'
import type { Source } from '../../shared/model.ts'
import { openDate } from '../../shared/sessions.ts'
import {
  datasets,
  windows,
  metrics,
  yields,
  preferred,
  delta,
  derive,
  span,
  validDate,
  type Economy,
  type Dataset,
  type Metric,
  type Unit,
  type WindowSize,
} from '../../shared/economy.ts'
import { get } from '../lib/data.ts'
import { tone, timestamp } from '../lib/format.ts'
import './economicData.css'
import { EconomicLibrary } from './EconomicLibrary.tsx'

const number = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 3 })
const units: Record<Unit, string> = { '%': '%', index: ' index', bp: ' bp', reported: ' units' }
function display(v: number | undefined | null, unit: Unit, signed = false) {
  if (v == null || !Number.isFinite(v)) return '—'
  const value = Math.abs(v) < 0.0005 ? 0 : v
  return (signed && value > 0 ? '+' : '') + number.format(value) + units[unit]
}
const difference = (n: number | null, unit: Unit) => display(n, unit === '%' ? 'bp' : unit, true)
const asDay = (t: number) => new Date(t).toISOString().slice(0, 10)
function example(series: Dataset, range: WindowSize): Economy {
  const { from, readFrom, to } = span(series, range, '2026-12-17')
  const raw = new Map<string, Record<string, number>>()
  for (let t = Date.parse(readFrom); t <= Date.parse(to); t += 86400000) {
    const date = asDay(t)
    if (series === 'inflation' ? !date.endsWith('-01') : !openDate(date)) continue
    const i = (t - Date.parse('2020-01-01')) / 86400000
    const level = 3.65 + 0.6 * Math.sin(i / 101) + 0.27 * Math.sin(i / 29) + 0.053 * Math.cos(i / 3.4)
    const values: Record<string, number> = {}
    if (series === 'treasury-yields')
      yields.forEach((m, j) => {
        values[m.id] =
          level + (Math.cos(i / 155) * j) / 11 + 0.36 * Math.sin(j / 2 + i / 190) + 0.025 * j
      })
    else if (series === 'inflation') {
      const cpi = (d: number) => 260 * Math.exp(d * 0.000084 + 0.006 * Math.sin(d / 124))
      const py = Date.parse(Number(date.slice(0, 4)) - 1 + date.slice(4))
      values.cpi = cpi(i)
      values.cpiYearOverYear = 100 * (values.cpi / cpi(i - (t - py) / 86400000) - 1)
      values.cpiCore = 265 * Math.exp(i * 0.000079 + 0.005 * Math.sin(i / 164))
      values.pce = 105 * Math.exp(i * 0.000074 + 0.003 * Math.sin(i / 101))
      values.pceCore = 107 * Math.exp(i * 0.000069 + 0.003 * Math.sin(i / 139))
      values.pceSpending = 17622 + i * 1.38 + 180 * Math.sin(i / 65)
    } else {
      metrics[series].forEach(({ id }, j) => {
        values[id] =
          2.31 + 0.14 * Math.sin(i / 117 + j) + 0.24 * Math.sin(i / 83) + 0.022 * Math.cos(i / 7 + j)
      })
    }
    raw.set(date, values)
  }
  return {
    source: 'demo',
    series,
    range,
    from,
    to,
    checked: Date.parse(to + 'T20:42:00Z') / 1000,
    rows: derive(series, raw, from, to),
    truncated: false,
  }
}

type Point = { label: string; x: number; a?: number; b?: number }
const valueText = (n: number | undefined, unit: Unit) => display(n, unit)
function Plot({
  points,
  first,
  second,
  unit,
  selected,
  choose,
  curve,
}: {
  points: Point[]
  first: string
  second: string
  unit: Unit
  selected: number
  choose: (i: number) => void
  curve: boolean
}) {
  const outer = useRef<HTMLDivElement>(null)
  const [width, resize] = useState(720)
  const [hover, inspect] = useState<number | null>(null)
  useEffect(() => {
    const el = outer.current
    if (!el) return
    const observer = new ResizeObserver(([e]) => resize(Math.max(240, Math.round(e.contentRect.width))))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const height = width < 500 ? 207 : 243,
    top = 14,
    bottom = height - 25
  const info = useMemo(() => {
    const all = points.flatMap((p) => [p.a, p.b]).filter((n): n is number => n != null)
    const min = all.length ? Math.min(...all) : 0,
      max = all.length ? Math.max(...all) : 0
    const pad = Math.max((max - min) * 0.1, min === max ? 0.12 : 0.0005)
    const lo = min - pad,
      hi = max + pad
    const left = Math.max(55, 12 + Math.max(number.format(lo).length, number.format(hi).length) * 6.4)
    const right = width - 15
    const first = points[0].x,
      last = points.at(-1)!.x
    const x = (d: number) =>
      first === last ? (left + right) / 2 : left + ((d - first) / (last - first)) * (right - left)
    const y = (v: number) => top + ((hi - v) / (hi - lo)) * (bottom - top)
    function path(key: 'a' | 'b') {
      let move = true
      const path: string[] = []
      const isolated: number[] = []
      points.forEach((point, i) => {
        const v = point[key]
        if (v == null) {
          move = true
          return
        }
        if (move && points[i + 1]?.[key] == null) isolated.push(i)
        path.push((move ? 'M' : 'L') + x(point.x).toFixed(2) + ' ' + y(v).toFixed(2))
        move = false
      })
      return { d: path.join(' '), isolated }
    }
    const ticks = Math.max(1, Math.floor((right - left) / (curve ? 41 : 105)))
    const labels = new Set(
      Array.from({ length: ticks + 1 }, (_, i) => Math.round(((points.length - 1) * i) / ticks)),
    )
    return { lo, hi, x, y, left, right, a: path('a'), b: path('b'), labels }
  }, [width, points, bottom, curve])
  const { lo, hi, x, y, left, right } = info
  const index = hover !== null && points[hover] ? hover : selected
  const point = points[index]
  const description =
    point.label +
    ' · ' +
    first +
    ' ' +
    display(point.a, unit) +
    (second ? ' · ' + second + ' ' + display(point.b, unit) : '')
  function nearest(event: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect(),
      target = ((event.clientX - rect.left) * width) / rect.width
    let low = 0,
      high = points.length - 1
    while (low < high) {
      const middle = Math.floor((low + high) / 2)
      if (x(points[middle].x) < target) low = middle + 1
      else high = middle
    }
    return low > 0 && Math.abs(x(points[low - 1].x) - target) < Math.abs(x(points[low].x) - target)
      ? low - 1
      : low
  }
  return (
    <div className="ed-plot" ref={outer}>
      <div className="ed-legend">
        <b>{point.label}</b>
        <span>
          {first} <b>{valueText(point.a, unit)}</b>
        </span>
        {second && (
          <span>
            {second} <b>{valueText(point.b, unit)}</b>
          </span>
        )}
        {second && (
          <small>
            Difference <b>{difference(delta(point.a, point.b, unit), unit)}</b>
          </small>
        )}
      </div>
      <svg
        viewBox={'0 0 ' + width + ' ' + height}
        height={height}
        role="slider"
        tabIndex={0}
        aria-label={curve ? 'Inspect maturity' : 'Inspect observation'}
        aria-valuemin={1}
        aria-valuemax={points.length}
        aria-valuenow={index + 1}
        aria-valuetext={description}
        onPointerMove={(e) => {
          if (e.pointerType !== 'touch') inspect(nearest(e))
        }}
        onPointerLeave={() => inspect(null)}
        onClick={(e) => {
          inspect(null)
          choose(nearest(e))
        }}
        onKeyDown={(e) => {
          const keys: Record<string, number> = {
            ArrowLeft: selected - 1,
            ArrowRight: selected + 1,
            ArrowDown: selected - 1,
            ArrowUp: selected + 1,
            Home: 0,
            End: points.length - 1,
          }
          if (Object.hasOwn(keys, e.key)) {
            e.preventDefault()
            inspect(null)
            choose(Math.min(points.length - 1, Math.max(0, keys[e.key])))
          }
        }}
      >
        {Array.from({ length: 5 }, (_, i) => {
          const n = hi - ((hi - lo) * i) / 4
          return (
            <g key={i}>
              <line x1={left} x2={right} y1={y(n)} y2={y(n)} className="ed-grid" />
              <text x={left - 8} y={y(n) + 4} textAnchor="end">
                {number.format(n)}
              </text>
            </g>
          )
        })}
        {lo < 0 && hi > 0 && <line x1={left} x2={right} y1={y(0)} y2={y(0)} className="ed-zero" />}
        {[...info.labels].map((i) => (
          <text
            key={i}
            y={height - 6}
            x={x(points[i].x)}
            textAnchor={
              points.length === 1 ? 'middle' : !i ? 'start' : i === points.length - 1 ? 'end' : 'middle'
            }
          >
            {points[i].label}
          </text>
        ))}
        <line x1={x(point.x)} x2={x(point.x)} y1={top} y2={bottom} className="ed-guide" />
        {(['b', 'a'] as const).map((k) => (
          <g className={'ed-' + k} key={k}>
            <path fill="none" d={info[k].d} stroke="currentColor" strokeWidth={1.6} />
            {info[k].isolated.map((i) => (
              <circle key={i} cx={x(points[i].x)} cy={y(points[i][k]!)} r="2.5" fill="currentColor" />
            ))}
            {point[k] != null && (
              <circle cx={x(point.x)} cy={y(point[k])} r="4" fill="currentColor" stroke="var(--deep)" />
            )}
          </g>
        ))}
      </svg>
      <p>
        Move over the chart to inspect values. Click, tap or use the arrow keys to select{' '}
        {curve ? 'a maturity' : 'a date'}.
      </p>
    </div>
  )
}

function dates(rows: Economy['rows']) {
  return rows
    .map((item, i) => (
      <option key={item.date} value={i}>
        {item.date}
      </option>
    ))
    .reverse()
}
const pageSize = 16
function Study({ data }: { data: Economy }) {
  const { rows, series } = data
  const treasury = series === 'treasury-yields'
  const fields = useMemo(
    () => metrics[series].filter((m) => rows.some((r) => r.values[m.id] != null)),
    [rows, series],
  )
  const preferredA = preferred[series][0]
  const [main, setMain] = useState(preferredA)
  const [overlay, setOverlay] = useState<string | null>(null)
  const [focus, setFocus] = useState(rows.length - 1)
  const [base, setBase] = useState(0)
  const [page, turn] = useState(0)
  const [curve, toggle] = useState(false)
  const a = fields.find((m) => m.id === main) ?? fields[0]
  const comparisons = fields.filter((m) => m.unit === a.unit && m.id !== a.id)
  const b =
    overlay === null
      ? (comparisons.find((m) => m.id === preferred[series][1]) ?? comparisons[0])
      : comparisons.find((m) => m.id === overlay)
  const pinned = rows[focus],
    reference = rows[base]
  const points = useMemo<Point[]>(
    () =>
      curve
        ? yields.map((m, i) => ({
            label: m.label,
            x: i,
            a: pinned.values[m.id],
            b: reference.values[m.id],
          }))
        : rows.map((row) => ({
            label: row.date,
            x: Date.parse(row.date),
            a: row.values[a.id],
            b: b ? row.values[b.id] : undefined,
          })),
    [rows, curve, pinned, reference, a, b],
  )
  const all = rows.filter((r) => r.values[a.id] != null)
  const last = all.at(-1)!,
    first = all[0]
  const low = all.reduce((p, r) => (r.values[a.id] < p.values[a.id] ? r : p))
  const high = all.reduce((p, r) => (r.values[a.id] > p.values[a.id] ? r : p))
  const shift = all.length > 1 ? delta(last.values[a.id], first.values[a.id], a.unit) : null
  const max = Math.ceil(rows.length / pageSize)
  const pages = Math.min(max - 1, page)
  const newest = rows.length - 1 - pages * pageSize
  const options = useMemo(() => dates(rows), [rows])
  const activeTerm = Math.max(
    0,
    yields.findIndex((m) => m.id === a.id),
  )
  const measure = (m: Metric) => {
    setMain(m.id)
    setOverlay(null)
    if (m.unit !== '%') toggle(false)
  }
  const pin = (i: number) => {
    setFocus(i)
    turn(Math.floor((rows.length - 1 - i) / pageSize))
  }
  return (
    <>
      <div className="ed-tools">
        {treasury && (
          <div role="group" aria-label="Treasury display">
            <button aria-pressed={!curve} onClick={() => toggle(false)}>
              History
            </button>
            <button
              aria-pressed={curve}
              onClick={() => {
                toggle(true)
                if (a.unit !== '%') setMain('yield10Year')
              }}
            >
              Yield curve
            </button>
          </div>
        )}
        {curve ? (
          <>
            <label>
              Curve date
              <select aria-label="Curve date" value={focus} onChange={(e) => pin(+e.target.value)}>
                {options}
              </select>
            </label>
            <label>
              Compare date
              <select aria-label="Compare date" value={base} onChange={(e) => setBase(+e.target.value)}>
                {options}
              </select>
            </label>
          </>
        ) : (
          <>
            <label>
              Series
              <select
                aria-label="Economic series"
                value={a.id}
                onChange={(e) => measure(fields.find((f) => f.id === e.target.value)!)}
              >
                {metrics[series].map((m) => (
                  <option key={m.id} value={m.id} disabled={!fields.includes(m)}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Compare
              <select
                aria-label="Compare series"
                value={b?.id ?? ''}
                onChange={(e) => setOverlay(e.target.value)}
              >
                <option value="">None</option>
                {comparisons.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <span>
          {data.from} – {data.to} · {rows.length.toLocaleString('en-US')} reference dates
        </span>
      </div>
      <div className="ed-body">
        {!curve && (
          <div className="ed-summary">
            {(
              [
                ['Latest ' + a.label, last],
                ['Low', low],
                ['High', high],
              ] as const
            ).map(([name, item]) => (
              <button key={name} onClick={() => pin(rows.indexOf(item))}>
                {name}
                <b>{display(item.values[a.id], a.unit)}</b>
                <small>{item.date}</small>
              </button>
            ))}
            <button onClick={() => pin(rows.indexOf(first))}>
              Range change<b className={tone(shift)}>{difference(shift, a.unit)}</b>
              <small>From {first.date}</small>
            </button>
          </div>
        )}
        <div className="ed-chart">
          <Plot
            key={String(curve) + a.id}
            points={points}
            first={curve ? pinned.date : a.label}
            second={curve ? reference.date : (b?.label ?? '')}
            unit={curve ? '%' : a.unit}
            selected={curve ? activeTerm : focus}
            choose={(i) => {
              if (!curve) pin(i)
              else setMain(yields[i].id)
            }}
            curve={curve}
          />
          <section className="ed-snapshot">
            <h3>
              Reference date <b>{pinned.date}</b>
            </h3>
            <div className="ed-scroll">
              <table aria-label="Economic snapshot">
                <thead>
                  <tr>
                    <th>Series</th>
                    <th>Value</th>
                    <th>{curve ? 'vs reference' : 'vs prior'}</th>
                  </tr>
                </thead>
                <tbody>
                  {metrics[series].map((m) => {
                    const v = pinned.values[m.id],
                      previous = (curve ? reference : rows[focus - 1])?.values[m.id]
                    const change = delta(v, previous, m.unit)
                    return (
                      <tr key={m.id} className={a.id === m.id ? 'ed-current' : ''}>
                        <td>
                          <button disabled={!fields.includes(m)} onClick={() => measure(m)}>
                            {m.label}
                          </button>
                        </td>
                        <td>{display(v, m.unit)}</td>
                        <td className={tone(change)}>{difference(change, m.unit)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
        <p>
          {curve
            ? 'Maturities are evenly spaced. Curve changes compare the selected date with ' +
              reference.date +
              '.'
            : (a.note ?? '') + ' ' + (b?.note ?? '')}{' '}
          Reference dates may differ from release dates. Changes in percentages use basis points. Missing
          observations are shown as dashes.
        </p>
        <section>
          <h3>
            Observations <small>{curve ? 'Choose a curve date' : 'Newest first'}</small>
            <div role="group" aria-label="Observation pages">
              <button aria-label="Newer observations" disabled={!pages} onClick={() => turn(pages - 1)}>
                <ChevronLeft size={14} />
              </button>
              <span>
                {pages + 1} / {max}
              </span>
              <button
                aria-label="Older observations"
                disabled={pages >= max - 1}
                onClick={() => turn(pages + 1)}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </h3>
          <div className="ed-scroll" tabIndex={0} role="region" aria-label="Observation table area">
            <table aria-label="Economic observations">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>{a.label}</th>
                  <th>Change</th>
                  {b && (
                    <>
                      <th>{b.label}</th>
                      <th>Difference</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: Math.min(pageSize, newest + 1) }, (_, i) => {
                  const j = newest - i,
                    row = rows[j],
                    v = row.values[a.id],
                    other = b ? row.values[b.id] : undefined
                  const change = delta(v, rows[j - 1]?.values[a.id], a.unit),
                    spread = delta(v, other, a.unit)
                  return (
                    <tr key={row.date} className={focus === j ? 'ed-current' : ''}>
                      <td>
                        <button aria-pressed={focus === j} onClick={() => pin(j)}>
                          {row.date}
                        </button>
                      </td>
                      <td>{display(v, a.unit)}</td>
                      <td className={tone(change)}>{difference(change, a.unit)}</td>
                      {b && (
                        <>
                          <td>{display(other, a.unit)}</td>
                          <td className={tone(spread)}>{difference(spread, a.unit)}</td>
                        </>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p>
            Change uses the previous reference date. Difference subtracts the comparison series on the
            same date.
          </p>
        </section>
      </div>
    </>
  )
}
export function EconomicData({ source }: { source: Source }) {
  const [local, showLocal] = useState(false)
  const [series, select] = useState<Dataset>('treasury-yields')
  const [range, period] = useState<WindowSize>('1y')
  const demo = useMemo(
    () => (source === 'demo' ? example(series, range) : null),
    [source, series, range],
  )
  const query = useQuery({
    queryKey: ['market', source, 'economy', series, range],
    enabled: source === 'aries',
    staleTime: 600000,
    refetchOnWindowFocus: false,
    retry: false,
    queryFn: async ({ signal }) => {
      if (source !== 'aries') throw Error('Connect to Aries to access economic data.')
      const result = await get<Economy>('economy?' + new URLSearchParams({ series, range }), signal)
      if (
        result.source !== 'aries' ||
        result.series !== series ||
        result.range !== range ||
        !Number.isFinite(result.checked) ||
        !validDate(result.from) ||
        !validDate(result.to) ||
        !Array.isArray(result.rows) ||
        result.rows.some(
          (row, i) =>
            !validDate(row.date) ||
            row.date < result.from ||
            row.date > result.to ||
            (i && result.rows[i - 1].date >= row.date) ||
            !row.values ||
            !metrics[series].some((m) => Number.isFinite(row.values[m.id])),
        )
      )
        throw Error('The economic data did not match your selection.')
      return result
    },
  })
  const data = source === 'demo' ? demo : query.data
  return (
    <section className="ed-root" aria-label="Economic Data">
      <header>
        <h2>Economic Data</h2>
        <div role="group" aria-label="Economic dataset">
          {(Object.keys(datasets) as Dataset[]).map((key) => (
            <button
              key={key}
              aria-pressed={!local && series === key}
              onClick={() => {
                showLocal(false)
                select(key)
              }}
            >
              {datasets[key]}
            </button>
          ))}
          <button aria-pressed={local} onClick={() => showLocal(true)}>
            Local series
          </button>
        </div>
        {!local && (
          <div role="group" aria-label="Economic range">
            {(Object.keys(windows) as WindowSize[]).map((key) => (
              <button key={key} aria-pressed={range === key} onClick={() => period(key)}>
                {key.toUpperCase()}
              </button>
            ))}
          </div>
        )}
        <small>
          {local
            ? 'Local CSV · Unverified'
            : source === 'demo'
              ? 'Simulated · Fictional observations'
              : data
                ? 'Aries · Checked ' + timestamp(data.checked)
                : 'Aries'}
        </small>
        {!local && source === 'aries' && (
          <button
            aria-label="Refresh economic data"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <RefreshCw size={13} />
            Refresh
          </button>
        )}
      </header>
      <EconomicLibrary key={source} active={local} />
      <div hidden={local}>
        {source === 'aries' && query.isError && (
          <p role="alert">
            {data && 'Showing earlier results. '}
            {query.error.message}
          </p>
        )}
        {data?.truncated && (
          <p role="status" className="ed-warning">
            Partial history. Comparisons use available observations only.
          </p>
        )}
        {data?.rows.length ? (
          <Study key={[source, series, range, data.checked].join('/')} data={data} />
        ) : data ? (
          <p role="status">No observations for these dates. Try a longer range or another dataset.</p>
        ) : (
          !query.isError && <p role="status">Loading economic data…</p>
        )}
      </div>
    </section>
  )
}
