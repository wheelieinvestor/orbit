import { useMemo, useState } from 'react'
import {
  comparisonRows,
  dateLabels,
  labels,
  metrics,
  type ComparisonReport,
  type ComparisonMetric,
  type ComparisonKey,
  type Comparison,
  type ComparisonRow,
} from '../../shared/comparison.ts'
import { barBounds, formatValue, reportDates } from './model.ts'
import { timestamp } from '../lib/format.ts'
import { companyOf } from '../discovery/market.ts'
import type { DataResponse } from '../../shared/model.ts'
const explanations: Record<ComparisonReport, string> = {
  ratios:
    'Multiples are reported as calculated. A negative multiple can reflect a negative denominator. Average volume is in shares.',
  interest:
    'Short positions still open at the settlement date, in shares. Days to cover uses average daily volume. Settlement can precede publication.',
  volume:
    'Shares sold short on one trading day. Short / total is short volume divided by total reported volume. This does not measure open positions.',
}
const colors = ['#66baff', '#ffbd50', '#5ed8cb', '#d699ff', '#f28b88']

function Trend({
  dates,
  groups,
  symbols,
  field,
  index,
  change,
}: {
  dates: string[]
  groups: Map<string, Map<string, ComparisonRow>>
  symbols: string[]
  field: ComparisonMetric
  index: number
  change: (n: number) => void
}) {
  const sets = symbols.map((s) => dates.map((date) => groups.get(date)?.get(s)?.values[field[0]]))
  const values = sets.flat().filter((n): n is number => n != null)
  if (!values.length || dates.length < 2) return null
  const lo = Math.min(...values),
    hi = Math.max(...values)
  const x = (i: number) => 6 + (i / (dates.length - 1)) * 548
  const y = (n: number) => (hi === lo ? 47 : 87 - (80 * (n - lo)) / (hi - lo))
  return (
    <div className="cmp-trend">
      <div>
        <span>Low {formatValue(field, lo, true)}</span>
        <span>High {formatValue(field, hi, true)}</span>
      </div>
      <svg
        aria-label="Metric history by report date"
        role="img"
        viewBox="0 0 560 94"
        preserveAspectRatio="none"
        onPointerMove={(e) => {
          if (e.pointerType === 'mouse' && e.buttons === 0) {
            const box = e.currentTarget.getBoundingClientRect()
            change(
              Math.max(
                0,
                Math.min(
                  dates.length - 1,
                  Math.round(
                    ((((e.clientX - box.left) * 560) / box.width - 6) / 548) * (dates.length - 1),
                  ),
                ),
              ),
            )
          }
        }}
      >
        {[7, 47, 87].map((v) => (
          <path key={v} d={'M6 ' + v + ' H554'} stroke="var(--line)" strokeDasharray="3 4" />
        ))}
        <path d={'M' + x(index) + ' 2V92'} stroke="var(--muted)" />
        {sets.map((set, i) => (
          <g key={symbols[i]} stroke={colors[i]}>
            <path
              fill="none"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
              d={set
                .map((v, j) =>
                  v == null ? '' : (j === 0 || set[j - 1] == null ? 'M' : 'L') + x(j) + ' ' + y(v),
                )
                .join(' ')}
            />
            {set.map((v, j) =>
              v == null ? null : (
                <circle key={dates[j]} fill={colors[i]} cx={x(j)} cy={y(v)} r={j === index ? 3 : 1.2} />
              ),
            )}
          </g>
        ))}
      </svg>
      <input
        type="range"
        min="0"
        max={dates.length - 1}
        step="1"
        value={index}
        aria-label="Report date cursor"
        aria-valuetext={dates[index]}
        onChange={(e) => change(+e.target.value)}
      />
      <div>
        <span>{dates[0]}</span>
        <span>Report dates</span>
        <span>{dates.at(-1)}</span>
      </div>
    </div>
  )
}
export function Report({
  response,
  report,
  chart,
}: {
  response: DataResponse<Comparison>
  report: ComparisonReport
  chart: (symbol: string) => void
}) {
  const { data, at } = response
  const { symbols } = data
  const { dates, groups, preferred } = useMemo(() => reportDates(data), [data])
  const [chosen, choose] = useState('')
  const [key, measure] = useState<ComparisonKey>(metrics[report][0][0])
  const date = groups.has(chosen) ? chosen : preferred
  const rows = groups.get(date)
  const field = metrics[report].find((m) => m[0] === key) ?? metrics[report][0]
  const values = symbols.map((s) => rows?.get(s)?.values[field[0]])
  const bars = barBounds(values)
  const index = dates.indexOf(date)
  return (
    <>
      <div className="cmp-state">
        <span>
          {labels[report]} · Checked {timestamp(at)}
        </span>
        {data.from && (
          <span>
            {data.from} to {data.through}
          </span>
        )}
        <span>
          {data.rows.length} observations{data.skipped ? ' · ' + data.skipped + ' excluded' : ''}
        </span>
      </div>
      {data.more && (
        <p className="cmp-warn" role="status">
          First page only, up to {comparisonRows} records. Coverage can be incomplete. Narrow the list to
          check individual tickers.
        </p>
      )}
      {!rows ? (
        <p role="status">No records returned for this selection. Try fewer tickers or another report.</p>
      ) : (
        <>
          <div className="cmp-control">
            <label>
              Chart metric{' '}
              <select value={field[0]} onChange={(e) => measure(e.target.value as ComparisonKey)}>
                {metrics[report].map((m) => (
                  <option key={m[0]} value={m[0]}>
                    {m[1]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {dateLabels[report]}{' '}
              <select value={date} onChange={(e) => choose(e.target.value)}>
                {[...dates].reverse().map((d) => (
                  <option key={d} value={d}>
                    {d} · {groups.get(d)!.size}/{symbols.length}
                  </option>
                ))}
              </select>
            </label>
            {date !== preferred && <button onClick={() => choose('')}>Best coverage</button>}
          </div>
          {rows.size < symbols.length && (
            <p className="cmp-warn" role="status">
              No matching record for {symbols.filter((s) => !rows.has(s)).join(', ')} on {date}.
            </p>
          )}
          <div className="cmp-plots">
            <div className="cmp-bars" role="group" aria-label={field[1] + ' comparison'}>
              {symbols.map((s, i) => {
                const value = values[i]
                return (
                  <div className="cmp-bar" key={s}>
                    <button
                      onClick={() => chart(s)}
                      className="cmp-link"
                      aria-label={'Open ' + s + ' chart'}
                      title={companyOf(s)}
                    >
                      <i style={{ background: colors[i] }} />
                      {s}
                    </button>
                    <div className="cmp-track">
                      <b style={{ left: bars.zero + '%' }} />
                      {value != null && <i style={{ ...bars.rect(value), background: colors[i] }} />}
                    </div>
                    <span title={formatValue(field, value)}>{formatValue(field, value, true)}</span>
                  </div>
                )
              })}
            </div>
            <Trend
              {...{ dates, groups, symbols, index }}
              field={field}
              change={(i) => choose(dates[i])}
            />
          </div>
          <div className="cmp-table" role="region" aria-label="Comparison table" tabIndex={0}>
            <table aria-label={labels[report] + ' by company'}>
              <thead>
                <tr>
                  <th scope="col">{date}</th>
                  {symbols.map((s) => (
                    <th key={s} scope="col">
                      <button
                        className="cmp-link"
                        title={'Chart ' + companyOf(s)}
                        onClick={() => chart(s)}
                      >
                        {s} ↗
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {metrics[report].map((m) => (
                  <tr key={m[0]} data-active={m[0] === field[0] || undefined}>
                    <th scope="row">
                      <button aria-pressed={m[0] === field[0]} onClick={() => measure(m[0])}>
                        {m[1]}
                      </button>
                    </th>
                    {symbols.map((s) => (
                      <td key={s}>{formatValue(m, rows.get(s)?.values[m[0]])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <p>
        {explanations[report]} Missing values stay blank (—). Dates default to the latest day with the
        most companies reporting.
      </p>
    </>
  )
}
