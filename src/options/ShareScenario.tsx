import { useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { signedUnits, type Leg, type Shares } from './payoff.ts'
import { mixedLabel, parseShares, sharesLabel, spotBasis, MAX_SHARES } from './mixedRisk.ts'
import { money } from './display.ts'

interface Props {
  symbol: string
  spot: number | null
  legs: Leg[]
  shares: Shares | null
  change: (next: Shares | null) => void
}

function Editor({ symbol, spot, legs, shares, change, close }: Props & { close: () => void }) {
  const [side, setSide] = useState<'long' | 'short'>(shares && shares.quantity < 0 ? 'short' : 'long')
  const units = legs.length === 1 && !legs[0].assumedMultiplier ? Math.abs(signedUnits(legs[0])) : null
  const suggested = units && Number.isInteger(units) && units <= MAX_SHARES ? units : 100
  const [quantity, setQuantity] = useState(String(shares ? Math.abs(shares.quantity) : suggested))
  const current = spotBasis(spot)
  const [entry, setEntry] = useState(shares ? String(shares.basis) : current)
  const stock = parseShares(side, quantity, entry)
  const validCount = !!parseShares(side, quantity, '1')
  const validEntry = !!parseShares(side, '1', entry)
  const save = (row: Shares | null) => {
    change(row)
    close()
  }
  return (
    <Dialog title={symbol + ' · Simulated shares'} close={close}>
      <form
        className="modal-body op-stock-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (stock) save(stock)
        }}
      >
        <p>Model shares with this expiration’s options. Paper positions stay separate.</p>
        <div className="op-share-fields">
          <label>
            Side
            <select
              aria-label="Share direction"
              value={side}
              onChange={(e) => setSide(e.target.value === 'short' ? 'short' : 'long')}
            >
              <option value="long">Long</option>
              <option value="short">Short</option>
            </select>
          </label>
          <label>
            Shares
            <input
              data-focus
              aria-label="Number of shares"
              inputMode="numeric"
              autoComplete="off"
              value={quantity}
              aria-invalid={!validCount}
              onChange={(e) => setQuantity(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <label>
            Entry per share
            <input
              aria-label="Share entry price"
              inputMode="decimal"
              autoComplete="off"
              value={entry}
              aria-invalid={!validEntry}
              onChange={(e) => setEntry(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
        </div>
        <div className="op-basis">
          <button type="button" className="subtle" disabled={!current} onClick={() => setEntry(current)}>
            {current ? 'Use spot · $' + current : 'Spot unavailable'}
          </button>
          {stock && (
            <span>
              {side === 'long' ? 'Stock cost' : 'Short proceeds'}{' '}
              <b>{money(Math.abs(stock.quantity) * stock.basis)}</b>
            </span>
          )}
        </div>
        {!stock && (
          <p role="alert">
            {!validCount
              ? 'Enter 1 to 999,999 whole shares. Choose Short for negative exposure.'
              : 'Enter a positive price up to $999,999 with at most four decimals.'}
          </p>
        )}
        <p className="op-stock-terms">
          {side === 'short' ? 'A short stock position alone has unlimited loss potential. ' : ''}
          Cash dividends, financing, margin, borrowing, early exercise and assignment are excluded.
          {legs.some((l) => l.assumedMultiplier || l.multiplier !== 100) &&
            ' Verify contract size. Adjusted deliverables are excluded.'}
        </p>
        <div className="actions">
          {shares && (
            <button type="button" className="subtle op-remove-stock" onClick={() => save(null)}>
              Remove shares
            </button>
          )}
          <button type="button" className="subtle" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="action" disabled={!stock}>
            Apply shares
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function ShareScenario(props: Props) {
  const { legs, shares } = props
  const [editing, edit] = useState(false)
  return (
    <div className="op-stock" role="group" aria-label="Simulated stock leg">
      {shares ? (
        <div>
          <span>{mixedLabel(legs, shares)} · Model only</span>
          <b className={shares.quantity > 0 ? 'op-up' : 'op-down'}>{sharesLabel(shares)}</b>
        </div>
      ) : (
        <span>Model with the underlying</span>
      )}
      <button type="button" aria-haspopup="dialog" onClick={() => edit(true)}>
        {shares ? <Pencil size={12} /> : <Plus size={13} />}
        {shares ? 'Edit shares' : 'Add shares'}
      </button>
      {editing && <Editor {...props} close={() => edit(false)} />}
    </div>
  )
}
