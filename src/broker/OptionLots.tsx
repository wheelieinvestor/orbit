import { useState } from 'react'
import type { Quote, Source } from '../../shared/model.ts'
import { money, tone, valid } from '../lib/format.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { lotPnl, parseLedger } from '../options/paper.ts'
import { expirationTime, expiryPnl, profile } from '../options/payoff.ts'

// An independent read-only snapshot. Never carry option outlays, marks or
// scenario results into the equity ledger's cash or share reservations.
export function OptionLots({
  source,
  quotes,
  asOf,
}: {
  source: Source
  quotes: ReadonlyMap<string, Quote>
  asOf: number
}) {
  const [lots] = useDeskValue('option-ledger.' + source, parseLedger, true)
  const [filter, show] = useState('all')
  const [move, shock] = useState(0)
  if (!lots.length) return null
  const status = (lot: (typeof lots)[number]) =>
    lot.exit ? 'Closed' : asOf >= expirationTime(lot.expiry) ? 'Expired' : 'Open'
  const shown = lots.filter((l) => filter === 'all' || status(l) === filter)
  return (
    <details className="paper-lots">
      <summary>
        Paper options · {lots.filter((l) => status(l) === 'Open').length} open · {lots.length} total
      </summary>
      <div className="paper-activity">
        <select value={filter} aria-label="Filter option lots" onChange={(e) => show(e.target.value)}>
          <option value="all">All lots</option>
          {['Open', 'Closed', 'Expired'].map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <label>
          At expiry{' '}
          <select value={move} onChange={(e) => shock(Number(e.target.value))}>
            {[-30, -20, -10, -5, 0, 5, 10, 20, 30].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'Last price' : (n > 0 ? '+' : '') + n + '%'}
              </option>
            ))}
          </select>
        </label>
        <span>
          Realized · All closed{' '}
          {money(lots.reduce((p, l) => p + (l.exit ? lotPnl(l, l.exit.net) : 0), 0))}
        </span>
      </div>
      <div className="ledger-scroll">
        <table className="ledger" aria-label="Paper option lots">
          <thead>
            <tr>
              {[
                'Underlying',
                'Expiration',
                'Legs',
                'Entry cost',
                'Max loss',
                'Spot scenario',
                'Expiry P/L',
                'Realized',
                'Status',
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => {
              const q = quotes.get(l.underlying)
              const current = status(l)
              const spot =
                current === 'Open' && q?.symbol === l.underlying && valid(q.last) && q.last > 0
                  ? q.last * (1 + move / 100)
                  : null
              const result = valid(spot) ? expiryPnl(l.legs, spot) : null
              const realized = l.exit ? lotPnl(l, l.exit.net) : null
              const risk = profile(l.legs)
              return (
                <tr key={l.id}>
                  <td>{l.underlying}</td>
                  <td>{l.expiry}</td>
                  <td>
                    {l.legs
                      .map(
                        (x) =>
                          (x.side === 'buy' ? '+' : '−') +
                          x.quantity +
                          ' ' +
                          x.strike +
                          x.type[0].toUpperCase(),
                      )
                      .join(' / ')}
                    {l.legs.some((l) => l.assumedMultiplier) && (
                      <small className="paper-legs">Assumed multiplier</small>
                    )}
                  </td>
                  <td>{money(risk.outlay)}</td>
                  <td>
                    {current !== 'Open'
                      ? '—'
                      : risk.maxLoss === Infinity
                        ? 'Unbounded'
                        : money(risk.maxLoss)}
                  </td>
                  <td>{money(spot)}</td>
                  <td className={tone(result)}>{money(result)}</td>
                  <td className={tone(realized)}>{money(realized)}</td>
                  <td>{current}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!shown.length && <p className="mini-note">No matching option lots.</p>}
      </div>
      <p className="mini-note">
        Separate from stock totals and reset. Expiry P/L uses intrinsic value at the selected move from
        the available underlying mark. Missing marks stay blank. Assumes no early exercise or fees.
        Return to the original ticker and date in Options for closing quotes.
      </p>
    </details>
  )
}
