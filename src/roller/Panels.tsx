import type { OptionContract, Source } from '../../shared/model.ts'
import { money, tone, unitPrice } from '../lib/format.ts'
import { daysToExpiry } from '../options/payoff.ts'
import { dateLabel, timestamp } from '../options/display.ts'
import { currentSides, type ChainTable, type Offer, type Rules, terms } from './model.ts'
import { ArrowRight, Check, ListFilter, RotateCcw, Save } from 'lucide-react'

export function RulesPanel({
  r,
  change,
  reset,
  save,
  disabled,
}: {
  r: Rules
  change: (patch: Partial<Rules>) => void
  reset: () => void
  save: () => void
  disabled: boolean
}) {
  return (
    <section className="tw-panel roller-rules" aria-label="Rolling strategy">
      <h3>
        Rolling strategy <small>Manual review</small>
      </h3>
      <div className="roller-inputs">
        <label>
          Choose strike
          <select
            value={r.choose}
            onChange={(e) => change({ choose: e.target.value as Rules['choose'] })}
          >
            <option value="offset">Strikes from ATM</option>
            <option value="delta">Call delta</option>
            <option value="strike">Exact strike</option>
          </select>
        </label>
        {r.choose === 'offset' && (
          <label>
            Strike offset
            <input
              type="number"
              min={-100}
              max={100}
              value={r.offset}
              onChange={(e) => change({ offset: e.target.value })}
            />
          </label>
        )}
        {r.choose === 'delta' && (
          <label>
            Target delta · 1–99
            <input
              type="number"
              min={1}
              max={99}
              value={r.delta}
              onChange={(e) => change({ delta: e.target.value })}
            />
          </label>
        )}
        {r.choose === 'strike' && (
          <label>
            Target strike
            <input
              type="number"
              min={0.001}
              step="0.001"
              placeholder="Select or enter"
              value={r.strike}
              onChange={(e) => change({ strike: e.target.value })}
            />
          </label>
        )}
      </div>
      <p className="tw-note">
        {r.choose === 'offset'
          ? 'Zero is closest to the stock midpoint. Positive steps move up, negative steps move down.'
          : r.choose === 'delta'
            ? '50 selects ATM. Below 50 selects an OTM call and above 50 an ITM call by closest available delta.'
            : 'Choose a strike from the comparison or enter its exact listed price.'}
      </p>
      <div className="roller-inputs">
        <label>
          Minimum target DTE
          <input
            type="number"
            min={1}
            max={1095}
            value={r.minimum}
            onChange={(e) => change({ minimum: e.target.value })}
          />
        </label>
        <label>
          Maximum target DTE
          <input
            type="number"
            min={1}
            max={1095}
            value={r.maximum}
            onChange={(e) => change({ maximum: e.target.value })}
          />
        </label>
        <label className="roller-full">
          Start at or below this DTE
          <input
            type="number"
            min={0}
            max={1095}
            value={r.days}
            onChange={(e) => change({ days: e.target.value })}
          />
        </label>
        <label>
          Start time ET
          <input type="time" value={r.from} onChange={(e) => change({ from: e.target.value })} />
        </label>
        <label>
          Cutoff ET
          <input type="time" value={r.until} onChange={(e) => change({ until: e.target.value })} />
        </label>
      </div>
      <p className="tw-note">
        DTE counts calendar days from today. The time window closes at the earlier of your cutoff or the
        regular session close.
      </p>
      <div className="roller-inputs">
        <label className={r.price === 'debit' || r.price === 'credit' ? '' : 'roller-full'}>
          Price rule
          <select value={r.price} onChange={(e) => change({ price: e.target.value as Rules['price'] })}>
            <option value="natural">Current bid / ask</option>
            <option value="midpoint">Midpoint or better</option>
            <option value="credit">Minimum credit</option>
            <option value="debit">Maximum debit</option>
          </select>
        </label>
        {(r.price === 'credit' || r.price === 'debit') && (
          <label>
            USD per share
            <input
              type="number"
              min={0}
              step="0.0001"
              value={r.amount}
              onChange={(e) => change({ amount: e.target.value })}
            />
          </label>
        )}
      </div>
      <div className="roller-buttons">
        <button onClick={reset}>
          <RotateCcw size={13} />
          Defaults
        </button>
        <button onClick={save} disabled={disabled}>
          <Save size={13} />
          Save rules
        </button>
      </div>
      <p className="tw-note">One preset for this tab. Saving rules never schedules a roll.</p>
    </section>
  )
}

