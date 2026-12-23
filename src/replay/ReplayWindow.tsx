import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Pause, Play, SkipBack, StepBack, StepForward, X } from 'lucide-react'
import { money, signed, tone, tradingDay, unitPrice } from '../lib/format.ts'
import {
  cancel,
  cancelLocked,
  place,
  seek,
  startSession,
  totals,
  type Intent,
  type Session,
} from './book.ts'
import {
  ReplayTicket,
  Settlement,
  orderType,
  quantityLabel,
  replayPrice,
} from '../tools/ClosingTicket.tsx'
import { exactMoney } from '../tools/closingMath.ts'
import { HistoryGraph, Trail } from './HistoryGraph.tsx'
import { displayFrame, isoDay, jump, knownBars, wallTime, type ReplayTape } from './tape.ts'

const sourceLabel = {
  demo: 'Simulated history',
  aries: 'Aries history',
  public: 'Public history',
  file: 'Local CSV',
}
function GoToBar({
  tape,
  at,
  move,
  locked,
  pause,
}: {
  tape: ReplayTape
  at: number
  move: (i: number) => void
  locked: boolean
  pause: () => void
}) {
  const [date, setDate] = useState<string | null>(null)
  const [time, setTime] = useState<string | null>(null)
  const [error, report] = useState(false)
  const day = tape.daily ? isoDay : tradingDay
  const current = tape.frames[at]
  return (
    <form
      className="mr-jump"
      onSubmit={(e) => {
        e.preventDefault()
        if (locked) return
        const next = jump(tape, date ?? day(current), time ?? wallTime(current))
        report(next < 0)
        if (next >= 0) {
          move(next)
          setDate(null)
          setTime(null)
        }
      }}
    >
      <input
        aria-label="Replay date"
        type="date"
        min={day(tape.frames[0])}
        max={day(tape.frames.at(-1)!)}
        required
        value={date ?? day(current)}
        disabled={locked}
        onFocus={pause}
        onChange={(e) => {
          setDate(e.target.value)
          report(false)
        }}
      />
      {!tape.daily && (
        <label>
          <input
            aria-label="Replay time ET"
            type="time"
            required
            disabled={locked}
            value={time ?? wallTime(current)}
            onFocus={pause}
            onChange={(e) => {
              setTime(e.target.value)
              report(false)
            }}
          />{' '}
          ET
        </label>
      )}
      <button disabled={locked}>Go to bar</button>
      {error && <span role="alert">No earlier bar on that date.</span>}
    </form>
  )
}

function ReplayList({
  session,
  symbol,
  onPick,
  locked,
}: {
  session: Session
  symbol: string
  onPick: (s: string) => void
  locked: boolean
}) {
  const { tape, at, book } = session
  return (
    <section className="mr-watch">
      <h3>
        Watchlist <small>Δ previous bar</small>
      </h3>
      <div>
        {Array.from(tape.data.keys(), (name) => {
          const bars = knownBars(tape, name, at, 40),
            latest = bars.at(-1),
            prior = bars.at(-2)
          const pct = latest && prior ? 100 * (latest.close / prior.close - 1) : null
          const position = book.holdings.get(name)
          const carried = latest && latest.time < tape.frames[at]
          return (
            <button
              key={name}
              aria-label={'Replay ' + name}
              aria-pressed={name === symbol}
              disabled={locked}
              onClick={() => onPick(name)}
            >
              <b>{name}</b>
              <span>{unitPrice(latest?.close)}</span>
              <span className={tone(pct)}>{signed(pct, '%')}</span>
              <Trail bars={bars} />
              <small className={carried ? 'mr-carry' : ''}>
                {!latest
                  ? 'Waiting'
                  : carried
                    ? 'Last ' + displayFrame(latest.time, tape.daily)
                    : position
                      ? quantityLabel(position.quantity) + ' sh @ ' + unitPrice(position.average)
                      : 'No position'}
              </small>
            </button>
          )
        })}
      </div>
    </section>
  )
}

