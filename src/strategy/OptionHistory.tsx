import { marketName } from '../../shared/model.ts'
import { useMemo, useState } from 'react'
import type { Source } from '../../shared/model.ts'
import { useBars } from '../lib/data.ts'
import { money, price, tone } from '../lib/format.ts'
import { formatTime, prepareBars } from '../charts/studies.ts'
import type { Leg } from '../options/payoff.ts'
import { optionDefaults, optionHistory } from './optionModel.ts'
import { maxBars } from './script.ts'
import './strategy.css'

const labels = {
  hold: 'Hold (days)',
  term: 'Term (days)',
  fee: 'Fee ($)',
  slip: 'Slip (¢)',
  iv: 'Annual IV (%)',
}
export function OptionHistory({
  legs,
  symbol,
  spot,
  source,
}: {
  legs: Leg[]
  symbol: string
  spot: number | null
  source: Source
}) {
  const [s, configure] = useState(optionDefaults)
  const q = useBars(source, symbol, '1d', 'regular', legs.length > 0 && !!spot)
  const model = useMemo(() => {
    if (!legs.length) return 'Stage one or more option legs to run this model.'
    if (!spot || spot < 0) return 'Waiting for a valid underlying price.'
    if (q.error) return 'Daily history unavailable.'
    if (!q.data) return 'Loading daily bars…'
    const bars = prepareBars(q.data.data)
    if (source !== 'demo') bars.pop()
    try {
      return optionHistory(bars.slice(-maxBars), legs, spot, s)
    } catch (e) {
      return e instanceof Error ? e.message : 'Unable to price these legs.'
    }
  }, [legs, spot, s, q.data, q.error, source])
  const values = typeof model === 'string' ? [] : [0, ...model.rows.map((r) => r.total)]
  const high = Math.max(0, ...values),
    low = Math.min(0, ...values)
  const y = (n: number) => 5 + (70 * (high - n)) / (high - low || 1)
  return (
    <section className="tw-panel sl-model" aria-label="Historical options simulation">
      <h3>
        Historical simulation · {symbol}
        <small>Modeled option prices</small>
      </h3>
      <p className="tw-note">
        <strong>No historical option quotes.</strong> Uses{' '}
        {source === 'demo' ? 'simulated' : marketName(source)} daily underlying bars. Each leg keeps its
        strike relative to the reference price of {money(spot)}. All legs use the same synthetic term and
        volatility. Staged premiums and quoted IV are ignored.
      </p>
      <div className="tw-actions">
        <select
          aria-label="Option volatility model"
          value={s.iv === null ? 'realized' : 'fixed'}
          onChange={(e) => configure({ ...s, iv: e.target.value === 'realized' ? null : 30 })}
        >
          <option value="realized">Prior 20-day volatility</option>
          <option value="fixed">Fixed volatility</option>
        </select>
        {(Object.keys(labels) as (keyof typeof labels)[]).map((k) =>
          s[k] === null ? null : (
            <label key={k}>
              {labels[k]}
              <input
                type="number"
                min={k === 'term' || k === 'hold' ? 1 : 0}
                step={k === 'term' || k === 'hold' ? 1 : 'any'}
                value={Number.isFinite(s[k]) ? s[k] : ''}
                onChange={(e) => configure({ ...s, [k]: e.target.valueAsNumber })}
              />
            </label>
          ),
        )}
      </div>
      {typeof model === 'string' ? (
        <p className="tw-note" role="status">
          {model}
        </p>
      ) : (
        <>
          <div className="tw-stats">
            {[
              ['Trades', model.rows.length],
              ['Net P/L', money(model.total)],
              ['Mean P/L', money(model.mean)],
              ['Win rate', price(model.winRate) + '%'],
              ['Closed drawdown', money(model.drawdown)],
            ].map(([title, value]) => (
              <div key={title}>
                <small>{title}</small>
                {value}
              </div>
            ))}
          </div>
          <svg
            viewBox="0 0 500 80"
            preserveAspectRatio="none"
            role="img"
            aria-label="Cumulative closed profit and loss"
          >
            <line x1="0" x2="500" y1={y(0)} y2={y(0)} stroke="var(--muted)" strokeDasharray="4 4" />
            <polyline
              fill="none"
              stroke="var(--blue)"
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
              points={values.map((p, i) => (i * 500) / (values.length - 1) + ',' + y(p)).join(' ')}
            />
          </svg>
          <div className="tw-scroll">
            <table className="tw-table">
              <thead>
                <tr>
                  {[
                    'Entry',
                    'Exit',
                    'Open',
                    'Close',
                    'Vol',
                    'Net debit',
                    'Exit value',
                    'Fees',
                    'P/L',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {model.rows
                  .slice()
                  .reverse()
                  .map((t) => (
                    <tr key={t.start}>
                      <td>{formatTime(t.start, false)}</td>
                      <td>{formatTime(t.end, false)}</td>
                      <td>{price(t.entry)}</td>
                      <td>{price(t.close)}</td>
                      <td>{price(t.vol * 100)}%</td>
                      <td>{money(t.debit)}</td>
                      <td>{money(t.mark)}</td>
                      <td>{money(t.fees)}</td>
                      <td className={tone(t.pnl)}>{money(t.pnl)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="tw-note">
            Each batch starts at the open and ends at the close after the selected trading days.
            Non-overlapping, fixed quantities. {model.unused} trailing bars unused.{' '}
            {source !== 'demo' ? 'Newest bar excluded.' : ''}
          </p>
        </>
      )}
      <p className="tw-note">
        European Black–Scholes with 252 sessions per year, zero rates and dividends. Volatility stays
        fixed within each trade. Fees are per contract and slippage is cents per unit on each side. At
        expiry, settlement uses intrinsic value without exit charges. No assignment, capital, margin or
        liquidity checks. {legs.some((l) => l.assumedMultiplier) ? 'Some multipliers are assumed.' : ''}
      </p>
    </section>
  )
}
