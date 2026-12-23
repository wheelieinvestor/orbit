import { useState } from 'react'
import { Ellipsis } from 'lucide-react'
import type { Quote } from '../../shared/model.ts'
import { Dialog } from '../components/Core.tsx'
import { money, shareValue, signed, tone, unitPrice } from '../lib/format.ts'
import type { PaperControls } from './index.ts'
import { isPending, type PaperOrder } from './engine.ts'
import { orderNames, paperPrices, orderSetLabel } from './presentation.ts'
import { describeRules } from './rules.ts'
import { reviewSymbol, symbolActionPlan, type SymbolReview, type SymbolAction } from './symbolActions.ts'

export function CancellationList({ orders }: { orders: PaperOrder[] }) {
  return (
    <ul className="paper-cancel-list">
      {orders.map((o) => (
        <li key={o.id}>
          {o.symbol} · {o.side} {o.quantity} · {orderNames[o.type]} · {paperPrices(o)}
          {o.batch && ' · ' + orderSetLabel(o) + ' · ' + o.status}
          {o.bracket &&
            ' · Held exits ' +
              o.bracket
                .map((t) => t.quantity + ' sh · ' + unitPrice(t.target) + ' / ' + unitPrice(t.stop))
                .join('   ')}
          {o.rules && ' · ' + describeRules(o.rules)}
        </li>
      ))}
    </ul>
  )
}

const actions = [
  ['flatten', 'Flatten'],
  ['all', 'Cancel all'],
  ['buy', 'Cancel buys'],
  ['sell', 'Cancel sells'],
] as const

export function SymbolActions({
  controls,
  symbol,
  quote,
  ladder,
}: {
  controls: PaperControls
  symbol: string
  quote?: Quote
  ladder?: { held: boolean; working: boolean }
}) {
  const [review, setReview] = useState<SymbolReview | null>(null)
  const [failed, setFailed] = useState(false)
  const { book } = controls
  const choose = (action: SymbolAction) => {
    setReview(reviewSymbol(book, symbol, action, quote))
    setFailed(false)
  }
  const close = () => setReview(null)
  const held = ladder?.held ?? true
  const label = ladder ? 'Ladder actions for ' + symbol : 'Position actions for ' + symbol
  const trigger = (
    <button
      type="button"
      className={ladder ? 'ld-manage' : 'row-link paper-position-actions'}
      aria-label={label}
      aria-haspopup="dialog"
      disabled={!controls.writable || (!held && !ladder?.working)}
      title={'Flatten or cancel paper orders for ' + symbol}
      onClick={() => choose(held ? 'flatten' : 'all')}
    >
      {ladder ? held ? 'Flatten ▾' : 'Cancel ▾' : <Ellipsis size={15} />}
    </button>
  )
  if (!review) return trigger

  const flatten = review.action === 'flatten'
  const quantity = review.position?.quantity ?? 0
  const counts = { flatten: quantity, all: 0, buy: 0, sell: 0 }
  for (const o of book.orders) {
    if (o.symbol !== symbol || !isPending(o)) continue
    counts.all++
    counts[o.side]++
  }
  let problem: string | null = null
  let proceeds: number | undefined
  try {
    proceeds = symbolActionPlan(book, review, quote, controls.asOf, controls.available).proceeds
  } catch (error) {
    problem = error instanceof Error ? error.message : 'Check the current paper position.'
  }
  const profit =
    proceeds != null && review.position
      ? (Math.round(proceeds * 10000) - Math.round(quantity * review.position.averageCost * 10000)) /
        10000
      : null
  const count = review.orders.length
  return (
    <>
      {trigger}
      <Dialog title={'Paper actions · ' + symbol} close={close}>
        <div className="modal-body paper-actions">
          <div className="paper-action-choices" role="group" aria-label="Paper action">
            {actions.map(([action, label]) => (
              <button
                key={action}
                type="button"
                className="subtle"
                aria-pressed={review.action === action}
                disabled={!counts[action]}
                onClick={() => choose(action)}
              >
                {label} · {counts[action]}
                {action === 'flatten' ? ' sh' : ''}
              </button>
            ))}
          </div>
          {flatten && (
            <div className="paper-action-sale">
              <h3 className="negative">
                Sell {quantity} {symbol} · Market
              </h3>
              <p>
                Close the entire paper position, including {review.position?.reserved ?? 0} reserved
                shares.
              </p>
              <dl>
                <div>
                  <dt>Reviewed bid</dt>
                  <dd>{shareValue(review.bid)}</dd>
                </div>
                <div>
                  <dt>Proceeds</dt>
                  <dd>{money(proceeds)}</dd>
                </div>
                <div>
                  <dt>Exit P/L</dt>
                  <dd className={tone(profit)}>{signed(profit)}</dd>
                </div>
              </dl>
            </div>
          )}
          {count > 0 && (
            <>
              <p>
                {review.orders.some((o) => o.batch)
                  ? 'Cancel ' +
                    count +
                    ' pending orders, including any dependent rows across symbols. Other rows stay open.'
                  : 'Cancel ' +
                    count +
                    ' working ' +
                    symbol +
                    (count === 1 ? ' order' : ' orders') +
                    ', including any linked exits.'}
              </p>
              <CancellationList orders={review.orders} />
            </>
          )}
          <p>
            {flatten && count > 0
              ? 'The cancellation and sale happen together. '
              : !flatten
                ? 'Your holdings stay open. '
                : ''}
            Paper simulation only. No money moves.
          </p>
          {problem && <p role="alert">{problem}</p>}
          {!controls.writable || failed ? (
            <p role="alert">{controls.error ?? 'The simulation is paused.'}</p>
          ) : null}
          <div className="actions">
            <button className="subtle" type="button" onClick={close}>
              Back
            </button>
            {problem && (
              <button type="button" className="subtle" onClick={() => choose(review.action)}>
                Refresh review
              </button>
            )}
            <button
              className="action danger"
              type="button"
              disabled={!!problem || !controls.writable}
              onClick={() => {
                if (controls.actOnSymbol(review)) close()
                else setFailed(true)
              }}
            >
              {flatten ? 'Confirm paper flatten' : 'Confirm paper cancellations'}
            </button>
          </div>
        </div>
      </Dialog>
    </>
  )
}
