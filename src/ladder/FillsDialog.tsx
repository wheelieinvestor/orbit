import { Dialog } from '../components/Core.tsx'
import type { PaperOrder } from '../broker/engine.ts'
import { orderNames } from '../broker/presentation.ts'
import { shareValue, time, tradingDay } from '../lib/format.ts'
import { display, units, validClock } from './levels.ts'

export function FillsDialog({
  symbol,
  levels,
  level,
  asOf,
  all,
  close,
  jump,
}: {
  symbol: string
  levels: Map<number, PaperOrder[]>
  level: number | null
  asOf: number
  all: () => void
  close: () => void
  jump: (target: number) => void
}) {
  const orders = (level === null ? [...levels.values()].flat() : [...(levels.get(level) ?? [])]).sort(
    (a, b) => b.updatedAt - a.updatedAt,
  )
  const shares = { buy: 0, sell: 0 }
  for (const order of orders) shares[order.side] += order.quantity
  return (
    <Dialog
      title={'Paper fills · ' + symbol + (level === null ? '' : ' · ' + display(level))}
      close={close}
    >
      <div className="modal-body ld-fills-dialog">
        <p>
          {validClock(asOf) ? tradingDay(asOf) + ' ET · ' : ''}
          {shares.buy} bought · {shares.sell} sold
        </p>
        {orders.length ? (
          <ul>
            {orders.map((o) => (
              <li key={o.id}>
                <div>
                  <b className={o.side === 'buy' ? 'positive' : 'negative'}>
                    {o.side === 'buy' ? 'Buy' : 'Sell'} {o.quantity}
                  </b>
                  <span>
                    {orderNames[o.type]}
                    {o.filledLeg ? ' · ' + o.filledLeg : ''}
                  </span>
                  <small>{time(o.updatedAt)} ET</small>
                </div>
                <button
                  className="subtle"
                  type="button"
                  title="Center on this fill price"
                  aria-label={'Center on fill at ' + shareValue(o.fillPrice)}
                  onClick={() => {
                    jump(units(o.fillPrice)!)
                    close()
                  }}
                >
                  {shareValue(o.fillPrice)}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>No paper fills at this price today.</p>
        )}
        <p>
          Select a price to center the ladder. These simulated fills are independent of market volume.
        </p>
        <div className="actions">
          {level !== null && (
            <button type="button" className="subtle" onClick={all}>
              All fills
            </button>
          )}
          <button type="button" className="action" onClick={close}>
            Done
          </button>
        </div>
      </div>
    </Dialog>
  )
}
