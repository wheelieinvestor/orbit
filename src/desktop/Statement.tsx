import { marketName } from '../../shared/model.ts'
import { useMemo, useState } from 'react'
import { Download, NotebookPen } from 'lucide-react'
import { markBook, START_CASH, type PaperBook } from '../broker/engine.ts'
import type { Quote } from '../../shared/model.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { lotPnl, parseLedger } from '../options/paper.ts'
import { expirationTime, profile } from '../options/payoff.ts'
import { money, tone, unitPrice, time, timestamp } from '../lib/format.ts'
import { activity, toCsv } from './statement.ts'
import { Dialog } from '../components/Core.tsx'
import { PaperNotes } from '../journal/Journal.tsx'
import { useFillNotes } from '../journal/useJournal.ts'
import { fillKey, paperFill } from '../journal/paperFill.ts'
import { PaperLots } from './PaperLots.tsx'

type Props = {
  book: PaperBook
  quotes: Map<string, Quote>
  clock: number
  chart: (symbol: string) => void
  chain: (symbol: string, date: string) => void
}
export function Statement({ book, quotes, clock, chart, chain }: Props) {
  const [from, start] = useState('')
  const [to, end] = useState('')
  const [ticker, search] = useState('')
  const [lots] = useDeskValue('option-ledger.' + book.source, parseLedger, true)
  const filter = !!(from || to || ticker)
  const invalid = !!(from && to && from > to)
  const data = useMemo(() => activity(book, from, to, ticker), [book, from, to, ticker])
  const journal = useFillNotes(book.source)
  const [selection, select] = useState('')
  const [comparing, compare] = useState(false)
  const transactions = useMemo(
    () =>
      data.rows.map((row) => {
        const order = book.orders[row.sequence]
        const fill = paperFill(book.source, order)
        return { row, fill, key: fill ? fillKey(fill) : order.id }
      }),
    [book, data],
  )
  const counts = useMemo(() => {
    const next = new Map<string, number>()
    for (const note of journal.notes) {
      if (!note.fill) continue
      const key = fillKey(note.fill)
      next.set(key, (next.get(key) ?? 0) + 1)
    }
    return next
  }, [journal.notes])
  // Resolve against the current book on every render. A reset or source change
  // invalidates the open editor even if the next trade looks identical.
  const selected = selection && transactions.find((item) => item.key === selection)?.fill
  const balance = markBook(book, quotes)
  function save() {
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([toCsv(data)], { type: 'text/csv;charset=utf-8' }))
    link.href = url
    link.download = 'orbit-paper-fills.csv'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  return (
    <section className="tw" aria-label="Paper account statement">
      {comparing && (
        <PaperLots
          book={book}
          quotes={book.source === 'demo' ? quotes : undefined}
          clock={clock}
          initial={{ symbol: ticker, from, to }}
          close={() => compare(false)}
        />
      )}
      {selected && (
        <Dialog title={'Paper fill notes · ' + selected.symbol} close={() => select('')}>
          <PaperNotes
            key={selection}
            symbol={selected.symbol}
            fill={selected}
            controls={journal}
            initialView="notes"
            onOpen={(symbol) => {
              select('')
              chart(symbol)
            }}
          />
        </Dialog>
      )}
      <div className="tw-page">
        <div className="tw-actions">
          <strong>Account Statement</strong>
          <span className="paper-badge">PAPER</span>
          <button aria-haspopup="dialog" onClick={() => compare(true)}>
            Compare share lots
          </button>
          <span>
            {book.source !== 'demo'
              ? marketName(book.source) + ' prices · This page only'
              : 'Simulated prices · This browser'}
          </span>
        </div>
        <div className="tw-stats">
          {[
            ['Starting cash', START_CASH],
            ['Cash', book.cash],
            ['Stock value', balance.marketValue],
            ['Equity', balance.equity],
            ['Realized P/L', book.realized],
            ['Open P/L', balance.unrealized],
          ].map(([label, n], i) => (
            <div key={label}>
              <small>{label}</small>
              <span className={i > 3 ? tone(n as number) : ''}>{money(n as number)}</span>
            </div>
          ))}
        </div>
        <div className="ws-compact">
          <label>
            From{' '}
            <input
              type="date"
              aria-label="Fills from"
              value={from}
              onChange={(e) => start(e.target.value)}
            />
          </label>
          <label>
            Through{' '}
            <input
              type="date"
              aria-label="Fills through"
              value={to}
              onChange={(e) => end(e.target.value)}
            />
          </label>
          <select aria-label="Filter fills" value={ticker} onChange={(e) => search(e.target.value)}>
            <option value="">All symbols</option>
            {[...new Set(book.orders.map((r) => r.symbol))].sort().map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <button
            disabled={!filter}
            onClick={() => {
              start('')
              end('')
              search('')
            }}
          >
            Clear filters
          </button>
          <button disabled={!data.rows.length || invalid} onClick={save}>
            <Download size={12} /> Export fills
          </button>
        </div>
        {invalid ? (
          <p role="alert" className="tw-error">
            Choose a starting date on or before the ending date.
          </p>
        ) : (
          <>
            <div className="ws-breadth">
              <span>
                {filter ? 'Filtered fills' : 'All stock fills'} <b>{data.rows.length}</b>
              </span>
              <span>
                Purchases <b>{money(data.debit || 0)}</b>
              </span>
              <span>
                Sales <b>{money(data.credit)}</b>
              </span>
              <span>
                Net cash flow <b className={tone(data.net)}>{money(data.net)}</b>
              </span>
            </div>
            <div className="tw-panel">
              <h3>
                Stock transactions <small>ET · USD</small>
              </h3>
              <div className="tw-scroll">
                <table className="ws-data" aria-label="Stock transactions">
                  <thead>
                    <tr>
                      {[
                        'Symbol',
                        'Journal',
                        'Date',
                        'Time',
                        'Side',
                        'Type',
                        'Quantity',
                        'Price',
                        'Fee',
                        'Cash change',
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.map(({ row: r, fill, key }) => (
                      <tr key={key}>
                        <td>
                          <button onClick={() => chart(r.symbol)}>{r.symbol}</button>
                        </td>
                        <td>
                          {fill && (
                            <button
                              className="jr-fill-button"
                              aria-haspopup="dialog"
                              title={'Paper fill ' + fill.orderId}
                              aria-description={
                                r.symbol +
                                ' ' +
                                r.side +
                                ' ' +
                                r.quantity +
                                ' at $' +
                                unitPrice(r.price) +
                                ' · ' +
                                r.day +
                                ' ' +
                                time(r.at) +
                                ' ET · Paper order ' +
                                fill.orderId
                              }
                              onClick={() => select(key)}
                            >
                              <NotebookPen size={12} />
                              {counts.has(key) ? 'Notes (' + counts.get(key) + ')' : 'Add note'}
                            </button>
                          )}
                        </td>
                        <td>{r.day}</td>
                        <td>{time(r.at)}</td>
                        <td>{r.side}</td>
                        <td>{r.type}</td>
                        <td>{r.quantity}</td>
                        <td>{unitPrice(r.price)}</td>
                        <td>{money(r.fee)}</td>
                        <td className={tone(r.cash)}>{money(r.cash)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.rows.length && (
                  <p className="tw-note">
                    {filter
                      ? 'No fills match these filters.'
                      : 'No stock fills yet. Confirm a paper order in Trade to see it here.'}
                  </p>
                )}
              </div>
            </div>
          </>
        )}
        <div className="tw-panel">
          <h3>
            Simulated option lots <small>Separate from stock cash and filters</small>
          </h3>
          <div className="tw-scroll">
            <table className="ws-data" aria-label="Simulated option lots">
              <thead>
                <tr>
                  {[
                    'Underlying',
                    'Expiration',
                    'Opened',
                    'Legs',
                    'Entry debit / credit',
                    'Status',
                    'Realized P/L',
                  ].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lots.map((lot) => {
                  const amount = profile(lot.legs).outlay
                  const pnl = lot.exit ? lotPnl(lot, lot.exit.net) : null
                  const ended = expirationTime(lot.expiry) <= clock
                  return (
                    <tr key={lot.id}>
                      <td>
                        {ended ? (
                          <button onClick={() => chart(lot.underlying)}>{lot.underlying}</button>
                        ) : (
                          <button onClick={() => chain(lot.underlying, lot.expiry)}>
                            {lot.underlying}
                          </button>
                        )}
                      </td>
                      <td>{lot.expiry}</td>
                      <td>{timestamp(lot.opened)}</td>
                      <td
                        title={lot.legs
                          .map((l) => l.side + ' ' + l.quantity + ' ' + l.symbol)
                          .join(', ')}
                      >
                        {lot.legs.length}
                      </td>
                      <td>
                        {money(Math.abs(amount))} {amount < 0 ? 'credit' : amount > 0 ? 'debit' : 'even'}
                      </td>
                      <td>{lot.exit ? 'Closed' : ended ? 'Expired · unsettled' : 'Open'}</td>
                      <td className={tone(pnl)}>{money(pnl)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!lots.length && (
              <p className="tw-note">
                No simulated option lots in this tab. Open a position in Options → Paper &amp; test.
              </p>
            )}
          </div>
        </div>
        <p className="tw-note">
          Cash flow measures deposits to or withdrawals from the virtual cash balance. Realized P/L uses
          average cost. The account totals always show the entire stock simulation. Date filters apply to
          stock fill times in New York.
        </p>
      </div>
    </section>
  )
}
