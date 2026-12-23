import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { Quote } from '../../shared/model.ts'
import type { PaperBook } from '../broker/engine.ts'
import { Dialog } from '../components/Core.tsx'
import { deviceStorage } from '../lib/deviceStorage.ts'
import { time, tone, unitPrice } from '../lib/format.ts'
import { compareLots, lotHistory, lotScale, type LotHistory, type LotModel } from './paperLots.ts'
import './paperLots.css'

type Filters = { symbol: string; from: string; to: string }
type Props = {
  book: PaperBook
  quotes?: ReadonlyMap<string, Quote>
  clock: number
  initial: Filters
  close: () => void
}
const usd = (n: number | null) =>
  n === null ? '—' : (n < 0 ? '−$' : '$') + unitPrice(Math.abs(n) / lotScale)
const pl = (n: number | null) => <span className={tone(n)}>{usd(n)}</span>
const stamp = (row: LotHistory['fills'][number]) => row.day + ' ' + time(row.at)

function subscribe(refresh: () => void) {
  window.addEventListener('storage', refresh)
  document.addEventListener('visibilitychange', refresh)
  return () => {
    window.removeEventListener('storage', refresh)
    document.removeEventListener('visibilitychange', refresh)
  }
}

// Read only the paper store's current source. A failed external reload can leave
// the prior visible book unchanged, so also observe changes to its journal.
export function PaperLots({ book, quotes, clock, initial, close }: Props) {
  const raw = useSyncExternalStore(subscribe, () => {
    try {
      return deviceStorage().getItem('current.paper.v1.' + book.source)
    } catch {
      return undefined
    }
  })
  const history = useMemo(() => lotHistory(book, raw), [book, raw])
  return (
    <Dialog title="Paper share lots" wide close={close}>
      <section className="tw-page paper-lots" aria-label="Hypothetical share lot comparison">
        <div className="tw-actions">
          <strong>Hypothetical · Zero-fee shares</strong>
          <span>The statement keeps its average cost. These choices change only this comparison.</span>
        </div>
        {history.error ? (
          <p role="alert" className="tw-error">
            Lot comparison unavailable. {history.error}
          </p>
        ) : history.fills.length === 0 ? (
          <p role="status" className="tw-note">
            No confirmed paper share fills yet. Working orders and options are excluded.
          </p>
        ) : (
          <Comparison history={history} quotes={quotes} clock={clock} initial={initial} />
        )}
        <p className="tw-note">
          Paper simulation only. No tax treatment, wash-sale or corporate-action adjustments. Nothing
          here changes an order, account or broker instruction.
        </p>
      </section>
    </Dialog>
  )
}

const sections = ['Open lots', 'Disposals', 'Timeline'] as const
type Section = (typeof sections)[number]
const methodNotes = {
  FIFO: 'Oldest shares first.',
  LIFO: 'Newest shares first.',
  'High cost': 'Highest unit cost first. Ties use the earlier buy.',
  'Low cost': 'Lowest unit cost first. Ties use the earlier buy.',
}

