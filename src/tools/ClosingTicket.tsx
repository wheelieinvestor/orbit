import { useState } from 'react'
import { money, tone, unitPrice } from '../lib/format.ts'
import { planOrder, type Intent, type Order, type Session } from '../replay/book.ts'
import { displayFrame, knownBars, wallTime } from '../replay/tape.ts'
import { cents, exactMoney, proceeds } from './closingMath.ts'

const sizeLabel = new Intl.NumberFormat('en-US', { maximumFractionDigits: 5 })
export const quantityLabel = (quantity: number) => sizeLabel.format(quantity)
const priceLabel = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
export const replayPrice = (price?: number) => (price === undefined ? '—' : priceLabel.format(price))
export const orderType = (order: Order) =>
  order.onClose
    ? order.limit === null
      ? 'MOC'
      : 'LOC ' + unitPrice(order.limit)
    : order.limit === null
      ? 'Market'
      : 'Limit ' + unitPrice(order.limit)

export function Settlement({ order }: { order: Order }) {
  if (order.reason) return <span>{order.reason}</span>
  if (order.settled === undefined) {
    if (order.status === 'Working' && order.closeAt) return <>Close · {wallTime(order.closeAt)} ET</>
    if (order.status === 'Working' && order.dollars !== undefined)
      return (
        <>
          {order.limit === null ? 'Est.' : 'Fixed'} {quantityLabel(order.quantity)} sh
        </>
      )
    return <>—</>
  }
  const difference = order.dollars !== undefined ? cents(order.dollars) - order.settled : 0n
  return (
    <>
      {exactMoney(order.settled)}
      {order.dollars !== undefined && (
        <small>
          {difference < 0n ? 'Over target ' : 'Remaining '}
          {exactMoney(difference < 0n ? -difference : difference)}
        </small>
      )}
    </>
  )
}

function Terms({ plan, latest }: { plan: Order; latest: number }) {
  const qty = quantityLabel(plan.quantity)
  const estimate = plan.limit ?? latest
  if (plan.onClose && plan.closeAt !== undefined && plan.freezeAt !== undefined)
    return (
      <div className="mr-terms">
        <b>
          {orderType(plan)} · {displayFrame(plan.closeAt, false)}
        </b>
        <span>
          Enter before {wallTime(plan.closeAt - 900)} · Cancel before {wallTime(plan.freezeAt)} ET
        </span>
        <span>
          {plan.side === 'Buy' ? 'Reserve' : 'Estimate'} {exactMoney(proceeds(estimate, plan.quantity))}
        </span>
        <small>
          Uses the final bar’s close as an estimate. No auction feed. A missing close expires.
        </small>
      </div>
    )
  if (plan.dollars !== undefined && plan.limit === null)
    return (
      <div className="mr-terms">
        <b>Est. {qty} shares</b>
        <span>
          {plan.side === 'Buy'
            ? 'Reserves ' + money(plan.dollars)
            : 'Reserves up to ' + quantityLabel(plan.reservedShares) + ' available shares'}
        </span>
        <small>
          Size updates at the next open. Rounds down to {plan.side === 'Buy' ? 'four' : 'five'} decimals.
          No partial fills.
        </small>
      </div>
    )
  if (plan.dollars !== undefined)
    return (
      <div className="mr-terms">
        <b>
          {qty} whole {plan.quantity === 1 ? 'share' : 'shares'} ·{' '}
          {exactMoney(proceeds(estimate, plan.quantity))} at limit
        </b>
        <small>Rounded once at your limit. Actual dollars may differ from the target.</small>
      </div>
    )
  return (
    <p>
      {plan.limit === null ? 'Estimate' : 'Limit value'} {exactMoney(proceeds(estimate, plan.quantity))}
      <br />
      Eligible from the next {plan.symbol} bar.
    </p>
  )
}

function decimal(value: string, places: number) {
  const text = value.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) || (text.split('.')[1]?.length ?? 0) > places) return NaN
  return Number(text)
}

