import { marketName } from '../../shared/model.ts'
import { useLayoutEffect, useRef, useState } from 'react'
import { useViewDocument } from '../components/viewDocument.ts'
import { money, now } from '../lib/format.ts'
import type { Source } from '../../shared/model.ts'
import type { OptionLot } from './paper.ts'
import { strikeText, price } from './display.ts'
import {
  advanceWalk,
  reviewWalk,
  startWalk,
  suggestedWalk,
  totalCost,
  walkLabel,
  walkMarket,
  type RunningWalk,
  type WalkDesk,
  type WalkFields,
  type WalkReview,
} from './walkLimit.ts'
import './walkLimit.css'

const held = new Set<Source>()
const labels: Record<keyof WalkFields, string> = {
  start: 'Start price',
  end: 'End price',
  increment: 'Price increment',
  seconds: 'Seconds per step',
}
interface Props {
  desk: WalkDesk
  save: (reviewed: OptionLot[], next: OptionLot[]) => boolean
  back: () => void
}
type Receipt = { message: string; filled?: boolean }
const idle: WalkFields = { start: '', end: '', increment: '0.01', seconds: '2' }
const current = (d: WalkDesk) => (d.source !== 'demo' ? { ...d, at: now() } : d)

export default function WalkTicket({ desk, save, back }: Props) {
  const owner = useViewDocument()
  const latest = useRef({ desk, save })
  const running = useRef<RunningWalk | null>(null)
  const [fields, change] = useState<WalkFields | null>(null)
  const [review, ask] = useState<WalkReview | null>(null)
  const [walk, show] = useState<RunningWalk | null>(null)
  const [receipt, report] = useState<Receipt | null>(null)
  const market = walkMarket(desk)
  const values = fields ?? (typeof market === 'string' ? idle : suggestedWalk(market))
  const plan = reviewWalk(desk, values)
  const snapshot = review?.market ?? (typeof market === 'string' ? null : market)
  const changed =
    review &&
    (review.book !== desk.lots || typeof market === 'string' || review.market.terms !== market.terms)
  const mode = desk.closeId === null ? 'open' : 'close'
  const inView = () =>
    !owner.hidden && !document.hidden && !!owner.defaultView && !owner.defaultView.closed
  const { source } = desk
  useLayoutEffect(() => {
    latest.current = { desk, save }
  })
  useLayoutEffect(() => {
    function release() {
      if (running.current) held.delete(source)
      running.current = null
    }
    function leave() {
      const working = running.current !== null
      release()
      show(null)
      ask(null)
      if (working) report({ message: 'Stopped when the desk left view. No fill recorded.' })
    }
    function hidden() {
      if (owner.hidden || document.hidden) leave()
    }
    const docs = new Set([owner, document])
    const views = new Set([window, owner.defaultView])
    for (const doc of docs) {
      doc.addEventListener('visibilitychange', hidden)
      doc.addEventListener('freeze', leave)
    }
    for (const view of views) {
      view?.addEventListener('pagehide', leave)
      view?.addEventListener('aries:disconnect', leave)
    }
    return () => {
      release()
      for (const doc of docs) {
        doc.removeEventListener('visibilitychange', hidden)
        doc.removeEventListener('freeze', leave)
      }
      for (const view of views) {
        view?.removeEventListener('pagehide', leave)
        view?.removeEventListener('aries:disconnect', leave)
      }
    }
  }, [owner, source])
  const active = !!walk
  useLayoutEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => {
      const w = running.current
      if (!w) return
      const context = current(latest.current.desk)
      const result = advanceWalk(w, context, performance.now())
      const visible =
        !owner.hidden && !document.hidden && !!owner.defaultView && !owner.defaultView.closed
      if (visible && result.status === 'working') {
        running.current = result.walk
        show(result.walk)
        return
      }
      // Release the right to fill before publishing a book change into any
      // other open window. A queued timer cannot reuse this authorization.
      running.current = null
      held.delete(source)
      show(null)
      ask(null)
      if (!visible || result.status !== 'filled') {
        report({
          message:
            'Stopped without a fill. ' + (result.status === 'stopped' ? result.reason : 'Desk hidden.'),
        })
        return
      }
      const { book, closeId, market } = w.review
      try {
        const updated =
          closeId === null
            ? [
                {
                  id: crypto.randomUUID(),
                  underlying: context.symbol,
                  expiry: context.expiry,
                  opened: context.at,
                  legs: result.offer.fills,
                },
                ...book,
              ]
            : book.map((l) =>
                l.id === closeId ? { ...l, exit: { at: context.at, net: result.offer.net } } : l,
              )
        if (latest.current.save(book, updated)) {
          report({
            filled: true,
            message:
              'Paper ' +
              (closeId === null ? 'open' : 'close') +
              ' filled at ' +
              walkLabel(result.price) +
              ' · ' +
              money(Math.abs(totalCost(market, result.price))) +
              ' total · Limit ' +
              walkLabel(result.limit) +
              ' · Step ' +
              result.step +
              '.',
          })
          return
        }
      } catch {
        // The dialog never retries a failed or uncertain local commit.
      }
      report({ message: 'Could not save the walk. Check the paper ledger before trying again.' })
    }, 250)
    return () => window.clearInterval(timer)
  }, [active, owner, source])

  function cancel() {
    if (running.current) held.delete(source)
    running.current = null
    ask(null)
    show(null)
    report({ message: 'Paper walk canceled. No fill recorded.' })
  }
  function check() {
    if (running.current || !inView()) return
    const next = reviewWalk(current(desk), values)
    if (typeof next === 'string') {
      report({ message: next })
      return
    }
    change(values)
    ask(next)
    report(null)
  }
  function start() {
    if (!review || running.current || !inView()) return
    if (held.has(source)) {
      report({ message: 'A paper walk is already active in another desk window.' })
      return
    }
    const next = startWalk(review, current(desk), performance.now())
    if (typeof next === 'string') {
      ask(null)
      report({ message: next })
      return
    }
    held.add(source)
    running.current = next
    report(null)
    show(next)
  }
  const schedule = review ?? (typeof plan === 'string' ? null : plan)
  const final = walk && walk.step === walk.review.levels.length - 1
  return (
    <section className="tw-panel option-walk" aria-label="Walk Limit paper ticket">
      <h3>
        Walk Limit · Paper {mode}
        <small>{source === 'demo' ? 'Fixed demo quotes' : marketName(source) + ' quotes'} · DAY</small>
      </h3>
      {receipt && (
        <p role="status" className={'walk-notice' + (receipt.filled ? ' positive' : '')}>
          {receipt.message}
        </p>
      )}
      {receipt?.filled ? (
        <div className="tw-actions">
          <button className="tw-primary" onClick={back}>
            View paper positions
          </button>
        </div>
      ) : (
        <>
          {snapshot && (
            <>
              <div className="walk-legs">
                {snapshot.offer.fills.map((leg) => (
                  <div key={leg.symbol}>
                    <span className={leg.side === 'buy' ? 'positive' : 'negative'}>
                      {leg.side === 'buy' ? 'Buy' : 'Sell'} {leg.quantity}
                    </span>
                    <strong title={leg.symbol}>
                      {strikeText(leg.strike)} {leg.type}
                    </strong>
                    <span>
                      {leg.side === 'buy' ? 'Ask' : 'Bid'} {price(leg.price)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="walk-market">
                <span>{review ? 'Reviewed' : 'Quoted'} range</span>
                <strong>
                  {walkLabel(snapshot.low)} → {walkLabel(snapshot.high)}
                </strong>
                <span>{snapshot.units} × 100 shares</span>
              </div>
            </>
          )}
          {!active && (
            <div className="walk-fields">
              {(Object.keys(labels) as (keyof WalkFields)[]).map((key) => (
                <label key={key}>
                  {labels[key]}
                  <input
                    type="text"
                    inputMode={key === 'seconds' ? 'numeric' : 'decimal'}
                    autoComplete="off"
                    maxLength={key === 'seconds' ? 2 : 13}
                    value={values[key]}
                    readOnly={!!review}
                    onChange={(e) => {
                      change({ ...values, [key]: e.target.value })
                      report(null)
                    }}
                  />
                </label>
              ))}
            </div>
          )}
          {schedule && (
            <div className="walk-path">
              <div aria-label="Scheduled limits" className="walk-levels">
                {schedule.levels.map((value, index) => (
                  <span key={index} aria-current={walk?.step === index ? 'step' : undefined}>
                    {walkLabel(value)}
                  </span>
                ))}
              </div>
              <p>
                {schedule.levels.length - 1} {schedule.levels.length === 2 ? 'step' : 'steps'} ·{' '}
                {schedule.seconds}s each · {schedule.levels[0] > 0 ? 'Maximum debit' : 'Minimum credit'}{' '}
                {money(Math.abs(totalCost(schedule.market, schedule.levels.at(-1)!)))}
              </p>
            </div>
          )}
          {walk ? (
            <div className="tw-actions walk-active">
              <b>{walkLabel(walk.review.levels[walk.step])}</b>
              <span>
                {final
                  ? 'Holding final limit'
                  : 'Next step in ' + Math.ceil((walk.due - walk.lastTick) / 1000) + 's'}
              </span>
              {typeof market !== 'string' && <span>Market {walkLabel(market.high)}</span>}
              <button className="tw-sell" onClick={cancel}>
                Cancel paper walk
              </button>
            </div>
          ) : (
            <>
              {typeof plan === 'string' && (
                <p className="walk-notice" role="status">
                  {plan}
                </p>
              )}
              {changed && <p className="walk-notice">Quote or ledger changed. Review again.</p>}
              <div className="tw-actions walk-controls">
                {review ? (
                  <>
                    <button
                      className="tw-primary"
                      disabled={!!changed || typeof plan === 'string'}
                      onClick={start}
                    >
                      Start paper walk
                    </button>
                    <button
                      onClick={() => {
                        ask(null)
                        report(null)
                      }}
                    >
                      Edit walk
                    </button>
                  </>
                ) : (
                  <>
                    <button className="tw-primary" disabled={typeof plan === 'string'} onClick={check}>
                      Review paper walk
                    </button>
                    <button
                      disabled={!fields}
                      onClick={() => {
                        change(null)
                        report(null)
                      }}
                    >
                      Reset to quotes
                    </button>
                  </>
                )}
              </div>
            </>
          )}
          <p className="tw-note">
            {review
              ? 'The schedule locks at confirmation.'
              : 'Set a higher debit or a lower credit. Use 2–60 seconds and up to 10 steps.'}{' '}
            All legs fill together at the displayed sides when the net cost meets your limit or improves.
            The last limit rests until the session ends. Leaving this panel, hiding either window or
            losing fresh quotes cancels the walk.
            {source === 'demo' && ' Demo steps use elapsed time against a fixed market snapshot.'}
          </p>
          {!active && (
            <div className="tw-actions">
              <button onClick={back}>Paper positions</button>
            </div>
          )}
          <p className="tw-note">
            Simulation only. No fee, margin, queue or partial-fill model. No use of paper stock cash.
          </p>
        </>
      )}
    </section>
  )
}
