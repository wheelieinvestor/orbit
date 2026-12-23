import { useRef, useState } from 'react'
import { useBox } from '../desktop/ChartSizing.tsx'
import type { Tape } from './replay.ts'
import {
  priceTypes,
  replayNumber as price,
  replayPrices,
  replayScale,
  volumeAvailable,
  type PriceType,
  type ReplayProduct,
} from './replayPrices.ts'

const stamp = (time: number) => new Date(time).toISOString().slice(11, 23)
const colors = {
  Last: 'var(--text)',
  Bid: 'var(--up)',
  Ask: 'var(--down)',
  Mark: 'var(--blue)',
  Spread: 'var(--text)',
}

export function ReplayPrices({
  tape,
  cursor,
  product,
  hidden,
}: {
  tape: Tape
  cursor: number
  product: ReplayProduct
  hidden: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const box = useBox(host)
  const [type, select] = useState<PriceType>('Last')
  const [frames, setFrames] = useState(90)
  const [volume, show] = useState(true)
  const [pinned, inspect] = useState<number | null>(null)
  const available = volumeAvailable(product, type)
  const histogram = volume && available
  const rows = replayPrices(tape, cursor, type, frames)
  const { high, low, maxVolume } = replayScale(rows, type)
  const first = rows[0].index
  const index = pinned == null || pinned < first || pinned > cursor ? cursor : pinned
  const selected = rows[index - first]
  const tick = tape.ticks[index]
  const bidSize = tick.bids.reduce((n, level) => n + level[1], 0)
  const askSize = tick.asks.reduce((n, level) => n + level[1], 0)
  const bidDepth = Math.round((100 * bidSize) / (bidSize + askSize))
  const amount = selected.value === null ? 'No print' : price(selected.value)
  const current =
    type === 'Spread'
      ? 'Bid ' + price(selected.bid) + ' · Ask ' + price(selected.ask) + ' · Last ' + amount
      : type + ' ' + amount
  const detail = current + (histogram ? ' · Volume ' + (selected.volume ?? '—') : '')
  const width = Math.max(232, box.width)
  const height = Math.max(118, box.height)
  const labels = high === null || low === null ? [] : high === low ? [high] : [high, low]
  const right =
    width -
    Math.max(
      60,
      histogram ? 28 + String(maxVolume).length * 7 : 0,
      ...labels.map((n) => 14 + price(n).length * 7),
    )
  const bottom = height - (histogram ? 50 : 23)
  const x = (i: number) => (rows.length > 1 ? 7 + (i * (right - 14)) / (rows.length - 1) : right / 2)
  const y = (n: number) =>
    high === low || high === null || low === null
      ? (bottom + 10) / 2
      : 10 + ((high - n) * (bottom - 10)) / (high - low)
  const line = (field: 'bid' | 'ask' | 'value') =>
    rows
      .map((row, i) => {
        const value = row[field]
        if (value === null) return ''
        return (i && rows[i - 1][field] !== null ? 'L' : 'M') + x(i) + ' ' + y(value)
      })
      .join(' ')
  const point = (clientX: number) => {
    const rect = host.current!.getBoundingClientRect()
    const fraction = (clientX - rect.left - 7) / (right - 14)
    const hit = first + Math.round(Math.max(0, Math.min(1, fraction)) * (rows.length - 1))
    inspect(hit === cursor ? null : hit)
  }
  return (
    <section className="rp-price" aria-label="Replay price chart" hidden={hidden}>
      <div className="tw-actions">
        <label>
          Price type
          <select value={type} onChange={(e) => select(e.target.value as PriceType)}>
            {priceTypes.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={histogram}
            disabled={!available}
            onChange={(e) => show(e.target.checked)}
          />
          Reported volume
        </label>
        <select
          aria-label="Replay chart window"
          value={frames}
          onChange={(e) => {
            setFrames(Number(e.target.value))
            inspect(null)
          }}
        >
          {[30, 90, 240, 480].map((n) => (
            <option key={n} value={n}>
              {n} frames
            </option>
          ))}
        </select>
        <button type="button" aria-pressed={index === cursor} onClick={() => inspect(null)}>
          Latest frame
        </button>
        <span className="rp-legend">
          {index === cursor ? 'Latest' : 'Inspecting'} #{index + 1} ·{' '}
          {new Date(selected.time).toISOString().slice(0, 10)} {stamp(selected.time)} UTC ·{' '}
          <b>{detail}</b>
        </span>
      </div>
      <div ref={host} className="rp-plot">
        <svg
          viewBox={'0 0 ' + width + ' ' + height}
          tabIndex={0}
          role="slider"
          aria-label="Inspect replay prices"
          aria-valuemin={first + 1}
          aria-valuemax={cursor + 1}
          aria-valuenow={index + 1}
          aria-valuetext={
            'Frame ' + (index + 1) + ' · ' + new Date(selected.time).toISOString() + ' · ' + detail
          }
          onPointerDown={(e) => {
            if (e.isPrimary && !e.button) {
              e.currentTarget.focus({ preventScroll: true })
              point(e.clientX)
            }
          }}
          onPointerMove={(e) => {
            if (e.isPrimary && e.buttons === 1) point(e.clientX)
          }}
          onKeyDown={(e) => {
            if (e.ctrlKey || e.altKey || e.metaKey) return
            if (e.key === 'Home') inspect(first)
            else if (e.key === 'End') inspect(null)
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') inspect(Math.max(first, index - 1))
            else if (e.key === 'ArrowRight' || e.key === 'ArrowUp')
              inspect(index + 1 >= cursor ? null : index + 1)
            else return
            e.preventDefault()
            e.stopPropagation()
          }}
        >
          <title>Inspect frames with a click or arrow keys. End follows playback.</title>
          {labels.map((n) => (
            <g key={n}>
              <path d={'M4 ' + y(n) + ' H' + right} className="rp-grid" />
              <text x={right + 5} y={y(n) + 3}>
                {price(n)}
              </text>
            </g>
          ))}
          {type === 'Spread' ? (
            <>
              <path d={line('bid')} stroke={colors.Bid} fill="none" strokeWidth="1.4" />
              <path d={line('ask')} stroke={colors.Ask} fill="none" strokeWidth="1.4" />
            </>
          ) : (
            <path d={line('value')} stroke={colors[type]} fill="none" strokeWidth="1.6" />
          )}
          {rows.map((row, i) => (
            <g key={row.time}>
              {row.value !== null && (type === 'Last' || type === 'Spread' || row.index === index) && (
                <circle
                  cx={x(i)}
                  cy={y(row.value)}
                  r={row.index === index ? 3 : 1.65}
                  fill={colors[type]}
                />
              )}
              {type === 'Spread' && row.index === index && (
                <>
                  <circle cx={x(i)} cy={y(row.bid)} r="2.5" fill={colors.Bid} />
                  <circle cx={x(i)} cy={y(row.ask)} r="2.5" fill={colors.Ask} />
                </>
              )}
              {histogram && row.volume !== null && (
                <path
                  className="rp-volume"
                  d={
                    'M' + x(i) + ' ' + (height - 20) + ' v-' + Math.max(1, (row.volume / maxVolume) * 23)
                  }
                  strokeWidth={Math.max(1, Math.min(12, (0.7 * (right - 14)) / rows.length))}
                />
              )}
            </g>
          ))}
          {high === null && (
            <text x="8" y={bottom / 2}>
              No prints in view
            </text>
          )}
          {histogram && (
            <>
              <path d={'M4 ' + (height - 45) + ' H' + right} className="rp-grid" />
              <text x={right + 5} y={height - 28}>
                {maxVolume ? 'V ' + maxVolume : 'No vol'}
              </text>
            </>
          )}
          <path
            d={'M' + x(index - first) + ' 3 V' + (height - 17)}
            stroke="var(--muted)"
            strokeDasharray="3 3"
          />
          <text x="5" y={height - 4}>
            {stamp(rows[0].time).slice(0, 8)}
          </text>
          {rows.length > 1 && (
            <text x={width - 6} y={height - 4} textAnchor="end">
              {stamp(rows.at(-1)!.time).slice(0, 8)} UTC
            </text>
          )}
        </svg>
      </div>
      <div className="tw-note rp-explain">
        <span>
          {type === 'Mark'
            ? 'Mark is the bid/ask midpoint.'
            : type === 'Spread'
              ? 'Green bids · red asks · white trades · ' + bidDepth + '% bid depth.'
              : type === 'Last'
                ? 'A gap means no reported trade.'
                : 'Best displayed quote.'}{' '}
          {!available ? 'FX volume requires Last.' : histogram ? 'Bars show reported trade size.' : ''}
        </span>
        <span>
          Click or use arrow keys to inspect · End follows playback · Fills use the current quote
        </span>
      </div>
    </section>
  )
}
