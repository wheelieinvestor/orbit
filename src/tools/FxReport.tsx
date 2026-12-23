import { useState } from 'react'
import { Dialog } from '../components/Core.tsx'
import { tone } from '../lib/format.ts'
import type { Sim, Tape } from './replay.ts'
import { fxAmount, fxCsv, fxReport, reportTypes, utcDay, type ReportType } from './fxReport.ts'
import { replayNumber } from './replayPrices.ts'

export function FxReport({ tape, sim, close }: { tape: Tape; sim: Sim; close: () => void }) {
  const first = utcDay(tape.ticks[0].time)
  const current = utcDay(tape.ticks[sim.cursor].time)
  const [start, from] = useState(first)
  const [end, through] = useState(current)
  const [type, change] = useState<ReportType>('Fill detail')
  const [failed, fail] = useState(false)
  const report = fxReport(tape, sim, start, end)
  const amount = (n: number) => fxAmount(n, report.unit === 'USD')
  const detail = type === 'Fill detail'
  const columns = detail
    ? [
        'UTC date and time',
        'Side',
        'Units',
        'Price',
        'Realized P/L',
        'Closed units',
        'Position after',
        'Reason',
        'Fill #',
      ]
    : [
        'UTC date',
        'Fills',
        'Bought',
        'Sold',
        'Realized P/L',
        'Closed units',
        'End position',
        'Range P/L',
      ]
  const rows = detail
    ? report.fills.map((f) => [
        new Date(f.time).toISOString().replace('T', ' ').slice(0, -1),
        f.qty > 0 ? 'Buy' : 'Sell',
        Math.abs(f.qty),
        replayNumber(f.price),
        amount(f.realized),
        f.closedUnits,
        f.positionAfter,
        f.reason,
        f.number,
      ])
    : report.days.map((d) => [
        d.day,
        d.count,
        d.bought,
        d.sold,
        amount(d.realized),
        d.closed,
        d.position,
        amount(d.running),
      ])
  function download() {
    const csv = fxCsv(report, type)
    if (!csv) return
    fail(false)
    try {
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      try {
        const link = document.createElement('a')
        link.href = url
        link.download =
          'orbit-replay-fx-' + (detail ? 'fills' : 'daily') + '-' + start + '-' + end + '.csv'
        link.click()
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch {
      fail(true)
    }
  }
  return (
    <Dialog title="FX report" wide close={close}>
      <section className="rp-fx tw-page" aria-label="Simulated FX report">
        <div className="tw-actions">
          <strong>{report.instrument}</strong>
          <span>
            {replayNumber(report.multiplier)}× multiplier · P/L in {report.unit}
          </span>
          <span className="tw-badge">
            Simulation · {report.source === 'Synthetic' ? 'Synthetic' : 'Imported, unverified'}
          </span>
        </div>
        <div className="tw-actions rp-filters">
          <label>
            Report type
            <select data-focus value={type} onChange={(e) => change(e.target.value as ReportType)}>
              {reportTypes.map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>
            Start date
            <input type="date" max={current} value={start} onChange={(e) => from(e.target.value)} />
          </label>
          <label>
            End date
            <input type="date" max={current} value={end} onChange={(e) => through(e.target.value)} />
          </label>
          <button
            onClick={() => {
              from(current)
              through(current)
            }}
          >
            Replay day
          </button>
          <button
            onClick={() => {
              from(first)
              through(current)
            }}
          >
            All dates
          </button>
          <button className="tw-primary" disabled={!rows.length} onClick={download}>
            Download CSV
          </button>
        </div>
        <p className="tw-note">
          Inclusive UTC dates · Paused at{' '}
          {new Date(report.asOf).toISOString().replace('T', ' ').replace('Z', ' UTC')}
        </p>
        {failed && (
          <p role="alert" className="tw-error">
            Could not start the CSV download.
          </p>
        )}
        {report.omitted > 0 && (
          <p className="tw-note">
            <strong>
              {report.omitted} earlier {report.omitted === 1 ? 'fill is' : 'fills are'} outside the
              history limit. Totals and CSV include retained fills only.
            </strong>
          </p>
        )}
        {report.error ? (
          <p className="tw-error" role="alert">
            {report.error}
          </p>
        ) : !rows.length ? (
          <p className="tw-note" role="status">
            No simulated FX fills in this range.
          </p>
        ) : (
          <>
            <div className="tw-stats">
              <div>
                <small>Realized P/L</small>
                <span className={tone(report.realized)}>{amount(report.realized)}</span>
              </div>
              <div>
                <small>Fills</small>
                {report.fills.length}
              </div>
              <div>
                <small>Bought units</small>
                {report.bought}
              </div>
              <div>
                <small>Sold units</small>
                {report.sold}
              </div>
              <div>
                <small>Closed units</small>
                {report.closed}
              </div>
            </div>
            <div className="tw-scroll" tabIndex={0} role="region" aria-label="FX report rows">
              <table
                className="tw-table"
                aria-label={detail ? 'Simulated FX fills' : 'Daily realized FX P/L'}
              >
                <thead>
                  <tr>
                    {columns.map((name) => (
                      <th key={name} scope="col">
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => (
                    <tr key={i}>
                      {row.map((value, j) => (
                        <td key={columns[j]} data-label={columns[j]}>
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        <p className="tw-note">
          Closed units use the average entry cost, including positions opened before the selected dates.{' '}
          {detail ? 'Position after is signed.' : 'Range P/L accumulates the selected days.'} Only replay
          fills count. Open P/L, fees, financing and currency conversion are excluded.
        </p>
        <p className="tw-note">
          This local simulation clears on reset, instrument change or leaving the replay. It is separate
          from your account and broker statements.
        </p>
      </section>
    </Dialog>
  )
}
