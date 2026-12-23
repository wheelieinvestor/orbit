import { marketName } from '../../shared/model.ts'
import { useMemo, useState } from 'react'
import type { Interval } from '../../shared/model.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import { useBars } from '../lib/data.ts'
import { money, unitPrice, tone, timestamp, barDay } from '../lib/format.ts'
import { pairFill, pairIssue, pairPnl, pairSeries, type PairFill, type PairLot } from './pairs.ts'
import './pairs.css'

const fixed = (n: number | null | undefined) => (n != null && Number.isFinite(n) ? n.toFixed(4) : '—')
type Stats = NonNullable<ReturnType<typeof pairSeries>>
function RatioChart({
  stats,
  trigger,
  daily,
}: {
  stats: Stats
  trigger: number | null
  daily: boolean
}) {
  const { points, mean, std, last } = stats
  const [i, focus] = useState<number | null>(null)
  const active = i !== null ? points[Math.min(points.length - 1, i)] : last
  const max = Math.max(...points.map((p) => p.ratio), mean + std),
    min = Math.min(...points.map((p) => p.ratio), mean - std)
  const pad = Math.max(0.000001, (max - min) * 0.1)
  const x = (n: number) => (n * 1000) / (points.length - 1)
  const y = (r: number) => 258 - ((r - min + pad) / (max - min + 2 * pad)) * 256
  const clock = daily ? barDay : timestamp
  const line = points.map((a, j) => (j ? 'L' : 'M') + x(j) + ',' + y(a.ratio)).join(' ')
  const marks = [mean + std, mean, mean - std]
  return (
    <div className="pair-chart">
      <div className="pair-summary">
        <b>Price ratio</b>
        <span>{clock(active.time)}</span>
        <b>{fixed(active.ratio)}</b>
        <span>L {unitPrice(active.left)}</span>
        <span>R {unitPrice(active.right)}</span>
      </div>
      <div className="pair-plot">
        <svg
          viewBox="0 0 1000 260"
          preserveAspectRatio="none"
          role="img"
          aria-label={
            'Price ratio, ' +
            points.length +
            ' matched bars. Last ' +
            fixed(last.ratio) +
            '. Mean ' +
            fixed(mean)
          }
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect()
            focus(Math.max(0, Math.round(((e.clientX - b.left) / b.width) * (points.length - 1))))
          }}
          onPointerLeave={() => focus(null)}
        >
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((j) => (
            <path stroke="var(--soft)" key={j} d={'M' + 100 * j + ' 0V260'} />
          ))}
          <rect
            y={y(mean + std)}
            height={Math.max(0, y(mean - std) - y(mean + std))}
            width="1000"
            fill="var(--blue)"
            opacity=".055"
          />
          {marks.map((m, k) => (
            <path
              key={k}
              d={'M0 ' + y(m) + 'H1000'}
              stroke={k === 1 ? 'var(--gold)' : 'var(--line)'}
              strokeDasharray="5 4"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {trigger !== null && trigger >= min - pad && trigger <= max + pad && (
            <path d={'M0 ' + y(trigger) + 'H1000'} stroke="var(--up)" strokeDasharray="2 3" />
          )}
          <path
            d={line}
            stroke="var(--blue)"
            strokeWidth="1.7"
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
          {i !== null && (
            <path
              d={'M' + x(Math.min(points.length - 1, i)) + ' 0V260M0 ' + y(active.ratio) + 'H1000'}
              stroke="var(--muted)"
              strokeDasharray="3 4"
            />
          )}
        </svg>
        {marks.map((m, k) =>
          k === 1 || std > 1e-7 ? (
            <span key={k} style={{ top: y(m) / 2.6 + '%' }}>
              {fixed(m)}
            </span>
          ) : null,
        )}
      </div>
      <div className="pair-axis">
        <span>{clock(points[0].time)}</span>
        <span>{clock(last.time)}</span>
      </div>
    </div>
  )
}

export function PairDesk({
  source,
  selected,
  quotes,
  universe,
  onSelect,
  clock,
}: DiscoveryProps & { clock: number }) {
  const [other, choose] = useState(selected === 'SPY' ? 'QQQ' : 'SPY')
  const [interval, period] = useState<Interval>('1d')
  const [length, setLength] = useState(60)
  const [leftQty, setLeft] = useState('10'),
    [rightQty, setRight] = useState('10')
  const [trigger, setTrigger] = useState('')
  const [direction, compare] = useState('above')
  const [open, hold] = useState<PairFill | null>(null)
  const [closed, settle] = useState<{ fill: PairFill; pnl: number }[]>([])
  const options = Array.from(
    new Set([...universe, selected, ...(open ? [open.left, open.right] : [])]),
  ).sort()
  const left = open?.left ?? selected
  const right =
    open?.right ??
    (other === left || !options.includes(other) ? (options.find((s) => s !== left) ?? '') : other)
  const a = useBars(source, left, interval, 'regular')
  const b = useBars(source, right, interval, 'regular', !!right)
  const stats = useMemo(
    () => (a.error || b.error ? null : pairSeries(a.data?.data ?? [], b.data?.data ?? [], length)),
    [a.error, b.error, a.data, b.data, length],
  )
  const ratio = stats?.last.ratio
  const target = Number(trigger) > 0 && Number.isFinite(Number(trigger)) ? Number(trigger) : null
  const hit = !!target && !!ratio && (direction === 'above' ? ratio >= target : ratio <= target)
  const lot: PairLot = {
    left,
    right,
    leftQty: Number(leftQty),
    rightQty: Number(rightQty),
    direction: 1,
  }
  const issue = pairIssue(lot, quotes, clock, source)
  const closing = open
    ? pairFill({ ...open, direction: open.direction === 1 ? -1 : 1 }, quotes, clock, source)
    : null
  const pnl = open && closing ? pairPnl(open, closing) : null
  return (
    <section className="pair-desk" aria-label="Pairs Trader">
      <div className="ws-compact">
        <strong>
          {left} / {right || '—'}
        </strong>
        <select
          aria-label="Pair interval"
          value={interval}
          onChange={(e) => period(e.target.value as Interval)}
        >
          {(['5m', '15m', '1h', '1d', '1w'] as const).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label="Pair lookback"
          value={length}
          onChange={(e) => setLength(Number(e.target.value))}
        >
          {[20, 60, 120, 250].map((n) => (
            <option key={n} value={n}>
              {n} bars
            </option>
          ))}
        </select>
        <span className="paper-badge">PAIR SIMULATION</span>
        <span>
          {source === 'demo' ? 'Demo' : marketName(source)} · {stats?.points.length ?? 0} matched bars
        </span>
      </div>
      <div className="pair-choices">
        {(['Left', 'Right'] as const).map((side, i) => {
          const symbol = i ? right : left
          const q = quotes.get(symbol)
          return (
            <div key={side} className="ws-compact">
              <label>
                {side}{' '}
                <select
                  aria-label={side + ' symbol'}
                  value={symbol}
                  onChange={(e) => (i ? choose(e.target.value) : onSelect(e.target.value))}
                  disabled={!!open}
                >
                  {options.map((s) => (
                    <option key={s} disabled={i === 1 && s === left} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Qty{' '}
                <input
                  aria-label={side + ' quantity'}
                  disabled={!!open}
                  inputMode="numeric"
                  value={i ? rightQty : leftQty}
                  onChange={(e) => {
                    if (/^\d{0,6}$/.test(e.target.value)) (i ? setRight : setLeft)(e.target.value)
                  }}
                />
              </label>
              <span className="positive">Bid {unitPrice(q?.bid)}</span>
              <span className="negative">Ask {unitPrice(q?.ask)}</span>
              {open && (
                <b className={tone(i ? -open.direction : open.direction)}>
                  {(i ? -open.direction : open.direction) > 0 ? 'Long' : 'Short'}
                </b>
              )}
            </div>
          )
        })}
      </div>
      <div className="pair-summary">
        {[
          ['Ratio', ratio],
          ['Mean', stats?.mean],
          ['Z-score', stats?.z],
          ['Correlation', stats?.correlation],
          ['Beta L/R', stats?.beta],
        ].map(([label, value]) => (
          <span key={label}>
            {label} <b>{fixed(value as number | undefined)}</b>
          </span>
        ))}
      </div>
      {stats ? (
        <RatioChart
          key={left + right + interval + length}
          stats={stats}
          trigger={target}
          daily={interval === '1d' || interval === '1w'}
        />
      ) : (
        <p className="ws-progress">
          {a.error?.message ??
            b.error?.message ??
            (a.isLoading || b.isLoading
              ? 'Loading both histories…'
              : 'No matched price history for these instruments.')}
        </p>
      )}
      <div className="ws-compact">
        <label>
          Ratio trigger{' '}
          <select
            value={direction}
            aria-label="Ratio trigger condition"
            onChange={(e) => compare(e.target.value)}
          >
            <option value="above">≥</option>
            <option value="below">≤</option>
          </select>
        </label>
        <input
          aria-label="Trigger ratio"
          type="number"
          step="0.0001"
          value={trigger}
          placeholder={fixed(ratio)}
          onChange={(e) => setTrigger(e.target.value)}
        />
        <b className={hit ? 'positive' : ''}>
          {target && ratio ? (hit ? 'Reached' : 'Watching') : 'Off'}
        </b>
        <span>Visual alert only · latest matched bar</span>
      </div>
      <div className="ws-compact">
        {!open ? (
          <>
            <button disabled={!!issue} onClick={() => hold(pairFill(lot, quotes, clock, source))}>
              Simulate long {left} / short {right}
            </button>
            <button
              disabled={!!issue}
              onClick={() => hold(pairFill({ ...lot, direction: -1 }, quotes, clock, source))}
            >
              Simulate short {left} / long {right}
            </button>
          </>
        ) : (
          <>
            <b>
              Entry {unitPrice(open.leftPrice)} / {unitPrice(open.rightPrice)}
            </b>
            <span className={tone(pnl)}>Exit P/L {money(pnl)}</span>
            <button
              disabled={pnl == null}
              onClick={() => {
                if (pnl !== null) {
                  settle((old) => [{ fill: open, pnl }, ...old].slice(0, 50))
                  hold(null)
                }
              }}
            >
              Close simulated pair
            </button>
            <button onClick={() => hold(null)}>Discard simulation</button>
          </>
        )}
        {issue && <span>{issue}</span>}
      </div>
      {closed.length > 0 && (
        <div className="pair-history">
          {closed.map(({ fill, pnl }, i) => (
            <span key={i}>
              {fill.left} / {fill.right} · {fill.leftQty} × {fill.rightQty} ·{' '}
              <b className={tone(pnl)}>{money(pnl)}</b>
            </span>
          ))}
        </div>
      )}
      <div className="ws-legend">
        Line shows the left close divided by the right close. Shading spans one standard deviation.
        Correlation and beta use matched returns. The separate simulation crosses both spreads and
        excludes fees, slippage, borrow and margin. Leaving resets it.
      </div>
    </section>
  )
}