function Ledger({
  session,
  locked,
  revoke,
  move,
}: {
  session: Session
  locked: boolean
  revoke: (id: number) => void
  move: (index: number) => void
}) {
  const { tape, book } = session
  const stamp = (index: number) => displayFrame(tape.frames[index], tape.daily)
  return (
    <section className="mr-ledger">
      <h3>
        Replay orders{' '}
        <small>
          {book.orders.filter((o) => o.status === 'Working').length} working · {book.orders.length} total
        </small>
      </h3>
      {book.orders.length ? (
        <div className="mr-scroll">
          <table aria-label="Replay orders">
            <thead>
              <tr>
                {['Order', 'Status', 'Action', 'Fill', 'Type', 'Settlement', 'Placed', 'Updated'].map(
                  (c) => (
                    <th key={c}>{c}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {book.orders
                .slice()
                .reverse()
                .map((o) => (
                  <tr key={o.id}>
                    <td className="mr-instruction">
                      <span className={o.side === 'Buy' ? 'positive' : 'negative'}>{o.side}</span>{' '}
                      {o.dollars !== undefined ? money(o.dollars) : quantityLabel(o.quantity)} {o.symbol}
                      {o.dollars !== undefined && o.status === 'Filled' && (
                        <small>{quantityLabel(o.quantity)} shares</small>
                      )}
                    </td>
                    <td
                      className={
                        o.status === 'Rejected' ? 'negative' : o.status === 'Working' ? 'mr-carry' : ''
                      }
                    >
                      {o.status}
                    </td>
                    <td className="mr-actions-cell" data-pending={o.status === 'Working'}>
                      {o.status === 'Working' ? (
                        <div className="mr-order-actions">
                          {cancelLocked(o, tape.frames[session.at]) ? (
                            <span className="mr-carry">Frozen</span>
                          ) : (
                            <button
                              disabled={locked}
                              aria-label={'Cancel replay order ' + o.id}
                              onClick={() => revoke(o.id)}
                            >
                              Cancel
                            </button>
                          )}
                          {o.closeAt !== undefined && (
                            <button
                              disabled={locked}
                              aria-label={'Go to close for replay order ' + o.id}
                              onClick={() => {
                                const index = tape.frames.findIndex((t) => t >= o.closeAt!)
                                move(index < 0 ? tape.frames.length - 1 : index)
                              }}
                            >
                              Go to close
                            </button>
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="mr-fill-cell">{replayPrice(o.fill)}</td>
                    <td className="mr-type-cell">{orderType(o)}</td>
                    <td className="mr-settlement">
                      <Settlement order={o} />
                    </td>
                    <td className="mr-placed-cell">{stamp(o.placed)}</td>
                    <td className="mr-ended-cell">{o.ended === undefined ? '—' : stamp(o.ended)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>Confirmed practice orders appear here. No orders leave this replay.</p>
      )}
    </section>
  )
}

export function ReplayWindow({ tape, close }: { tape: ReplayTape; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [session, update] = useState(() => startSession(tape))
  const [symbol, pick] = useState(() =>
    [...tape.data.keys()].find((s) => knownBars(tape, s, 0, 1).length)!,
  )
  const [rate, speed] = useState(1)
  const [running, play] = useState(false)
  const [review, stage] = useState<Intent | null>(null)
  const [exitMode, setExitMode] = useState<'exit' | 'reset' | null>(null)
  const [draftId, resetDraft] = useState(0)
  const exiting = exitMode !== null
  const { at, book } = session
  const last = tape.frames.length - 1
  const done = at === last
  const locked = !!review || exiting
  const asOf = displayFrame(tape.frames[at], tape.daily)
  const portfolio = totals(session)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    const pause = () => {
      if (document.hidden) play(false)
    }
    document.addEventListener('visibilitychange', pause)
    return () => {
      document.removeEventListener('visibilitychange', pause)
      el.close()
    }
  }, [])
  useEffect(() => {
    if (!running || done || locked) return
    const timer = setTimeout(() => {
      update((s) => (s.at === at ? seek(s, at + 1) : s))
      if (at + 1 === last) play(false)
    }, 1000 / rate)
    return () => clearTimeout(timer)
  }, [at, last, done, locked, rate, running])
  function move(to: number) {
    if (locked) return
    play(false)
    if (to < at) resetDraft((n) => n + 1)
    update((s) => seek(s, to))
  }
  function requestExit() {
    play(false)
    if (!session.actions.length && !review) close()
    else setExitMode('exit')
  }
  return (
    <dialog
      className="mr-window"
      aria-label="Market replay"
      aria-modal="true"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        if (exiting) setExitMode(null)
        else if (review) stage(null)
        else requestExit()
      }}
    >
      <div className="mr-shell">
        <header>
          <b>Market replay</b>
          <strong>SIMULATION</strong>
          <span>
            {sourceLabel[tape.source]} · {tape.period}
          </span>
          <time aria-label="Replay clock">{asOf}</time>
          <button
            onClick={() => {
              play(false)
              setExitMode('reset')
            }}
            disabled={locked}
          >
            Reset account
          </button>
          <button onClick={requestExit} disabled={exiting}>
            <X size={14} /> Exit replay
          </button>
        </header>
        {exiting && (
          <div className="mr-exit" role="alert">
            <strong>
              {exitMode === 'reset'
                ? 'Return to the first bar and clear all replay trades?'
                : 'Discard this session and all its trades?'}
            </strong>
            <button onClick={() => setExitMode(null)}>Keep replay</button>
            {exitMode === 'reset' ? (
              <button
                onClick={() => {
                  update(startSession(tape))
                  resetDraft((n) => n + 1)
                  setExitMode(null)
                }}
              >
                Reset replay and discard trades
              </button>
            ) : (
              <button onClick={close}>End replay and discard trades</button>
            )}
          </div>
        )}
        <div className="mr-controls">
          <div className="mr-transport">
            <button
              aria-label="First bar"
              title="First bar"
              disabled={!at || locked}
              onClick={() => move(0)}
            >
              <SkipBack size={14} />
            </button>
            <button
              aria-label="Previous bar"
              title="Previous bar"
              disabled={!at || locked}
              onClick={() => move(at - 1)}
            >
              <StepBack size={14} />
            </button>
            <button className="mr-accent" disabled={locked || done} onClick={() => play(!running)}>
              {running ? (
                <>
                  <Pause size={14} />
                  Pause
                </>
              ) : (
                <>
                  <Play size={14} />
                  Play
                </>
              )}
            </button>
            <button
              aria-label="Next bar"
              title="Next bar"
              disabled={locked || done}
              onClick={() => move(at + 1)}
            >
              <StepForward size={14} />
            </button>
            <button
              aria-label="Advance ten bars"
              title="Advance ten bars"
              disabled={locked || done}
              onClick={() => move(Math.min(last, at + 10))}
            >
              +10
            </button>
            <select
              aria-label="Replay speed"
              value={rate}
              onChange={(e) => speed(+e.target.value)}
              disabled={locked}
            >
              {[0.5, 1, 2, 4, 8].map((v) => (
                <option key={v} value={v}>
                  {v}×
                </option>
              ))}
            </select>
          </div>
          <GoToBar
            key={draftId}
            tape={tape}
            at={at}
            locked={locked}
            move={move}
            pause={() => play(false)}
          />
          <span>
            {done ? 'End of replay' : review ? 'Reviewing order' : running ? 'Playing' : 'Paused'} ·{' '}
            {at + 1} / {last + 1}
          </span>
          <div className="mr-scrub">
            <span>{displayFrame(tape.frames[0], tape.daily)}</span>
            <input
              aria-label="Replay timeline"
              aria-valuetext={asOf}
              type="range"
              min={0}
              max={last}
              value={at}
              disabled={locked}
              onChange={(e) => move(+e.target.value)}
            />
            <span>{displayFrame(tape.frames[last], tape.daily)}</span>
          </div>
          <small>
            Rewinding erases later instructions. Playback at 1× advances one completed bar per second.
          </small>
        </div>
        <div className="mr-metrics" aria-label="Replay account">
          <span>
            Equity<b>{money(portfolio.equity)}</b>
          </span>
          <span>
            Cash<b title={exactMoney(book.cashUnits)}>{money(portfolio.cash)}</b>
          </span>
          <span>
            Available<b>{money(portfolio.available)}</b>
          </span>
          <span>
            Open P/L<b className={tone(portfolio.unrealized)}>{money(portfolio.unrealized)}</b>
          </span>
          <span>
            Realized P/L<b className={tone(portfolio.realized)}>{money(portfolio.realized)}</b>
          </span>
          {portfolio.delayed && <small>Includes carried marks</small>}
        </div>
        <div className="mr-work">
          <ReplayList session={session} symbol={symbol} onPick={pick} locked={locked} />
          <HistoryGraph
            key={'chart-' + symbol}
            asOf={tape.frames[at]}
            bars={knownBars(tape, symbol, at)}
            daily={tape.daily}
            symbol={symbol}
            orders={book.orders}
            frames={tape.frames}
          />
          <ReplayTicket
            key={'ticket-' + symbol + '-' + draftId}
            session={session}
            symbol={symbol}
            review={review}
            stage={stage}
            locked={running || exiting}
            submit={(draft) => {
              update(place(session, draft))
              stage(null)
            }}
          />
        </div>
        <Ledger
          session={session}
          locked={locked || running}
          revoke={(id) => update(cancel(session, id))}
          move={move}
        />
        <footer>
          Cash simulation · Market orders use the next available open. Regular limits fill on a touch or
          better open. MOC and LOC use a closing bar when available. No auction feed, fees or partial
          fills.
        </footer>
      </div>
    </dialog>
  )
}
