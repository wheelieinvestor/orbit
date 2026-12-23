import { useState } from 'react'
import { Lock, Unlock } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import type { ExitFields } from '../broker/templates.ts'
import { display, type Side } from './levels.ts'
import {
  actions,
  ladderExits,
  linkedLevel,
  readColumns,
  stageProblem,
  tierCount,
  type LadderColumns,
  type LadderMode,
  type PriceLink,
} from './staging.ts'

export function ColumnsDialog({
  value,
  apply,
  close,
}: {
  value: LadderColumns
  apply: (data: LadderColumns) => void
  close: () => void
}) {
  const [draft, edit] = useState(value)
  return (
    <Dialog title="Ladder columns" close={close}>
      <div className="modal-body ld-edit">
        <label>
          <span>Quote column</span>
          <select
            value={draft.book}
            onChange={(e) => edit({ ...draft, book: e.target.value as LadderColumns['book'] })}
          >
            <option value="size">Bid and ask size</option>
            <option value="offset">Distance from mark ($)</option>
            <option value="none">Hidden</option>
          </select>
        </label>
        <label>
          <span>Row height</span>
          <select
            value={draft.height}
            onChange={(e) => edit({ ...draft, height: e.target.value as LadderColumns['height'] })}
          >
            <option value="compact">Compact</option>
            <option value="standard">Standard</option>
            <option value="large">Large</option>
          </select>
        </label>
        <label className="ld-check">
          <input
            type="checkbox"
            checked={draft.orders}
            onChange={(e) => edit({ ...draft, orders: e.target.checked })}
          />{' '}
          Show working orders and stops
        </label>
        <label className="ld-check">
          <input
            type="checkbox"
            checked={draft.fills !== false}
            onChange={(e) => edit({ ...draft, fills: e.target.checked })}
          />
          Show today’s paper fills by price
        </label>
        <label className="ld-check">
          <input
            type="checkbox"
            checked={draft.volume === true}
            onChange={(e) => edit({ ...draft, volume: e.target.checked })}
          />
          Show observed market volume by price
        </label>
        <label className="ld-check">
          <input
            type="checkbox"
            checked={draft.open === true}
            onChange={(e) => edit({ ...draft, open: e.target.checked })}
          />
          Show paper P/L Open at each price
        </label>
        {draft.volume && (
          <p>
            Volume covers up to 30 seconds of reported trades. Start the shared stream on the connected
            desk. Demo uses a fixed simulated sample.
          </p>
        )}
        {draft.open && (
          <p>
            Paper P/L Open estimates profit or loss on all held shares at each price. A dash means no
            position or unavailable data.
          </p>
        )}
        <p>
          Mark is the midpoint of the bid and ask. Working orders stay available in the jump menu and
          Monitor.
        </p>
        <div className="actions">
          <button className="subtle" onClick={() => edit(readColumns(null))}>
            Restore defaults
          </button>
          <button className="action" onClick={() => apply(draft)}>
            Apply columns
          </button>
        </div>
      </div>
    </Dialog>
  )
}

export function LinkedDialog({
  symbol,
  bid,
  ask,
  quantity,
  free,
  issue,
  mode,
  stage,
  close,
}: {
  symbol: string
  bid: number | null
  ask: number | null
  quantity: number
  free: number
  issue: string | null
  mode: LadderMode
  stage: (side: Side, level: number, mode: LadderMode, rows: ExitFields[]) => void
  close: () => void
}) {
  const [basis, link] = useState<PriceLink>('mark')
  const [amount, offset] = useState('0')
  const [locked, lock] = useState<number | null>(null)
  const [kind, setKind] = useState(mode)
  const [side, choose] = useState<Side>('buy')
  const [target, setTarget] = useState('')
  const [stop, setStop] = useState('')
  const price = linkedLevel(bid, ask, basis, amount)
  const level = locked ?? price
  const brackets = tierCount(kind)
  const tiers = level ? ladderExits(kind, quantity, level, ask, target, stop) : null
  const error =
    issue ??
    stageProblem(kind, side, level, bid, ask, quantity) ??
    (side === 'sell' && quantity > free
      ? 'Only ' + free + ' unreserved shares available.'
      : !tiers
        ? 'Enter positive distances with a stop below both entry and ask.'
        : null)
  return (
    <Dialog title={'Linked paper price · ' + symbol} close={close}>
      <div className="modal-body ld-edit">
        <div className="ld-linked-info">
          <span>
            Bid <b>{display(bid)}</b>
          </span>
          <span>
            Mark <b>{display(linkedLevel(bid, ask, 'mark', '0'))}</b>
          </span>
          <span>
            Ask <b>{display(ask)}</b>
          </span>
        </div>
        <label>
          Link to
          <select
            value={basis}
            onChange={(e) => link(e.target.value as PriceLink)}
            disabled={locked !== null}
          >
            <option value="bid">Bid</option>
            <option value="mark">Mark · Midpoint</option>
            <option value="ask">Ask</option>
          </select>
        </label>
        <label>
          Offset ($)
          <input
            type="text"
            value={amount}
            maxLength={14}
            autoComplete="off"
            disabled={locked !== null}
            onChange={(e) => offset(e.target.value)}
          />
        </label>
        <div className="ld-link-value">
          <span>
            {locked !== null ? 'Locked' : 'Following'}{' '}
            <output aria-label="Linked price">{display(level)}</output>
          </span>
          {locked !== null ? (
            <button className="subtle" onClick={() => lock(null)}>
              <Unlock size={13} />
              Unlock price
            </button>
          ) : (
            <button className="subtle" onClick={() => lock(price)} disabled={!!issue || price === null}>
              <Lock size={13} />
              Lock price
            </button>
          )}
        </div>
        <label>
          Stage as
          <select
            value={kind}
            onChange={(e) => {
              const v = e.target.value as LadderMode
              setKind(v)
              if (tierCount(v)) choose('buy')
            }}
          >
            {actions.map(([value, name]) => (
              <option value={value} key={value}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Side · {quantity} sh
          <select value={side} onChange={(e) => choose(e.target.value as Side)} disabled={!!brackets}>
            <option value="buy">Buy</option>
            <option value="sell">Sell</option>
          </select>
        </label>
        {!!brackets && (
          <>
            <label>
              Target step ($)
              <input
                autoComplete="off"
                inputMode="decimal"
                maxLength={13}
                value={target}
                onChange={(e) => setTarget(e.target.value)}
              />
            </label>
            <label>
              Stop distance ($)
              <input
                autoComplete="off"
                inputMode="decimal"
                maxLength={13}
                value={stop}
                onChange={(e) => setStop(e.target.value)}
              />
            </label>
            {tiers?.map((tier, i) => (
              <div className="ld-linked-info" key={i}>
                <span>{tier.quantity} sh</span>
                <span>Target {tier.target}</span>
                <span>Stop {tier.stop}</span>
              </div>
            ))}
          </>
        )}
        {error && (
          <p role="alert" className="ld-problem">
            {error}
          </p>
        )}
        <p>
          Use a signed dollar offset. Lock to freeze the price, then stage a fixed{' '}
          {kind === 'stop' ? 'stop' : 'limit'} for review. No order is sent here.
        </p>
        <div className="actions">
          <button className="subtle" onClick={close}>
            Cancel
          </button>
          <button
            className="action"
            disabled={!!error || locked === null}
            onClick={() => {
              if (!error && locked !== null && tiers) stage(side, locked, kind, tiers)
            }}
          >
            Stage {side} ticket
          </button>
        </div>
      </div>
    </Dialog>
  )
}