function Comparison({
  history,
  quotes,
  clock,
  initial,
}: Pick<Props, 'quotes' | 'clock' | 'initial'> & { history: LotHistory }) {
  const names = [...new Set(history.fills.map((f) => f.symbol))].sort()
  // A statement filter can name only a canceled or working order. Do not
  // silently switch to another symbol just because it has executions.
  const [symbol, select] = useState(initial.symbol || history.fills.at(-1)!.symbol)
  const [start, from] = useState(initial.from)
  const [end, through] = useState(initial.to)
  const [index, choose] = useState(0)
  const [section, view] = useState<Section>('Open lots')
  const quote = quotes?.get(symbol)
  const { models, mark, error } = useMemo(
    () => compareLots(history, symbol, start, end, clock, quote),
    [history, symbol, start, end, clock, quote],
  )
  const model = models[index]
  return (
    <>
      <div className="tw-actions lot-filters">
        <label>
          Symbol
          <select
            aria-label="Lot symbol"
            data-focus
            value={symbol}
            onChange={(e) => select(e.target.value)}
          >
            {!names.includes(symbol) && <option value={symbol}>{symbol} · No fills</option>}
            {names.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          From
          <input
            type="date"
            aria-label="Lots from"
            value={start}
            onChange={(e) => from(e.target.value)}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            aria-label="Lots through"
            value={end}
            onChange={(e) => through(e.target.value)}
          />
        </label>
        <button
          disabled={!start && !end}
          onClick={() => {
            from('')
            through('')
          }}
        >
          All dates
        </button>
      </div>
      <p className="tw-note">
        ET · USD · From filters sales and the timeline. Earlier buys still count. Through sets the
        closing date for all figures.
      </p>
      {error ? (
        <p className="tw-error" role="alert">
          {error}
        </p>
      ) : (
        <>
          <div className="lot-summary">
            <strong>
              {symbol} · {model.held} {model.held === 1 ? 'share' : 'shares'}
            </strong>
            <span>Through {end || 'latest fill'}</span>
            <span>
              Net cash flow <b>{usd(model.cash)}</b>
            </span>
            {model.held > 0 &&
              (mark === null ? (
                <span className="lot-caution">Mark unavailable · Current demo last only</span>
              ) : (
                <span>
                  Demo last <b>{usd(mark)}</b> · {time(quote?.lastTime)} ET
                </span>
              ))}
          </div>
          <table className="ws-data lot-comparison" aria-label="Share lot methods">
            <thead>
              <tr>
                {['Method', 'Range realized', 'All realized', 'Open cost', 'Open P/L', 'Total P/L'].map(
                  (h) => (
                    <th key={h} scope="col">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {models.map((m, i) => (
                <tr key={m.method} data-active={i === index}>
                  <td>
                    <button aria-pressed={i === index} onClick={() => choose(i)}>
                      {m.method}
                    </button>
                  </td>
                  <td data-label="Range realized">{pl(m.range)}</td>
                  <td data-label="All realized">{pl(m.realized)}</td>
                  <td data-label="Open cost">{usd(m.basis)}</td>
                  <td data-label="Open P/L">{pl(m.unrealized)}</td>
                  <td data-label="Total P/L">{pl(m.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="tw-actions lot-views" role="group" aria-label="Lot detail view">
            {sections.map((name) => (
              <button key={name} aria-pressed={section === name} onClick={() => view(name)}>
                {name}
              </button>
            ))}
          </div>
          <div className="tw-note" role="status">
            <strong>{model.method}</strong> · {methodNotes[model.method]}{' '}
            {section === 'Disposals'
              ? 'Each row matches part or all of one sale to a buy.'
              : section === 'Timeline'
                ? 'Fill numbers follow execution order across all symbols.'
                : 'Open cost is the remaining shares times the purchase price.'}
          </div>
          <Details
            key={[symbol, start, end, section, index].join('|')}
            section={section}
            model={model}
          />
          <p className="tw-note">
            All realized includes earlier sales through the cutoff. Total P/L combines all realized and
            open P/L. Changing methods redistributes cost between them.
          </p>
        </>
      )}
    </>
  )
}

const batch = 50
function Details({ section, model }: { section: Section; model: LotModel }) {
  const [page, change] = useState(0)
  const { open, timeline, disposals } = model
  const count =
    section === 'Open lots' ? open.length : section === 'Disposals' ? disposals.length : timeline.length
  if (!count)
    return (
      <p className="tw-note" role="status">
        {section === 'Open lots'
          ? 'No open shares at this cutoff.'
          : section === 'Disposals'
            ? 'No sales in this range.'
            : 'No fills in this range.'}
      </p>
    )
  const current = Math.min(page, Math.ceil(count / batch) - 1)
  const first = current * batch,
    last = Math.min(count, first + batch)
  let headers: string[], rows: ReactNode[][]
  if (section === 'Open lots') {
    headers = ['Buy #', 'Opened ET', 'Bought', 'Left', 'Cost/share', 'Open cost', 'Value', 'Open P/L']
    rows = open
      .slice(first, last)
      .map((o) => [
        o.buy.n,
        stamp(o.buy),
        o.buy.qty,
        o.remaining,
        usd(o.buy.price),
        usd(o.cost),
        usd(o.value),
        pl(o.gain),
      ])
  } else if (section === 'Disposals') {
    headers = [
      'Sale #',
      'Sold ET',
      'Buy #',
      'Opened ET',
      'Shares',
      'Cost/share',
      'Sale/share',
      'Cost',
      'Proceeds',
      'Realized',
    ]
    rows = disposals
      .slice(first, last)
      .map((d) => [
        d.sale.n,
        stamp(d.sale),
        d.buy.n,
        stamp(d.buy),
        d.qty,
        usd(d.buy.price),
        usd(d.sale.price),
        usd(d.basis),
        usd(d.proceeds),
        pl(d.gain),
      ])
  } else {
    headers = [
      'Fill #',
      'Filled ET',
      'Side',
      'Shares',
      'Price',
      'Cash flow',
      'Held',
      'Open cost',
      'Realized',
    ]
    rows = timeline
      .slice(first, last)
      .map((t) => [
        t.fill.n,
        stamp(t.fill),
        t.fill.side === 'buy' ? 'Buy' : 'Sell',
        t.fill.qty,
        usd(t.fill.price),
        usd(t.fill.cash),
        t.held,
        usd(t.basis),
        pl(t.gain),
      ])
  }
  return (
    <>
      {count > batch && (
        <div className="tw-actions">
          <button disabled={!current} onClick={() => change(current - 1)}>
            Previous
          </button>
          <span role="status">
            {first + 1}–{last} of {count}
          </span>
          <button disabled={last >= count} onClick={() => change(current + 1)}>
            Next
          </button>
        </div>
      )}
      <div key={current} className="tw-scroll" tabIndex={0} role="region" aria-label="Paper lot details">
        <table className="ws-data lot-detail" aria-label={section}>
          <thead>
            <tr>
              {headers.map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={headers[j]} data-label={headers[j]}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
