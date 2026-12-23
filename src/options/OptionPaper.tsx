import { marketName } from '../../shared/model.ts'
import { useViewDocument } from '../components/viewDocument.ts'
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import type { OptionContract, Source } from '../../shared/model.ts'
import { Dialog } from '../components/Core.tsx'
import { money, unitPrice, tone, now } from '../lib/format.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { OptionHistory } from '../strategy/OptionHistory.tsx'
import { fillTerms, lotPnl, maxLots, parseLedger, quoteSpread, type OptionLot } from './paper.ts'
import { profile, type Leg } from './payoff.ts'

const WalkTicket = lazy(() => import('./WalkTicket.tsx'))

interface Props {
  symbol: string
  expiry: string
  source: Source
  spot: number | null
  legs: Leg[]
  contracts: Map<string, OptionContract>
  at: number
  ready: boolean
  close: () => void
}
export function OptionPaper({ symbol, expiry, source, spot, legs, contracts, at, ready, close }: Props) {
  const owner = useViewDocument()
  const [lots, , failed, commit] = useDeskValue('option-ledger.' + source, parseLedger, true)
  const [blocked, block] = useState(false)
  const [review, ask] = useState<{ id: string; fingerprint: string; book: OptionLot[] } | null>(null)
  const [mode, select] = useState<'paper' | 'history' | 'walk'>('paper')
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
  }, [mode])
  const [walkClose, setWalkClose] = useState<string | null>(null)
  const [notice, report] = useState('')
  const position = lots.find((l) => l.id === review?.id)
  const changed =
    review !== null && (review.book !== lots || (!!review.id && (!position || !!position.exit)))
  const staged = review?.id ? (position?.legs ?? []) : legs
  const offer =
    ready && !changed ? quoteSpread(staged, contracts, symbol, expiry, source, at, !!position) : null
  const fingerprint = fillTerms(offer)
  const valid = offer && (position ? !position.exit : lots.length < maxLots)
  function store(current: OptionLot[], updated: OptionLot[], message: string, reset = false) {
    const ok = commit(current, updated, reset)
    block(!ok)
    report(
      ok
        ? message
        : 'No changes saved. The paper ledger changed or storage is unavailable. Check the latest positions before trying again.',
    )
    ask(null)
    return ok
  }
  function startWalk(id: string | null) {
    ask(null)
    report('')
    setWalkClose(id)
    select('walk')
  }
  function confirm() {
    if (!valid || !offer || !review || fingerprint !== review.fingerprint) return
    // A click can arrive after a session boundary, background pause or quote
    // expiry, even when the last rendered preview was still valid.
    const clock = source !== 'demo' ? now() : at
    const fresh = quoteSpread(staged, contracts, symbol, expiry, source, clock, !!position)
    if (
      !fresh ||
      fillTerms(fresh) !== review.fingerprint ||
      (position && clock < position.opened) ||
      (source !== 'demo' && (owner.hidden || document.hidden))
    ) {
      ask(null)
      report('Quote expired or desk paused. Check the current market and review again.')
      return
    }
    const updated = position
      ? lots.map((l) => (l.id === position.id ? { ...l, exit: { at: clock, net: fresh.net } } : l))
      : [
          { id: crypto.randomUUID(), expiry, underlying: symbol, opened: clock, legs: fresh.fills },
          ...lots,
        ]
    store(review.book, updated, position ? 'Closed simulated position.' : 'Opened simulated position.')
  }
  return (
    <Dialog wide title={'Option lab · ' + symbol + ' · ' + expiry} close={close}>
      <div
        ref={panel}
        className="tw-page option-lab"
        style={{ maxHeight: mode === 'walk' ? 'min(760px, calc(100dvh - 86px))' : '72dvh' }}
      >
        <div className="tw-actions">
          <button aria-pressed={mode === 'paper'} onClick={() => select('paper')}>
            Paper options
          </button>
          <button
            aria-pressed={mode === 'walk'}
            onClick={() => {
              if (mode !== 'walk') startWalk(null)
            }}
          >
            Walk Limit
          </button>
          <button
            aria-pressed={mode === 'history'}
            onClick={() => {
              ask(null)
              select('history')
            }}
          >
            Options backtest
          </button>
          <span className="tw-badge">Simulation only · No broker orders</span>
        </div>
        {mode === 'walk' ? (
          <Suspense
            fallback={
              <p role="status" className="tw-note">
                Opening Walk Limit…
              </p>
            }
          >
            <WalkTicket
              desk={{ symbol, expiry, source, legs, contracts, at, ready, lots, closeId: walkClose }}
              back={() => select('paper')}
              save={(current, updated) =>
                store(
                  current,
                  updated,
                  walkClose ? 'Closed simulated position.' : 'Opened simulated position.',
                )
              }
            />
          </Suspense>
        ) : mode === 'history' ? (
          <OptionHistory source={source} legs={legs} spot={spot} symbol={symbol} />
        ) : (
          <>
            <section className="tw-panel">
              <h3>
                {review?.id ? 'Closing position' : 'New position'}{' '}
                <small>
                  {staged.length} {staged.length === 1 ? 'leg' : 'legs'}
                </small>
              </h3>
              <p className="tw-note">
                Uses current bid and ask on all legs together. Draft price overrides are ignored.
                Separate from stock paper cash. No margin model, assignment, expiry settlement or fees.
              </p>
              {changed ? (
                <p className="tw-note" role="status">
                  Paper ledger changed. Cancel this review and check the latest positions.
                </p>
              ) : offer ? (
                <div className="tw-scroll">
                  <table className="tw-table">
                    <thead>
                      <tr>
                        <th>Side</th>
                        <th>Qty</th>
                        <th>Contract</th>
                        <th>Fill</th>
                        <th>Multiplier</th>
                      </tr>
                    </thead>
                    <tbody>
                      {offer.fills.map((l) => (
                        <tr key={l.symbol}>
                          <td>{l.side}</td>
                          <td>{l.quantity}</td>
                          <td>
                            {l.strike} {l.type}
                          </td>
                          <td>{unitPrice(l.price)}</td>
                          <td>{l.multiplier}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="tw-note">
                  {!staged.length
                    ? 'Select a bid, ask or example spread in the chain.'
                    : 'Waiting for fresh, two-sided quotes and known multipliers during regular hours.'}
                </p>
              )}
              <div className="tw-actions">
                {offer && (
                  <strong>
                    {offer.net >= 0 ? 'Debit' : 'Credit'} {money(Math.abs(offer.net))}
                  </strong>
                )}
                {!changed &&
                  (review && fingerprint === review.fingerprint ? (
                    <button className="tw-primary" disabled={!valid} onClick={confirm}>
                      Confirm paper {position ? 'close' : 'open'}
                    </button>
                  ) : (
                    <button
                      disabled={!valid}
                      onClick={() => {
                        ask({ id: position?.id ?? '', fingerprint, book: lots })
                        report('')
                      }}
                    >
                      Review paper {position ? 'close' : 'spread'}
                    </button>
                  ))}
                {review && <button onClick={() => ask(null)}>Cancel review</button>}
                {review && !changed && fingerprint !== review.fingerprint && (
                  <span>Prices changed. Review again.</span>
                )}
                {lots.length >= maxLots && !position && (
                  <span>Ledger full. Clear closed positions first.</span>
                )}
              </div>
              {notice && (
                <p className="tw-note" role="status">
                  {notice}
                </p>
              )}
              {failed && <p className="tw-error">Storage unavailable. Orders cannot be saved.</p>}
            </section>
            <section className="tw-panel">
              <h3>
                Option positions · {source === 'demo' ? 'Demo' : marketName(source) + ' quotes'}
                <small>
                  Realized {money(lots.reduce((n, l) => (l.exit ? n + lotPnl(l, l.exit.net) : n), 0))}
                </small>
              </h3>
              <p className="tw-note">
                Select the original ticker and date in Options for a closing quote. The ledger is local
                to this workspace.
              </p>
              <div className="tw-scroll">
                <table className="tw-table">
                  <thead>
                    <tr>
                      <th>Position</th>
                      <th>Entry cost</th>
                      <th>P/L</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lots.map((l) => {
                      const mark =
                        ready && l.expiry === expiry && l.underlying === symbol && !l.exit
                          ? quoteSpread(l.legs, contracts, symbol, expiry, source, at, true)
                          : null
                      const pnl = l.exit ? lotPnl(l, l.exit.net) : mark ? lotPnl(l, mark.net) : null
                      return (
                        <tr key={l.id}>
                          <td>
                            {l.underlying} · {l.expiry}
                            <br />
                            {l.legs
                              .map(
                                (x) =>
                                  (x.side === 'buy' ? '+' : '−') +
                                  x.quantity +
                                  ' ' +
                                  x.strike +
                                  x.type[0].toUpperCase(),
                              )
                              .join(' / ')}
                          </td>
                          <td>{money(profile(l.legs).outlay)}</td>
                          <td className={tone(pnl)}>{money(pnl)}</td>
                          <td>
                            {l.exit ? (
                              'Closed'
                            ) : mark ? (
                              <>
                                <button
                                  onClick={() => {
                                    ask({ id: l.id, fingerprint: fillTerms(mark), book: lots })
                                    report('')
                                  }}
                                >
                                  Review close
                                </button>
                                <button onClick={() => startWalk(l.id)}>Walk close</button>
                              </>
                            ) : (
                              'Unmarked'
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {!lots.length && <p className="tw-note">No option positions yet.</p>}
              {(lots.length > 0 || blocked) && (
                <div className="tw-actions">
                  <button
                    disabled={!lots.some((x) => x.exit)}
                    onClick={() => {
                      if (
                        owner.defaultView?.confirm(
                          'Remove all completed paper options from this ledger?',
                        )
                      )
                        store(
                          lots,
                          lots.filter((x) => !x.exit),
                          'Completed paper options removed.',
                        )
                    }}
                  >
                    Clear closed
                  </button>
                  <button
                    onClick={() => {
                      if (
                        owner.defaultView?.confirm(
                          'Reset every simulated option position and its history?',
                        )
                      ) {
                        store(lots, [], 'Ledger reset.', true)
                      }
                    }}
                  >
                    Reset options ledger
                  </button>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </Dialog>
  )
}
