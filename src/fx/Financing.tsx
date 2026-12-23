import { useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { IconButton } from '../components/Core.tsx'
import { useFx } from './session.ts'
import { cash, demoRates, exportRates, fxPrice, units, type Swap } from './model.ts'

const fields = {
  pair: 'Pair',
  close: 'Close',
  long: 'Long / unit',
  longCash: 'Long USD',
  short: 'Short / unit',
  shortCash: 'Short USD',
}
type Key = keyof typeof fields
const columns = Object.keys(fields) as Key[]
function metric(r: Swap, k: Key) {
  return k === 'pair' ? r.pair : Number(k === 'longCash' ? r.long : k === 'shortCash' ? r.short : r[k])
}
const shade = (value: string) => (Number(value) > 0 ? 'fx-up' : Number(value) < 0 ? 'fx-down' : '')
function dayStep(day: string, delta: number) {
  const d = new Date(day + 'T00:00:00Z')
  if (!Number.isFinite(d.getTime())) return ''
  d.setUTCDate(d.getUTCDate() + delta)
  const next = d.toISOString().slice(0, 10)
  return next.startsWith('20') ? next : ''
}
function Menu({ rows }: { rows: Swap[] }) {
  const { state, update } = useFx()
  const [showMore, more] = useState(false)
  const [sort, order] = useState<{ key: Key; asc: boolean }>({ key: 'pair', asc: true })
  const dates = [...new Set(rows.map((r) => r.date))].sort().reverse()
  const day = state.day || dates[0]
  const size = units(state.size)
  const filtered = rows
    .filter((r) => r.date === day && (state.scope === 'All pairs' || state.watch.includes(r.pair)))
    .sort((a, b) => {
      const x = metric(a, sort.key),
        y = metric(b, sort.key)
      return (x < y ? -1 : x > y ? 1 : 0) * (sort.asc ? 1 : -1) || a.pair.localeCompare(b.pair)
    })
  const prev = dayStep(day, -1),
    next = dayStep(day, 1)
  const origin = state.rates ? 'File' : 'Simulation'
  const allDates = dates.includes(day)
  return (
    <>
      <div className="fx-fin-controls">
        <div className="fx-dates">
          <IconButton
            label="Previous financing day"
            disabled={!prev}
            onClick={() => update({ day: prev })}
          >
            <ChevronLeft size={16} />
          </IconButton>
          <input
            aria-label="Financing date"
            type="date"
            value={day}
            min="2000-01-01"
            max="2099-12-31"
            onChange={(e) => {
              if (e.target.validity.valid) update({ day: e.target.value })
            }}
          />
          <IconButton label="Next financing day" disabled={!next} onClick={() => update({ day: next })}>
            <ChevronRight size={16} />
          </IconButton>
        </div>
        <select aria-label="Dates in file" value="" onChange={(e) => update({ day: e.target.value })}>
          <option value="" disabled>
            Dates
          </option>
          {dates.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <label className="fx-list-scope">
          <span>Show</span>
          <select
            aria-label="Show FX pairs"
            value={state.scope}
            onChange={(e) =>
              update({ scope: e.target.value === 'All pairs' ? 'All pairs' : 'FX watchlist' })
            }
          >
            <option>All pairs</option>
            <option>FX watchlist</option>
          </select>
        </label>
        <label className="fx-size">
          <span>Base units</span>
          <input
            type="text"
            inputMode="numeric"
            aria-label="Financing size"
            aria-invalid={!size}
            maxLength={10}
            value={state.size}
            onChange={(e) => update({ size: e.target.value })}
          />
        </label>
        <select aria-label="Unit presets" value="" onChange={(e) => update({ size: e.target.value })}>
          <option value="" disabled>
            Presets
          </option>
          {['1000', '10000', '100000', '1000000'].map((n) => (
            <option key={n} value={n}>
              {Number(n).toLocaleString('en-US')}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="fx-toggle"
          aria-pressed={showMore}
          onClick={() => {
            if (showMore && (sort.key === 'close' || sort.key === 'long' || sort.key === 'short'))
              order({ key: 'pair', asc: true })
            more(!showMore)
          }}
        >
          Unit rates
        </button>
        {size !== null && filtered.length > 0 && (
          <a
            download={'orbit-fx-' + origin.toLowerCase() + '-' + day + '.csv'}
            href={
              'data:text/csv;charset=utf-8,' + encodeURIComponent(exportRates(filtered, size, origin))
            }
          >
            Export table
          </a>
        )}
      </div>
      {!size && (
        <div role="alert" className="fx-issue">
          Enter 1 to 10,000,000 whole base units.
        </div>
      )}
      <p className="fx-explain">
        Daily USD per base unit × units. Negative amounts are charges. Positive amounts are credits. No
        amount is posted.
      </p>
      {!filtered.length ? (
        <p role="status">
          {allDates
            ? 'No pairs in your FX watchlist have a value on this date.'
            : 'No schedule on this date. Select an available date.'}
        </p>
      ) : (
        <div
          className="fx-grid"
          data-extra={showMore || undefined}
          role="region"
          aria-label="Scrollable financing rates"
          tabIndex={0}
        >
          <table aria-label="Financing rates by pair">
            <thead>
              <tr>
                {columns.map((k) => (
                  <th
                    key={k}
                    scope="col"
                    aria-sort={sort.key === k ? (sort.asc ? 'ascending' : 'descending') : 'none'}
                  >
                    <button
                      type="button"
                      onClick={() => order({ key: k, asc: sort.key !== k || !sort.asc })}
                    >
                      {fields[k]} {sort.key === k && (sort.asc ? '↑' : '↓')}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.pair}>
                  <th scope="row">{r.pair}</th>
                  <td>{fxPrice(r.close)}</td>
                  <td>{r.long}</td>
                  <td className={shade(r.long)}>{size ? cash(r.long, size) : '—'}</td>
                  <td>{r.short}</td>
                  <td className={shade(r.short)}>{size ? cash(r.short, size) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
export function Financing() {
  const { state } = useFx()
  return state.rates === null ? null : <Menu rows={state.rates ?? demoRates} />
}
