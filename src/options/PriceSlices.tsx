import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import {
  expiryPnl,
  scenarioGreeks,
  scenarioPnl,
  type Leg,
  type Scenario,
  type Shares,
} from './payoff.ts'
import { decimal, money, price } from './display.ts'
import { sliceTargets } from './sliceTargets.ts'
import type { ZeroInterval } from './payoff.ts'

const units = {
  delta: 'Estimated change in value for a $1 move',
  gamma: 'Change in delta per $1 move',
  theta: 'Change in value per calendar day of decay',
  vega: 'Change in value per percentage point of IV',
}
function pnl(amount: number | null) {
  const tone = amount === null || Math.abs(amount) < 0.005 ? '' : amount > 0 ? 'op-up' : 'op-down'
  return <span className={tone}>{amount === null ? '—' : money(amount)}</span>
}

export function PriceSlices({
  legs,
  shares,
  zeros,
  spot,
  scenario,
  date,
  compact,
}: {
  legs: Leg[]
  shares: Shares | null
  zeros: ZeroInterval[]
  spot: number
  scenario: Scenario
  date: string
  compact: boolean
}) {
  const [step, setStep] = useState('2.5')
  const [custom, setCustom] = useState('')
  const [open, setOpen] = useState(!compact)
  const greeks = scenarioGreeks(legs, spot, scenario, shares)
  const { rows, note } = sliceTargets(spot, step, custom, zeros)
  return (
    <div className="op-slices">
      <div className="op-slices-title">
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />} Price slices &amp; Greeks
        </button>
        {open && (
          <select
            aria-label="Price slice interval"
            value={step}
            onChange={(e) => setStep(e.target.value)}
          >
            {[0.5, 1, 2.5, 5, 10].map((s) => (
              <option value={s} key={s}>
                {s}% steps
              </option>
            ))}
            <option value="breaks">Breakevens</option>
            <option value="custom">Custom price</option>
          </select>
        )}
      </div>
      {open && (
        <>
          {step === 'custom' && (
            <label className="op-slice-field">
              Scenario price
              <input
                aria-label="Custom slice price"
                inputMode="decimal"
                autoComplete="off"
                aria-invalid={!!note && !!custom}
                placeholder={price(spot)}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
              />
            </label>
          )}
          {note && <p role="status">{note}</p>}
          <table aria-label="Estimated position P/L by underlying price">
            <thead>
              <tr>
                <th>Move</th>
                <th>Price</th>
                <th>Model · {date}</th>
                <th>Expiry</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ target, label }) => {
                return (
                  <tr key={label + target} className={target === spot ? 'op-slices-spot' : ''}>
                    <th scope="row">{label}</th>
                    <td title={String(target)}>
                      {(step === 'custom' || step === 'breaks') &&
                      Math.abs(target - Number(price(target))) > 1e-7
                        ? target.toFixed(4)
                        : price(target)}
                    </td>
                    <td>{pnl(scenarioPnl(legs, target, scenario, shares))}</td>
                    <td>{pnl(expiryPnl(legs, target, shares))}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="op-greek-header">Modeled position at spot · {date}</div>
          {greeks ? (
            <dl>
              {(Object.keys(units) as Array<keyof typeof units>).map((g) => (
                <div title={units[g]} key={g}>
                  <dt>{g}</dt>
                  <dd>
                    {g === 'theta' || g === 'vega'
                      ? money(greeks[g])
                      : decimal(greeks[g], g === 'gamma' ? 3 : 2)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p>Greeks require time remaining and positive volatility on each leg.</p>
          )}
        </>
      )}
    </div>
  )
}
