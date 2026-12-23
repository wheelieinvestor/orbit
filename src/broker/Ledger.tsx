import { Fragment, useState } from 'react'
import { loadPanel } from '../components/loadPanel.tsx'
import { ChevronDown, ChevronRight, ArrowDown, ArrowUp, History } from 'lucide-react'
import type { Quote } from '../../shared/model.ts'
import { unitPrice, timestamp } from '../lib/format.ts'
import { Dialog } from '../components/Core.tsx'
import { isPending, orderSymbols, quoteIssue, SET_LABELS, type PaperOrder } from './engine.ts'
import type { PaperControls } from './index.ts'
import { orderNames, orderTimes, paperPrices, paperStatus, orderSetLabel } from './presentation.ts'
import { cancellationImpact } from './symbolActions.ts'
import { describeRules } from './rules.ts'
import { CancellationList } from './SymbolActions.tsx'

const PositionStatement = loadPanel(
  'positions',
  async () => (await import('./PositionStatement.tsx')).default,
)
type Sort = { field: number; dir: 1 | -1 }
type Value = string | number | null | undefined
function compare(a: Value, b: Value, dir: number) {
  if (a == null || b == null) return a == null ? (b == null ? 0 : 1) : -1
  return dir * (a === b ? 0 : a < b ? -1 : 1)
}
const orderHead = ['Symbol', 'Side', 'Qty', 'Type', 'Price', 'Status', 'Updated (ET)', '']
const orderValues = (o: PaperOrder) => [
  o.symbol,
  o.side,
  o.quantity,
  orderNames[o.type],
  o.fillPrice ?? o.limitPrice ?? o.stopPrice,
  o.status,
  o.updatedAt,
]
type Group = 'none' | 'status' | 'symbol' | 'batch'
function split(orders: PaperOrder[], group: Group) {
  const groups = new Map<string, PaperOrder[]>()
  for (const order of orders) {
    const name =
      group === 'none' ? '' : group === 'batch' ? (order.batch?.id ?? 'Individual orders') : order[group]
    const list = groups.get(name) ?? []
    list.push(order)
    groups.set(name, list)
  }
  const buckets = [...groups.entries()]
  const states = ['working', 'queued', 'filled', 'canceled']
  return group === 'status' ? buckets.sort(([a], [b]) => states.indexOf(a) - states.indexOf(b)) : buckets
}
type Props = {
  section: 'Positions' | 'Orders'
  controls: PaperControls
  quotes: Map<string, Quote>
  onSelect: (symbol: string) => void
  monitor: boolean
  onReplace: (order: PaperOrder) => void
}
export function Ledger(props: Props) {
  return props.section === 'Positions' ? <PositionStatement {...props} /> : <OrderLedger {...props} />
}
function OrderLedger({ controls, quotes, onSelect, monitor, onReplace }: Props) {
  const { book } = controls
  const [ticker, setTicker] = useState('')
  const [status, filter] = useState('all')
  const [expanded, expand] = useState(false)
  const [sort, setSort] = useState<Sort | null>(null)
  const [group, groupBy] = useState<Group>('none')
  const [closed, collapse] = useState<string[]>([])
  const [review, cancelReview] = useState<PaperOrder[] | null>(null)
  const [cancelFailed, setFailed] = useState(false)
  const close = () => {
    cancelReview(null)
    setFailed(false)
  }
  const headers = orderHead
  const query = ticker.trim().toUpperCase()
  const orders = book.orders.filter(
    (o) => o.symbol.includes(query) && (status === 'all' || o.status === status),
  )
  if (sort) {
    const { field, dir } = sort
    orders.sort((a, b) => compare(orderValues(a)[field], orderValues(b)[field], dir))
  }
  const pending = orders.filter(isPending)
  const hasQueued = pending.some((o) => o.status === 'queued')
  const reviewSelection = (selection: PaperOrder[]) =>
    cancelReview(cancellationImpact(book.orders, selection))
  const details = (o: PaperOrder) =>
    o.bracket
      ?.map((t) => t.quantity + ' sh · ' + unitPrice(t.target) + ' / ' + unitPrice(t.stop))
      .join('   ')
  const title = (o: PaperOrder) =>
    o.batch
      ? orderSetLabel(o)
      : o.parentId
        ? 'OCO · ' + o.parentId.slice(0, 8)
        : o.bracket
          ? 'Entry · ' + o.id.slice(0, 8)
          : o.replaces
            ? 'Replacement'
            : null
  const rows = split(orders, group)
  const ruleSummary = (o: PaperOrder) => {
    if (!o.rules) return null
    const gaps =
      o.status === 'working'
        ? [...orderSymbols(o)].filter(
            (s) => !controls.available || quoteIssue(s, quotes.get(s), controls.asOf, book.source),
          )
        : []
    return (
      <small className="paper-legs paper-ledger-rules">
        {o.fillPrice != null && 'Limit ' + unitPrice(o.limitPrice) + ' · '}
        {describeRules(o.rules)}
        {gaps.length > 0 && <span className="paper-legs">No eligible quote · {gaps.join(', ')}</span>}
      </small>
    )
  }
  return (
    <>
      {monitor && (
        <div className="paper-activity" data-expanded={expanded}>
          <button
            type="button"
            className="paper-expand"
            aria-expanded={expanded}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            Filters{query ? ' · ' + query : ''}
            {status !== 'all' ? ' · ' + status : ''}
          </button>
          <input
            type="search"
            aria-label="Filter paper symbols"
            value={ticker}
            placeholder="Filter symbols"
            maxLength={20}
            onChange={(e) => setTicker(e.target.value)}
          />
          <select
            aria-label="Paper order status"
            value={status}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="all">All orders</option>
            <option value="working">Working</option>
            <option value="queued">Queued</option>
            <option value="filled">Filled</option>
            <option value="canceled">Canceled</option>
          </select>
          <select
            aria-label="Group paper orders"
            value={group}
            onChange={(e) => {
              groupBy(e.target.value as Group)
              collapse([])
            }}
          >
            <option value="none">No grouping</option>
            <option value="status">By status</option>
            <option value="symbol">By symbol</option>
            <option value="batch">By order set</option>
          </select>
          <button
            className="subtle"
            disabled={!pending.length || !controls.writable}
            onClick={() => reviewSelection(pending)}
          >
            {hasQueued ? 'Cancel pending' : 'Cancel working'} ({pending.length})
          </button>
          <span>{orders.length} shown</span>
        </div>
      )}
      <div className="ledger-scroll">
        <table className="ledger">
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th
                  key={h}
                  aria-sort={
                    sort?.field === i ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined
                  }
                >
                  {h && monitor ? (
                    <button
                      className="paper-sort"
                      aria-label={'Sort paper ' + h}
                      onClick={() =>
                        setSort(
                          sort?.field === i
                            ? sort.dir === 1
                              ? { field: i, dir: -1 }
                              : null
                            : { field: i, dir: 1 },
                        )
                      }
                    >
                      {h}
                      {sort?.field === i &&
                        (sort.dir === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                    </button>
                  ) : (
                    h
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([name, list]) => (
              <Fragment key={name}>
                {name && (
                  <tr className="paper-group">
                    <td colSpan={headers.length}>
                      <button
                        aria-expanded={!closed.includes(name)}
                        onClick={() =>
                          collapse(
                            closed.includes(name) ? closed.filter((n) => n !== name) : [...closed, name],
                          )
                        }
                      >
                        {closed.includes(name) ? <ChevronRight size={13} /> : <ChevronDown size={13} />}{' '}
                        {group === 'batch' && list[0].batch
                          ? SET_LABELS[list[0].batch.mode] + ' · ' + name.slice(0, 8)
                          : name}{' '}
                        · {list.length}
                      </button>
                      {group === 'batch' && list[0].batch && list.some(isPending) && (
                        <button
                          type="button"
                          className="row-link"
                          disabled={!controls.writable}
                          onClick={() =>
                            reviewSelection(
                              book.orders.filter((o) => o.batch?.id === name && isPending(o)),
                            )
                          }
                        >
                          Cancel set
                        </button>
                      )}
                    </td>
                  </tr>
                )}
                {!closed.includes(name) &&
                  list.map((o) => (
                    <tr key={o.id}>
                      <td>
                        <button className="row-link" onClick={() => onSelect(o.symbol)}>
                          {o.symbol}
                        </button>
                        {title(o) && <small className="paper-legs">{title(o)}</small>}
                      </td>
                      <td className={'row-label ' + (o.side === 'buy' ? 'positive' : 'negative')}>
                        {o.side}
                      </td>
                      <td>{o.quantity}</td>
                      <td className="row-label">
                        {orderNames[o.type]}
                        {(o.type !== 'market' || o.bracket || o.batch) && (
                          <small className="paper-legs">{o.tif === 'day' ? 'DAY' : 'GTC'}</small>
                        )}
                      </td>
                      <td title={orderTimes(o)}>
                        {o.fillPrice != null && o.type !== 'market' && o.type !== 'limit' ? (
                          <>
                            {unitPrice(o.fillPrice)}
                            <small className="paper-legs">{paperPrices(o)}</small>
                          </>
                        ) : (
                          paperPrices(o)
                        )}
                        {o.bracket && (
                          <small className="paper-legs">
                            {o.status === 'working'
                              ? 'Held exits'
                              : o.status === 'filled'
                                ? 'Triggered exits'
                                : 'Canceled exits'}{' '}
                            · {details(o)}
                          </small>
                        )}
                        {ruleSummary(o)}
                      </td>
                      <td className={'row-label' + (o.cancelReason ? ' paper-cancel-reason' : '')}>
                        {paperStatus(o)}
                      </td>
                      <td title={orderTimes(o)}>{timestamp(o.updatedAt).replace(' ET', '')}</td>
                      <td>
                        {isPending(o) && (
                          <div className="paper-order-actions">
                            {!o.batch && (
                              <button
                                className="row-link"
                                disabled={!controls.writable}
                                onClick={() => onReplace(o)}
                              >
                                Replace
                              </button>
                            )}
                            <button
                              className="row-link"
                              disabled={!controls.writable}
                              onClick={() => (o.batch ? reviewSelection([o]) : controls.cancel(o.id))}
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
        {!orders.length && (
          <div className="empty-state">
            <History size={17} />
            {book.orders.length ? 'No orders match these filters' : 'No simulated orders yet'}
          </div>
        )}
      </div>
      {review && (
        <Dialog
          title={
            review.some((o) => o.batch) ? 'Cancel pending paper orders?' : 'Cancel working paper orders?'
          }
          close={close}
        >
          <div className="modal-body">
            <p>
              {review.some((o) => o.batch)
                ? 'Cancel the listed orders and their queued dependents, including rows outside the current filters. Current holdings stay open.'
                : 'This releases the reservations on these ' +
                  review.length +
                  ' orders. Both exits in an OCO pair are removed. Current holdings stay open.'}
            </p>
            <CancellationList orders={review} />
            {cancelFailed && (
              <p role="alert">{controls.error ?? 'The order list changed. Review the orders again.'}</p>
            )}
            <div className="actions">
              <button className="subtle" onClick={close}>
                Back
              </button>
              <button
                className="action danger"
                disabled={!controls.writable}
                onClick={() => {
                  if (controls.cancelGroup(review)) close()
                  else setFailed(true)
                }}
              >
                Confirm paper cancellations
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}
