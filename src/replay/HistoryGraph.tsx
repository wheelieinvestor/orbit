import { useLayoutEffect, useRef, useState } from 'react'
import { compact, signed, tone, unitPrice } from '../lib/format.ts'
import { movingAverage } from '../charts/studies.ts'
import type { Bar } from '../../shared/model.ts'
import type { Order } from './book.ts'
import { displayFrame, isoDay, wallTime } from './tape.ts'

const color = (bar: Bar) => (bar.close >= bar.open ? 'var(--up)' : 'var(--down)')
export function Trail({ bars }: { bars: Bar[] }) {
  const values = bars.slice(-40).map((b) => b.close)
  if (values.length < 2) return <span className="mr-quiet">—</span>
  const lo = Math.min(...values),
    hi = Math.max(...values)
  return (
    <svg className="mr-trail" aria-hidden="true" viewBox="0 0 72 23" preserveAspectRatio="none">
      <path
        d={values
          .map(
            (v, i) =>
              (i ? 'L' : 'M') +
              (71 * i) / (values.length - 1) +
              ' ' +
              (hi > lo ? 21 - (19 * (v - lo)) / (hi - lo) : 11),
          )
          .join(' ')}
        fill="none"
        stroke={values.at(-1)! >= values[0] ? 'var(--up)' : 'var(--down)'}
        strokeWidth={1.2}
      />
    </svg>
  )
}
interface GraphProps {
  bars: Bar[]
  daily: boolean
  symbol: string
  orders: Order[]
  frames: number[]
  asOf: number
}
export function HistoryGraph({ bars, daily, symbol, orders, frames, asOf }: GraphProps) {
  const host = useRef<HTMLDivElement>(null)
  const [{ width, height }, resize] = useState({ width: 740, height: 260 })
  const [range, setRange] = useState(60)
  const [focus, point] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = host.current!
    const observer = new ResizeObserver(() =>
      resize({ width: Math.max(220, el.clientWidth), height: Math.max(220, el.clientHeight) }),
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const area = width - 80
  const bottom = height - 24
  const volumeHeight = Math.round(height * 0.15)
  const n = Math.max(1, Math.min(range, Math.floor(area / 4)))
  const shown = bars.slice(-n)
  const current = shown[focus ?? -1] ?? shown.at(-1)
  const hi = shown.length ? Math.max(...shown.map((b) => b.high)) : 1
  const lo = shown.length ? Math.min(...shown.map((b) => b.low)) : 0
  const spread = Math.max(hi - lo, (current?.close ?? 1) * 0.002, 0.0001)
  const roof = (hi + lo) / 2 + spread * 0.59
  const floor = (hi + lo) / 2 - spread * 0.59
  const y = (v: number) => 12 + ((roof - v) * (bottom - volumeHeight - 20)) / (roof - floor)
  const column = area / Math.max(6, shown.length)
  const x = (i: number) => column * (i + 0.5)
  const volume = Math.max(1, ...shown.map((b) => b.volume ?? 0))
  const average = movingAverage(bars, 20, 'sma')
  const line = shown.map((b, i) => {
    const v = average.get(b.time)
    return v !== undefined && v >= floor && v <= roof ? [x(i), y(v)] : null
  })
  const selected = focus === null ? shown.length - 1 : Math.min(shown.length - 1, focus)
  const delta = bars.length > 1 ? 100 * (bars.at(-1)!.close / bars.at(-2)!.close - 1) : null
  const marker = orders.flatMap((o) => {
    if (o.symbol !== symbol || o.status !== 'Filled' || o.ended === undefined || o.fill === undefined)
      return []
    const i = shown.findIndex((b) => b.time === frames[o.ended!])
    return i < 0 ? [] : [{ i, p: o.fill, side: o.side, id: o.id }]
  })
  return (
    <section className="mr-chart">
      <div className="mr-title">
        <b>{symbol}</b>
        <span>{unitPrice(bars.at(-1)?.close)}</span>
        <span className={tone(delta)}>{signed(delta, '%')}</span>
        {bars.length > 0 && bars.at(-1)!.time < asOf && (
          <small className="mr-carry">Last known bar</small>
        )}
        <label>
          Bars
          <select
            aria-label="Replay chart range"
            value={range}
            onChange={(e) => {
              point(null)
              setRange(+e.target.value)
            }}
          >
            {[20, 40, 60, 120, 240].map((q) => (
              <option key={q}>{q}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="mr-readout">
        {current ? (
          <>
            <span>{displayFrame(current.time, daily)}</span>
            <span>O {unitPrice(current.open)}</span>
            <span>H {unitPrice(current.high)}</span>
            <span>L {unitPrice(current.low)}</span>
            <span>C {unitPrice(current.close)}</span>
            <span>Vol {compact(current.volume)}</span>
            <span>SMA 20 {unitPrice(average.get(current.time))}</span>
          </>
        ) : (
          <span>Waiting for the first bar.</span>
        )}
      </div>
      <div ref={host} className="mr-price">
        {current ? (
          <svg
            viewBox={'0 0 ' + width + ' ' + height}
            preserveAspectRatio="none"
            role="slider"
            aria-label={symbol + ' historical candlesticks'}
            aria-valuemin={1}
            aria-valuemax={shown.length}
            aria-valuenow={selected + 1}
            aria-valuetext={displayFrame(current.time, daily) + ' · ' + unitPrice(current.close)}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
              e.preventDefault()
              e.stopPropagation()
              point(Math.max(0, Math.min(shown.length - 1, selected + (e.key === 'ArrowLeft' ? -1 : 1))))
            }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              point(
                Math.max(
                  0,
                  Math.min(
                    shown.length - 1,
                    Math.floor(((e.clientX - rect.left) * width) / rect.width / column),
                  ),
                ),
              )
            }}
            onPointerLeave={() => point(null)}
            onBlur={() => point(null)}
          >
            {[0, 1, 2, 3, 4].map((k) => {
              const v = roof - ((roof - floor) * k) / 4
              return (
                <g key={k}>
                  <line x1="0" x2={area} y1={y(v)} y2={y(v)} stroke="var(--desk-rule,var(--line))" />
                  <text x={width - 3} y={y(v) + 4} textAnchor="end">
                    {unitPrice(v)}
                  </text>
                </g>
              )
            })}
            {shown.map((b, i) => {
              const candle = Math.min(22, column * 0.69)
              return (
                <g key={b.time} fill={color(b)}>
                  {b.volume !== null && (
                    <rect
                      opacity=".55"
                      x={x(i) - candle / 2}
                      width={candle}
                      height={(b.volume * volumeHeight) / volume}
                      y={bottom - (b.volume * volumeHeight) / volume}
                    />
                  )}
                  <line stroke={color(b)} x1={x(i)} x2={x(i)} y1={y(b.high)} y2={y(b.low)} />
                  <rect
                    width={candle}
                    height={Math.max(1, Math.abs(y(b.close) - y(b.open)))}
                    x={x(i) - candle / 2}
                    y={Math.min(y(b.close), y(b.open))}
                  />
                </g>
              )
            })}
            <path
              fill="none"
              stroke="var(--gold)"
              strokeWidth="1.25"
              d={line.map((v, i) => (v ? (line[i - 1] ? 'L' : 'M') + v.join(' ') : '')).join(' ')}
            />
            {marker.map((m) => (
              <g key={m.id} transform={'translate(' + x(m.i) + ' ' + y(m.p) + ')'}>
                <path
                  d={m.side === 'Buy' ? 'M0 0 L-5 9 L5 9 Z' : 'M0 0 L-5 -9 L5 -9 Z'}
                  stroke="var(--text)"
                  fill={m.side === 'Buy' ? 'var(--up)' : 'var(--down)'}
                />
              </g>
            ))}
            {focus !== null && (
              <line
                x1={x(selected)}
                x2={x(selected)}
                y1={0}
                y2={bottom}
                stroke="var(--muted)"
                strokeDasharray="3 3"
              />
            )}
            <line
              x2={area}
              y1={y(shown.at(-1)!.close)}
              y2={y(shown.at(-1)!.close)}
              stroke={color(shown.at(-1)!)}
              strokeDasharray="4 3"
              opacity=".7"
            />
            {shown.map((b, i) => {
              const every = Math.max(1, Math.ceil((daily ? 96 : 60) / column))
              if (i % every || (i > 0 && x(i) > area - 25)) return null
              return (
                <text key={i} x={i ? x(i) : 5} y={height - 7} textAnchor={i ? 'middle' : 'start'}>
                  {daily ? isoDay(b.time) : wallTime(b.time)}
                </text>
              )
            })}
          </svg>
        ) : (
          <div className="mr-wait">No completed bars yet for {symbol}</div>
        )}
      </div>
    </section>
  )
}
