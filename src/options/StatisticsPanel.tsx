import { useMemo, useState } from 'react'
import type { Source } from '../../shared/model.ts'
import { indices } from '../../shared/symbols.ts'
import { useBars } from '../lib/data.ts'
import type { SeriesRow } from './chain.ts'
import { dateLabel, decimal, ivText, strikeText, timestamp } from './display.ts'
import { activity, deltaBands, historyStatistics, hvPeriods, type HVPeriod } from './statistics.ts'
import './statistics.css'

type Metrics = ReturnType<typeof activity>
type History = NonNullable<ReturnType<typeof historyStatistics>>
const count = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('en-US'))
const percent = (n: number | null) => (n === null ? '—' : decimal(n * 100, 1) + '%')
const bySide = ['calls', 'puts', 'all'] as const
const fields = ['Contracts', 'Volume', 'Vol. reported', 'Share of vol.', 'Open interest', 'OI reported']
const display = (row: Metrics['all'], sum: number | null) => [
  count(row.count),
  count(row.volume.total),
  count(row.volume.reported) + ' / ' + count(row.count),
  percent(sum && row.volume.total !== null ? row.volume.total / sum : null),
  count(row.interest.total),
  count(row.interest.reported) + ' / ' + count(row.count),
]
function VolumeTable({ stats, delta = false }: { stats: Metrics; delta?: boolean }) {
  const columns = bySide.map((key) =>
    delta ? stats[key].buckets.map(count) : display(stats[key], stats.all.volume.total),
  )
  return (
    <div
      className="oa-grid os-grid"
      role="region"
      aria-label={delta ? 'Delta bands' : 'Volume breakdown'}
      tabIndex={0}
    >
      <table
        aria-label={
          delta ? 'Reported volume by current delta' : 'Selected expiration volume and open interest'
        }
      >
        <thead>
          <tr>
            <th scope="col">{delta ? 'Current |Δ|' : 'Series'}</th>
            <th scope="col" className="oa-call">
              Calls
            </th>
            <th scope="col" className="oa-put">
              Puts
            </th>
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {(delta ? deltaBands : fields).map((title, i) => (
            <tr key={title}>
              <th scope="row">{title}</th>
              {bySide.map((key, j) => {
                const n = stats[key].buckets[i]
                const sum = stats[key].volume.total
                return (
                  <td key={key}>
                    {delta && n !== null && sum !== null && sum > 0 && (
                      <i
                        aria-hidden="true"
                        className={'os-fill os-' + key}
                        style={{ width: (n * 100) / sum + '%' }}
                      />
                    )}
                    {columns[j][i]}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Timeline({ data }: { data: History }) {
  const [inspect, move] = useState<number | null>(null)
  const { points, seen } = data
  if (seen < 2) return null
  const index = Math.min(inspect ?? points.length - 1, points.length - 1)
  const current = points[index]
  const values = points.flatMap((p) => (p.value === null ? [] : [p.value]))
  const low = Math.min(...values),
    high = Math.max(...values)
  const x = (i: number) => (i * 420) / (points.length - 1)
  const y = (v: number) => (high === low ? 34 : 63 - ((v - low) * 58) / (high - low))
  const curve = points
    .map((p, i) =>
      p.value === null ? '' : (points[i - 1]?.value == null ? 'M' : 'L') + x(i) + ',' + y(p.value),
    )
    .join(' ')
  const label =
    dateLabel(current.date) + ' · ' + (current.value === null ? 'Unavailable' : percent(current.value))
  return (
    <div className="os-history">
      <div>
        <span>
          {seen} / {points.length} sessions
        </span>
        <strong>{label}</strong>
      </div>
      <div className="os-chart">
        <svg viewBox="0 0 420 68" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 5 H420 M0 34 H420 M0 63 H420" />
          <path className="os-curve" d={curve} />
          <path className="os-marker" d={'M' + x(index) + ' 0V68'} />
          {current.value !== null && <circle cx={x(index)} cy={y(current.value)} r={3} />}
        </svg>
        <input
          type="range"
          min="0"
          max={points.length - 1}
          value={index}
          aria-label="Inspect historical volatility"
          aria-valuetext={label}
          onChange={(e) => move(+e.target.value)}
        />
      </div>
      <div>
        <span>{dateLabel(points[0].date)}</span>
        <span>{dateLabel(points.at(-1)!.date)}</span>
      </div>
    </div>
  )
}

function Volatility({
  symbol,
  source,
  asOf,
  iv,
}: {
  symbol: string
  source: Source
  asOf: number
  iv: number | null
}) {
  const [period, choose] = useState<HVPeriod>(30)
  const data = useBars(source, symbol, '1d', 'regular', true, 180_000)
  const history = useMemo(
    () =>
      data.data && !data.error ? historyStatistics(data.data.data, asOf, data.data.at, period) : null,
    [data.data, data.error, asOf, period],
  )
  const gap = iv !== null && history?.hv != null ? (iv - history.hv) * 100 : null
  const rows = [
    ['Historical volatility', percent(history?.hv ?? null)],
    ['ATM IV minus HV', gap === null ? '—' : (gap > 0 ? '+' : '') + decimal(gap, 2) + ' pts'],
    ['52-week low', percent(history?.low ?? null)],
    ['52-week high', percent(history?.high ?? null)],
    ['HV range rank', percent(history?.rank ?? null)],
  ]
  return (
    <section className="os-block" aria-label="Historical volatility">
      <header>
        <h3>Volatility</h3>
        <select
          value={period}
          aria-label="HV lookback"
          onChange={(e) => choose(+e.target.value as HVPeriod)}
        >
          {hvPeriods.map((n) => (
            <option key={n} value={n}>
              {n} sessions
            </option>
          ))}
        </select>
      </header>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {data.isLoading ? (
        <p className="oa-note" role="status">
          Loading closing prices…
        </p>
      ) : !history ? (
        <p className="oa-note" role="status">
          Daily history unavailable. The selected option chain is still shown.
        </p>
      ) : (
        <>
          <Timeline data={history} key={period} />
          <p className="oa-note">
            Through {dateLabel(history.through)}. HV uses {period} consecutive close-to-close log
            returns, annualized over 252 sessions.{' '}
            {history.low === null
              ? 'Incomplete history. The 52-week range needs every session.'
              : history.high === history.low
                ? 'The range is flat.'
                : 'Rank shows the current HV between its low and high.'}
          </p>
          {!indices.has(symbol) && (
            <>
              <header>
                <h3>Stock volume</h3>
                <strong>{history.relative === null ? '—' : decimal(history.relative, 2) + '×'}</strong>
              </header>
              <p className="oa-note">
                {dateLabel(history.volumeDate)}
                {history.intraday ? ' · In progress' : ''}.{' '}
                {history.relative === null
                  ? 'Requires a reported volume and five consecutive prior sessions with a positive average.'
                  : count(history.volume) +
                    ' shares vs. ' +
                    count(history.mean) +
                    ' average over the five previous full sessions.'}
              </p>
            </>
          )}
        </>
      )}
    </section>
  )
}

type Props = {
  rows: SeriesRow[]
  symbol: string
  expiration: string
  source?: Source
  asOf: number
  readAt?: number
  iv: number | null
  atm: number | null
  excluded: number
}
export default function StatisticsPanel({
  rows,
  symbol,
  expiration,
  source,
  asOf,
  readAt,
  iv,
  atm,
  excluded,
}: Props) {
  const stats = useMemo(() => activity(rows), [rows])
  const { volume, interest, count: total } = stats.all
  const near = rows.find((r) => r.strike === atm)
  const complete = volume.reported === total && interest.reported === total && !excluded
  return (
    <section className="os-summary" aria-label="Today's options statistics">
      <header className="oa-tools">
        <b>Today’s options statistics</b>
        <span>
          {symbol} · {dateLabel(expiration)} only
        </span>
        <span className="oa-space" />
        <span>
          {source === 'demo' ? 'Simulated' : 'Chain read'} ·{' '}
          {readAt ? timestamp(readAt) : 'Time unavailable'}
        </span>
      </header>
      <div className="os-sides">
        {source && <Volatility source={source} symbol={symbol} asOf={asOf} iv={iv} />}
        <section className="os-block" aria-label="Selected expiration statistics">
          <header>
            <h3>Calls and puts</h3>
            <span className={!complete ? 'oa-hot' : ''}>
              {complete ? 'Reported' : 'Partial'} · {count(volume.reported)} / {count(total)} volumes
            </span>
          </header>
          <VolumeTable stats={stats} />
          <p className="oa-note">
            All loaded strikes for this date. Totals and ratios use reported values only.{' '}
            {excluded > 0 && count(excluded) + ' ambiguous strike sides excluded.'}
          </p>
          <header>
            <h3>Volume by absolute delta</h3>
          </header>
          <VolumeTable stats={stats} delta />
          <p className="oa-note">
            Volume uses the snapshot delta of each contract. Trade-time delta and bid or ask
            classifications require individual trades.
          </p>
        </section>
      </div>
      <details>
        <summary>ATM inputs and data coverage</summary>
        <p className="oa-note">
          ATM IV averages available positive IVs at the strike nearest the current underlying.{' '}
          {near
            ? 'Strike ' +
              strikeText(near.strike) +
              ' · Call ' +
              ivText(near.call?.iv) +
              ' · Put ' +
              ivText(near.put?.iv) +
              '.'
            : 'No matching strike.'}{' '}
          The chain read clock can differ from individual trade and quote times. The feed can be delayed.
        </p>
        <p className="oa-note">
          A single expiration cannot establish the all-expiry Sizzle Index, trade-side totals or a
          52-week IV rank. Those need comparable historical option observations.
        </p>
      </details>
    </section>
  )
}