export function ReplayTicket({
  session,
  symbol,
  review,
  stage,
  submit,
  locked,
}: {
  session: Session
  symbol: string
  review: Intent | null
  stage: (draft: Intent | null) => void
  submit: (draft: Intent) => void
  locked: boolean
}) {
  const [side, setSide] = useState<Intent['side']>('Buy')
  const [quantity, size] = useState('1')
  const [mode, choose] = useState('Shares')
  const [dollars, target] = useState('50.00')
  const [kind, setKind] = useState('Market')
  const [limit, setLimit] = useState('')
  const onClose = kind === 'MOC' || kind === 'LOC'
  const withLimit = kind === 'Limit' || kind === 'LOC'
  const byDollar = mode === 'Dollars'
  const all = mode === 'All available'
  const draft: Intent = review ?? {
    symbol,
    side,
    onClose,
    limit: withLimit ? decimal(limit, 4) : null,
    ...(byDollar
      ? { dollars: decimal(dollars, 2) }
      : all
        ? { sellAll: true }
        : { quantity: decimal(quantity, 0) }),
  }
  const plan = planOrder(session, draft)
  const latest = knownBars(session.tape, symbol, session.at, 1)[0]?.close
  const held = session.book.holdings.get(symbol)
  const pnl = held && latest ? (latest - held.average) * held.quantity : 0
  return (
    <section className="mr-ticket">
      <h3>
        Replay ticket <small>Long only</small>
      </h3>
      <div>
        <b>
          {symbol} · {quantityLabel(held?.quantity ?? 0)} sh {held ? '@ ' + unitPrice(held.average) : ''}
        </b>
        {held && <span className={tone(pnl)}>Open P/L {money(pnl)}</span>}
        {review ? (
          <div className="mr-confirm" role="group" aria-label="Review replay instruction">
            {typeof plan === 'string' ? (
              <p role="alert">{plan}</p>
            ) : (
              <>
                <strong>
                  {plan.side}{' '}
                  {plan.dollars !== undefined
                    ? money(plan.dollars)
                    : quantityLabel(plan.quantity) + ' sh'}{' '}
                  · {plan.symbol}
                </strong>
                {!plan.onClose && (
                  <span>
                    {orderType(plan)} {plan.limit === null ? '· next open' : ''}
                  </span>
                )}
                <Terms plan={plan} latest={latest!} />
                <small>Simulation only. No broker order.</small>
                <button className="mr-accent" disabled={locked} onClick={() => submit(review)}>
                  Confirm replay {review.side.toLowerCase()}
                </button>
              </>
            )}
            <button onClick={() => stage(null)}>Edit ticket</button>
          </div>
        ) : (
          <>
            <div className="mr-sides">
              {(['Buy', 'Sell'] as const).map((s) => (
                <button
                  key={s}
                  aria-pressed={side === s}
                  onClick={() => {
                    if (s === 'Buy' && all) choose('Shares')
                    setSide(s)
                  }}
                  disabled={locked}
                >
                  {s}
                </button>
              ))}
            </div>
            <label>
              Order
              <select
                aria-label="Replay order type"
                value={kind}
                disabled={locked}
                onChange={(e) => setKind(e.target.value)}
              >
                <option>Market</option>
                <option disabled={all}>Limit</option>
                <option value="MOC" disabled={mode !== 'Shares'}>
                  MOC
                </option>
                <option value="LOC" disabled={mode !== 'Shares'}>
                  LOC
                </option>
              </select>
            </label>
            {onClose && (
              <span className="mr-closing">
                {kind === 'MOC' ? 'Market on close' : 'Limit on close'} · Same session
              </span>
            )}
            <label>
              Size in
              <select
                aria-label="Replay size in"
                value={mode}
                disabled={locked || onClose}
                onChange={(e) => choose(e.target.value)}
              >
                <option>Shares</option>
                <option>Dollars</option>
                {side === 'Sell' && kind === 'Market' && <option>All available</option>}
              </select>
            </label>
            {byDollar ? (
              <label>
                Target $
                <input
                  aria-label="Replay dollars"
                  inputMode="decimal"
                  autoComplete="off"
                  maxLength={14}
                  value={dollars}
                  disabled={locked}
                  onChange={(e) => target(e.target.value)}
                />
              </label>
            ) : all ? (
              <small>Sell every unreserved share in this replay, including fractions.</small>
            ) : (
              <label>
                Shares
                <input
                  aria-label="Replay shares"
                  type="number"
                  min={1}
                  step={1}
                  max={1000000}
                  value={quantity}
                  disabled={locked}
                  onChange={(e) => size(e.target.value)}
                />
              </label>
            )}
            {withLimit && (
              <label>
                Limit price
                <input
                  aria-label="Replay limit price"
                  type="number"
                  min={0.0001}
                  step={0.0001}
                  value={limit}
                  disabled={locked}
                  onChange={(e) => setLimit(e.target.value)}
                />
              </label>
            )}
            {locked ? (
              <p>Pause to stage an order.</p>
            ) : typeof plan === 'string' ? (
              <p className="mr-carry">{plan}</p>
            ) : (
              <Terms plan={plan} latest={latest!} />
            )}
            <button
              className="mr-accent"
              disabled={locked || typeof plan === 'string'}
              onClick={() => stage(draft)}
            >
              Review replay order
            </button>
          </>
        )}
      </div>
    </section>
  )
}