const fine = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 5,
})
export function cashflow(total: number) {
  return total === 0 ? 'Even' : fine.format(Math.abs(total)) + (total > 0 ? ' credit' : ' debit')
}
export function delta(c: OptionContract) {
  return typeof c.delta === 'number' && Number.isFinite(c.delta) && c.delta >= 0 && c.delta <= 1
    ? (100 * c.delta).toFixed(1)
    : '—'
}
export function Comparison({
  source,
  table,
  index,
  spot,
  at,
  select,
  expiry,
  view,
}: {
  source: Source
  table: ChainTable
  index: number
  spot: number | null
  at: number
  select: (option: OptionContract) => void
  expiry: string
  view: (expiration: string) => void
}) {
  const { close, calls, target } = table
  const heldFresh = close && currentSides(close, at, source)
  const start = Math.max(0, Math.min(calls.length - 7, index - 3))
  const shown = calls.slice(start, start + 7)
  const rejected = table.ambiguous + table.unsupported
  return (
    <section className="tw-panel roller-compare" aria-label="Call comparison">
      <h3>
        <span>Replacement calls · {dateLabel(target)}</span>
        <small>{daysToExpiry(target, at)} DTE</small>
        <label>
          All strikes
          <select
            value={calls[index]?.symbol ?? ''}
            onChange={(e) => {
              const call = calls.find((c) => c.symbol === e.target.value)
              if (call) select(call)
            }}
          >
            <option value="" disabled>
              Select call
            </option>
            {calls.map((c) => (
              <option key={c.symbol} value={c.symbol}>
                {c.strike}
              </option>
            ))}
          </select>
        </label>
      </h3>
      <div className="roller-current">
        <button onClick={() => view(expiry)}>Held · {dateLabel(expiry)}</button>
        <span>
          Buy back at ask <strong>{!close ? '—' : heldFresh ? unitPrice(close.ask) : 'Stale'}</strong>
        </span>
        <span>
          Stock midpoint <strong>{unitPrice(spot)}</strong>
        </span>
        <button onClick={() => view(target)}>Open new chain</button>
      </div>
      <div className="tw-scroll">
        <table className="tw-table" aria-label="Replacement calls">
          <thead>
            <tr>
              <th>Strike</th>
              <th>Delta ×100</th>
              <th>Bid</th>
              <th>Ask</th>
              <th>Net at bid / ask</th>
              <th>Midpoint</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((c) => {
              const fresh = currentSides(c, at, source)
              const price = heldFresh && fresh ? terms(close, c) : null
              const chosen = table.calls[index] === c
              return (
                <tr key={c.symbol} data-selected={chosen}>
                  <td>
                    <button
                      aria-label={'Use ' + c.strike + ' call'}
                      aria-pressed={chosen}
                      onClick={() => select(c)}
                    >
                      {chosen ? <Check size={13} /> : null}
                      {c.strike}
                    </button>
                  </td>
                  <td>{delta(c)}</td>
                  <td title={timestamp(c.bidTime)}>{fresh ? unitPrice(c.bid) : 'Stale'}</td>
                  <td title={timestamp(c.askTime)}>{fresh ? unitPrice(c.ask) : 'Stale'}</td>
                  <td className={tone(price?.natural)}>{price ? cashflow(price.natural) : '—'}</td>
                  <td>{price ? cashflow(price.midpoint) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!shown.length && <p className="tw-note">No comparable standard calls at this expiration.</p>}
      <p className="tw-note">
        <ListFilter size={12} /> {shown.length} of {calls.length} calls · USD per share. Select a strike
        to switch to its exact price.{' '}
        {rejected ? rejected + ' ambiguous or nonstandard series excluded.' : ''}
      </p>
    </section>
  )
}
export function ReviewDetails({ offer: o }: { offer: Offer }) {
  const qty = o.opening.quantity
  return (
    <div className="roller-details">
      <div className="roller-legs">
        <div>
          <strong className="positive">Buy to close · {qty}</strong>
          <b>
            {o.lot.underlying} {dateLabel(o.lot.expiry)} {o.current.strike} C
          </b>
          <span>
            Ask {unitPrice(o.current.ask)} · {money(o.closeCost)} debit
          </span>
          <small>{timestamp(o.current.askTime)}</small>
        </div>
        <ArrowRight size={17} aria-hidden />
        <div>
          <strong className="negative">Sell to open · {qty}</strong>
          <b>
            {o.lot.underlying} {dateLabel(o.next.expiration)} {o.next.strike} C
          </b>
          <span>
            Bid {unitPrice(o.next.bid)} · {money(o.openCredit)} credit
          </span>
          <small>{timestamp(o.next.bidTime)}</small>
        </div>
      </div>
      <div className="roller-stats">
        <div>
          <span>Price threshold / sh</span>
          <b>{cashflow(o.limit)}</b>
        </div>
        <div>
          <span>Roll cash flow</span>
          <b className={tone(o.total)}>{cashflow(o.total)}</b>
        </div>
        <div>
          <span>Closing P/L</span>
          <b className={tone(o.realized)}>{money(o.realized)}</b>
        </div>
        <div>
          <span>Share coverage</span>
          <b>
            {qty} × 100 = {o.shares}
          </b>
        </div>
      </div>
      <p className="tw-note">
        Roll cash flow includes the new premium. Closing P/L uses the original call’s entry premium. The
        replacement can cap upside and can be assigned early. This simulation excludes fees, slippage and
        assignment.
      </p>
    </div>
  )
}
