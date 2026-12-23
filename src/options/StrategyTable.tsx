import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDownUp } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import type { SeriesRow } from './chain.ts'
import { breakevens, dash, decimal, money, price, strikeText, timestamp } from './display.ts'
import { moveFocus } from './OptionTable.tsx'
import type { Leg } from './payoff.ts'
import {
  reviewState,
  strategies,
  strategyAt,
  type Candidate,
  type Plan,
  type Strategy,
} from './strategyChain.ts'

export function StrategyControls({
  plan,
  setPlan,
}: {
  plan: Plan | null
  setPlan: (plan: Plan | null) => void
}) {
  return (
    <>
      <select
        className="oc-strategy"
        aria-label="Chain strategy"
        title={plan?.name ?? 'Single contracts'}
        value={plan?.name ?? 'Single'}
        onChange={(e) =>
          setPlan(
            e.target.value === 'Single'
              ? null
              : { name: e.target.value as Strategy, steps: 1, reverse: false },
          )
        }
      >
        <option>Single</option>
        <optgroup label="Spreads">
          {strategies.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </optgroup>
      </select>
      {plan && (
        <>
          {plan.name !== 'Straddle' && (
            <select
              className="oc-spacing"
              aria-label="Listed strike spacing"
              title="Spacing in listed strikes"
              value={plan.steps}
              onChange={(e) => setPlan({ ...plan, steps: +e.target.value })}
            >
              {Array.from({ length: 10 }, (_, i) => (
                <option value={i + 1} key={i}>
                  {i + 1} {i ? 'steps' : 'step'}
                </option>
              ))}
            </select>
          )}
          <button
            className={'oc-reverse' + (plan.reverse ? ' op-active' : '')}
            aria-label="Reverse strategy"
            aria-pressed={plan.reverse}
            title="Reverse all legs and use the opposite quote sides"
            onClick={() => setPlan({ ...plan, reverse: !plan.reverse })}
          >
            <ArrowDownUp size={14} />
            <span>Reverse</span>
          </button>
        </>
      )}
    </>
  )
}

const cost = (n: number) => (Math.abs(n) < 1e-7 ? '$0' : money(Math.abs(n)) + (n > 0 ? ' DR' : ' CR'))
function legLabel(leg: Leg) {
  return (
    (leg.side === 'buy' ? '+' : '−') +
    (leg.quantity > 1 ? leg.quantity + '×' : '') +
    strikeText(leg.strike) +
    (leg.type === 'call' ? 'C' : 'P')
  )
}

type Props = {
  rows: SeriesRow[]
  shown: SeriesRow[]
  plan: Plan
  atm: number | null
  asOf: number
  symbol: string
  centerRequest: number
  canStage: boolean
  replacing: boolean
  replacingShares: boolean
  onStage: (legs: Leg[]) => void
  compact: boolean
}
export function StrategyTable({
  rows,
  shown,
  plan,
  atm,
  asOf,
  centerRequest,
  canStage,
  replacing,
  replacingShares,
  onStage,
  compact,
  symbol,
}: Props) {
  const [review, setReview] = useState<Candidate | null>(null)
  const [quotedOnly, setQuotedOnly] = useState(false)
  const table = useRef<HTMLDivElement>(null)
  const first = rows.indexOf(shown[0])
  const candidates = useMemo(
    () => Array.from({ length: shown.length }, (_, i) => strategyAt(rows, i + first, plan, asOf)),
    [rows, shown.length, first, plan, asOf],
  )
  const complete = candidates.filter(Boolean).length
  const current = review ? candidates.find((c) => c?.anchor === review.anchor) : null
  const status = review && canStage ? reviewState(review, current) : 'unavailable'
  useLayoutEffect(() => {
    const host = table.current
    const row = host?.querySelector<HTMLTableRowElement>('.op-atm')
    if (row && host)
      host.scrollTop =
        row.offsetTop -
        (host.clientHeight - row.offsetHeight - (host.querySelector('thead')?.offsetHeight ?? 0)) / 2
  }, [centerRequest, compact, shown.length, plan, replacing, quotedOnly])
  return (
    <div className="op-table-wrap oc-strategy-wrap" ref={table}>
      <table className="op-chain-table oc-spreads" aria-label="Strategy chain" onKeyDown={moveFocus}>
        <thead>
          <tr>
            <th scope="col" className="op-strike-cell">
              Anchor
            </th>
            <th scope="col" className="oc-signed">
              {plan.reverse ? 'Reverse ' : ''}
              {plan.name}
              <label className="oc-quoted">
                <input
                  type="checkbox"
                  checked={quotedOnly}
                  onChange={(e) => setQuotedOnly(e.target.checked)}
                />{' '}
                Quoted only ({complete})
              </label>
            </th>
            <th scope="col" title="Total net debit or credit for one strategy, before fees">
              Net cost
            </th>
            <th scope="col" className="oc-full" title="Position delta from reported Greeks">
              Delta
            </th>
            <th scope="col" className="oc-wide">
              Max profit
            </th>
            <th scope="col" className="oc-wide">
              Max loss
            </th>
            <th scope="col" className="oc-full">
              Breakeven
            </th>
          </tr>
        </thead>
        <tbody>
          {quotedOnly && !complete && (
            <tr>
              <td colSpan={7} className="oc-signed">
                No complete quotes. Try another spacing or expiration.
              </td>
            </tr>
          )}
          {shown.map((row, i) => {
            const c = candidates[i]
            if (quotedOnly && !c) return null
            const old = c?.legs.some((l) => l.quotedAt !== null && asOf - l.quotedAt > 900)
            return (
              <tr
                key={row.strike}
                className={row.strike === atm ? 'op-atm' : ''}
                data-strike={row.strike}
              >
                <th scope="row" className="op-strike-cell">
                  {strikeText(row.strike)}
                </th>
                {c ? (
                  <>
                    <td className="oc-signed">
                      {c.legs.map((l) => (
                        <span
                          key={l.symbol}
                          title={l.symbol}
                          className={l.side === 'buy' ? 'op-up' : 'op-down'}
                        >
                          {legLabel(l)}
                        </span>
                      ))}
                    </td>
                    <td>
                      <button
                        className={'oc-cost' + (old ? ' op-old' : '')}
                        disabled={!canStage}
                        aria-label={'Review ' + plan.name + ' at ' + strikeText(row.strike)}
                        title={
                          'Review simulated ' +
                          plan.name +
                          ' · ' +
                          cost(c.payoff.outlay) +
                          (old ? ' · Quote over 15 min old' : '')
                        }
                        onClick={() => setReview(c)}
                      >
                        {cost(c.payoff.outlay)}
                      </button>
                    </td>
                    <td className="oc-full">{decimal(c.delta, 1)}</td>
                    <td className="oc-wide">{money(c.payoff.maxGain)}</td>
                    <td className="oc-wide">{money(c.payoff.maxLoss)}</td>
                    <td className="oc-full" title={breakevens(c.payoff.zeros)}>
                      {breakevens(c.payoff.zeros)}
                    </td>
                  </>
                ) : (
                  <td
                    className="oc-signed op-absent"
                    colSpan={6}
                    title="Missing matching contracts, equal wings, multipliers or uncrossed two-sided prices."
                  >
                    {dash} Unavailable
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      {review && (
        <Dialog title={symbol + ' · ' + plan.name + ' review'} close={() => setReview(null)} wide>
          <div className="oc-dialog">
            <div className="oc-summary">
              <strong>
                {review.legs[0].expiration} · {review.legs[0].multiplier}×
              </strong>
              <span>Simulation only · Before fees</span>
            </div>
            <div>
              {review.legs.map((l) => (
                <div className="oc-leg" key={l.symbol}>
                  <b className={l.side === 'buy' ? 'oc-buy' : 'oc-sell'}>
                    {l.side === 'buy' ? 'Buy' : 'Sell'} {l.quantity} × {strikeText(l.strike)} {l.type}
                  </b>
                  <b>
                    {l.side === 'buy' ? 'Ask' : 'Bid'} {price(l.price)}
                  </b>
                  <span>{l.symbol}</span>
                  <span className={l.quotedAt === null || asOf - l.quotedAt > 900 ? 'oc-caution' : ''}>
                    {timestamp(l.quotedAt)}
                    {l.quotedAt !== null && asOf - l.quotedAt > 900 ? ' · Over 15 min old' : ''}
                  </span>
                </div>
              ))}
            </div>
            <div className="oc-summary">
              <span>
                Net cost <b>{cost(review.payoff.outlay)}</b>
              </span>
              <span>
                Max profit <b>{money(review.payoff.maxGain)}</b>
              </span>
              <span>
                Max loss <b>{money(review.payoff.maxLoss)}</b>
              </span>
              <span>
                Breakeven at expiry <b>{breakevens(review.payoff.zeros)}</b>
              </span>
            </div>
            {replacing && (
              <p className="oc-caution">
                This will replace the current simulated legs for this expiration.
                {replacingShares && ' This also removes simulated shares.'}
              </p>
            )}
            {status !== 'ready' && (
              <p role="alert">
                {status === 'changed'
                  ? 'Quotes changed. Review the new values before staging.'
                  : 'The original contracts are no longer available at these terms. Return to the chain.'}
              </p>
            )}
            <div className="oc-actions">
              <button onClick={() => setReview(null)}>Cancel</button>
              {status === 'changed' && current ? (
                <button className="action" onClick={() => setReview(current)}>
                  Review latest quotes
                </button>
              ) : (
                <button
                  className="action"
                  disabled={status !== 'ready'}
                  onClick={() => {
                    if (status === 'ready' && current) {
                      onStage(current.legs.map(({ expiration: _, ...leg }) => leg))
                      setReview(null)
                    }
                  }}
                >
                  {replacing ? 'Replace simulation' : 'Use in risk profile'}
                </button>
              )}
            </div>
          </div>
        </Dialog>
      )}
    </div>
  )
}
