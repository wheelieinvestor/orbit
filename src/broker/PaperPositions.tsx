import { useMemo, useState } from 'react'
import { X } from 'lucide-react'
import type { Quote } from '../../shared/model.ts'
import { Dialog } from '../components/Core.tsx'
import { money, shareValue, signed, time, tone, unitPrice } from '../lib/format.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { parseLedger } from '../options/paper.ts'
import type { Leg } from '../options/payoff.ts'
import type { PaperBook } from './engine.ts'
import { chartHoldings, type PanePositions } from './chartPositions.ts'
import './paperPositions.css'

function contract(leg: Leg) {
  return (
    (leg.side === 'buy' ? '+' : '−') +
    leg.quantity +
    ' × ' +
    unitPrice(leg.strike) +
    (leg.type === 'call' ? 'C' : 'P')
  )
}

type Props = {
  symbol: string
  mode: Exclude<PanePositions, 'off'>
  book: PaperBook
  quote: Quote | null
  clock: number
  hide: () => void
}

export default function PaperPositions({ mode, symbol, book, quote, clock, hide }: Props) {
  const [lots] = useDeskValue('option-ledger.' + book.source, parseLedger, true)
  const { position, markedAt, open, count } = useMemo(
    () => chartHoldings(mode, symbol, book, lots, clock, quote),
    [mode, symbol, book, lots, clock, quote],
  )
  const [detail, inspect] = useState<{ owner: Document; id: string | undefined } | null>(null)
  const selected = open.find((lot) => lot.id === detail?.id)
  const first = open.slice(0, 4).flatMap((lot, i) => lot.legs.map((leg) => ({ lot, leg, i })))
  const shown = first.slice(0, 3)
  const label = symbol + ' · Paper positions'
  return (
    <div className="paper-pills" role="group" aria-label={label}>
      <span>Paper</span>
      <div className="paper-pill-scroll">
        {position && (
          <button
            type="button"
            data-side="buy"
            aria-haspopup="dialog"
            aria-label={'Inspect ' + position.quantity + ' paper shares of ' + symbol}
            title={symbol + ' shares at average cost'}
            onClick={(e) => inspect({ owner: e.currentTarget.ownerDocument, id: open[0]?.id })}
          >
            +{position.quantity} sh @ {unitPrice(position.averageCost)}
          </button>
        )}
        {shown.map(({ lot, leg, i }) => (
          <button
            key={JSON.stringify([lot.id, leg.symbol])}
            type="button"
            data-side={leg.side}
            aria-haspopup="dialog"
            title={lot.expiry + ' · ' + leg.symbol}
            aria-label={
              'Inspect ' + symbol + ' paper lot ' + (i + 1) + ' · ' + lot.expiry + ' · ' + contract(leg)
            }
            onClick={(e) => inspect({ owner: e.currentTarget.ownerDocument, id: lot.id })}
          >
            {contract(leg)} · {lot.expiry}
          </button>
        ))}
        {count > shown.length && (
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(e) => inspect({ owner: e.currentTarget.ownerDocument, id: first[3].lot.id })}
          >
            +{count - shown.length} legs
          </button>
        )}
        {!position && !open.length && (
          <small>
            No open {mode === 'all' ? 'positions' : mode} · {symbol}
          </small>
        )}
      </div>
      <button type="button" aria-label="Hide paper position pills" onClick={hide}>
        <X size={13} />
      </button>
      {detail && (
        <Dialog owner={detail.owner} title={label} close={() => inspect(null)}>
          <div className="paper-holdings">
            {position && (
              <section>
                <h3>
                  {position.quantity} shares · {position.available} available
                </h3>
                <dl>
                  <dt>Average cost</dt>
                  <dd>{shareValue(position.averageCost)}</dd>
                  <dt>Cost basis</dt>
                  <dd>{money(position.costBasis)}</dd>
                  <dt>Reserved</dt>
                  <dd>{position.reserved} sh</dd>
                  <dt>Last trade</dt>
                  <dd>{shareValue(position.last)}</dd>
                  <dt>Market value</dt>
                  <dd>{money(position.marketValue)}</dd>
                  <dt>Open P/L</dt>
                  <dd className={tone(position.unrealized)}>
                    {money(position.unrealized)}
                    {position.openPercent != null && ' (' + signed(position.openPercent, '%') + ')'}
                  </dd>
                </dl>
                <p>
                  {markedAt
                    ? (book.source === 'demo' ? 'Simulated last trade' : 'Last trade') +
                      ' at ' +
                      time(markedAt) +
                      ' ET.'
                    : 'Waiting for a recent trade. Market value and open P/L are unavailable.'}
                </p>
              </section>
            )}
            {detail.id && !selected && <p role="status">The selected lot is no longer open.</p>}
            {open.length > 0 && (
              <section>
                <h3>
                  {open.length} open option {open.length === 1 ? 'lot' : 'lots'}
                </h3>
                <label>
                  Paper lot
                  <select
                    value={selected ? open.indexOf(selected) : ''}
                    onChange={(e) => inspect({ ...detail, id: open[Number(e.target.value)]?.id })}
                  >
                    {!selected && (
                      <option value="" disabled>
                        Choose a lot
                      </option>
                    )}
                    {open.map((lot, index) => (
                      <option value={index} key={lot.id}>
                        #{index + 1} · {lot.expiry} · {lot.legs.length}{' '}
                        {lot.legs.length === 1 ? 'leg' : 'legs'}
                      </option>
                    ))}
                  </select>
                </label>
                {selected?.legs.map((leg) => (
                  <article key={leg.symbol}>
                    <strong data-side={leg.side}>
                      {leg.side === 'buy' ? 'Long' : 'Short'} · {contract(leg)}
                    </strong>
                    <span>{leg.symbol}</span>
                    <dl>
                      <dt>Entry premium</dt>
                      <dd>{shareValue(leg.price)}</dd>
                      <dt>Multiplier</dt>
                      <dd>{leg.multiplier}</dd>
                      <dt>{leg.side === 'buy' ? 'Paid' : 'Received'} at entry</dt>
                      <dd>{money(leg.price * leg.quantity * leg.multiplier)}</dd>
                    </dl>
                  </article>
                ))}
                <p>
                  Entry prices only. Option lots use a separate simulation. Expired lots are excluded.
                </p>
              </section>
            )}
            {!open.length && !position && <p>No open positions in this view.</p>}
            <p>Paper trading only. This view uses no brokerage holdings.</p>
          </div>
        </Dialog>
      )}
    </div>
  )
}
