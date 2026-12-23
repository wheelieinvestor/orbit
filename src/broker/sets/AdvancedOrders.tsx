import { useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronRight, ListOrdered, Plus, X } from 'lucide-react'
import { indices, isSymbol } from '../../../shared/symbols.ts'
import { Dialog } from '../../components/Core.tsx'
import type { PaperProps } from '../../components/Paper.tsx'
import { money, shareValue, time, timestamp, unitPrice } from '../../lib/format.ts'
import {
  MAX_SET_ORDERS,
  SET_LABELS,
  confirmOrderSet,
  quoteIssue,
  reviewOrderSet,
  type OrderSetMode,
  type OrderSetReview,
  type PaperDraft,
} from '../engine.ts'
import { orderNames, paperStatus } from '../presentation.ts'
import './advanced.css'

export type Props = PaperProps & { selected: string; universe: string[]; openOrders: () => void }
const descriptions: Record<OrderSetMode, string> = {
  blast: 'Release every order together. Each fills or cancels independently.',
  all: 'When row 1 fills, release every remaining order together. Each then works independently.',
  sequence: 'Each fill releases the next row. Cancel a row to stop the remaining sequence.',
}
const types = ['market', 'limit', 'stop', 'stop-limit'] as const
type Row = {
  key: number
  symbol: string
  side: PaperDraft['side']
  type: (typeof types)[number]
  quantity: string
  limit: string
  stop: string
  tif: 'day' | 'gtc'
}
function createRow(symbol: string, key: number): Row {
  return { symbol, key, side: 'buy', type: 'market', quantity: '1', limit: '', stop: '', tif: 'day' }
}
const hasLimit = (row: Row) => row.type === 'limit' || row.type === 'stop-limit'
const hasStop = (row: Row) => row.type === 'stop' || row.type === 'stop-limit'
const priceInput = (value: string) =>
  /^(?:\d{1,8}(?:\.\d{0,4})?|\.\d{1,4})$/.test(value) ? Number(value) : NaN
function draft(row: Row): PaperDraft {
  return {
    symbol: row.symbol,
    side: row.side,
    type: row.type,
    tif: row.tif,
    quantity: /^\d{1,8}$/.test(row.quantity) ? Number(row.quantity) : NaN,
    limitPrice: hasLimit(row) ? priceInput(row.limit) : null,
    stopPrice: hasStop(row) ? priceInput(row.stop) : null,
  }
}
function trigger(mode: OrderSetMode, index: number) {
  return !index || mode === 'blast' ? 'At send' : 'After ' + (mode === 'all' ? 1 : index)
}
function problem(error: unknown) {
  return error instanceof Error ? error.message : 'Check this order set.'
}
export default function AdvancedOrders(props: Props) {
  return <SetDesk key={props.source} {...props} />
}
function SetDesk({ selected, source, universe, quotes, controls, openOrders }: Props) {
  const { book, asOf, writable } = controls
  const available = controls.available && book.source === source
  const listId = useId()
  const nextKey = useRef(3)
  const symbols = [...new Set([selected, ...quotes.keys(), ...universe])].filter(
    (s) => isSymbol(s) && !indices.has(s),
  )
  const loaded = symbols.filter((s) => quotes.has(s))
  const [mode, chooseMode] = useState<OrderSetMode>('blast')
  const [rows, setRows] = useState<Row[]>(() => {
    const first = symbols.includes(selected) ? selected : (loaded[0] ?? 'SPY')
    const second = loaded.find((s) => s !== first) ?? (first === 'SPY' ? 'QQQ' : 'SPY')
    return [createRow(first, 1), createRow(second, 2)]
  })
  const [review, reviewing] = useState<OrderSetReview | null>(null)
  const [failed, setFailed] = useState(false)
  const [sent, setSent] = useState('')
  function edit(next: Row[]) {
    setSent('')
    setRows(next)
  }
  function update(index: number, patch: Partial<Row>) {
    edit(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)))
  }
  function move(index: number, by: number) {
    const next = rows.slice()
    next.splice(index + by, 0, ...next.splice(index, 1))
    edit(next)
  }
  function add() {
    if (rows.length >= MAX_SET_ORDERS) return
    const symbol = loaded.find((s) => !rows.some((r) => r.symbol === s)) ?? ''
    edit([...rows, createRow(symbol, nextKey.current++)])
  }
  let proposal: OrderSetReview | undefined
  let issue = ''
  try {
    proposal = reviewOrderSet(book, mode, rows.map(draft), quotes, asOf, available)
  } catch (error) {
    issue = problem(error)
  }
  if (!writable) issue = controls.error ?? 'Waiting for paper account access.'
  let changed = ''
  if (review) {
    try {
      confirmOrderSet(book, review, quotes, asOf, available, 'review', 1)
    } catch (error) {
      changed = problem(error)
    }
    if (!writable || failed) changed = controls.error ?? 'The paper account changed. Review again.'
  }
  function confirm() {
    if (!review || changed) return
    if (controls.submitSet(review)) {
      setSent(SET_LABELS[review.mode] + ' · ' + review.entries.length + ' paper orders submitted.')
      reviewing(null)
    } else setFailed(true)
  }
  function startReview() {
    if (proposal && !issue) {
      setFailed(false)
      reviewing(proposal)
    }
  }
  const cash = money(book.cash - book.reserved)
  return (
    <section className="ao-desk" aria-label="Advanced Orders">
      <header className="ao-bar">
        <ListOrdered size={16} aria-hidden />
        <h2>Advanced Orders</h2>
        <span className="paper-badge">PAPER</span>
        <button type="button" className="ao-link" onClick={openOrders}>
          View orders <ChevronRight size={14} />
        </button>
      </header>
      <div className="ao-scroll">
        <div className="ao-setup">
          <div role="group" aria-label="Order set type" className="ao-modes">
            {(Object.keys(SET_LABELS) as OrderSetMode[]).map((key) => (
              <button
                type="button"
                key={key}
                aria-pressed={key === mode}
                onClick={() => {
                  setSent('')
                  chooseMode(key)
                }}
              >
                {SET_LABELS[key]}
              </button>
            ))}
          </div>
          <p>{descriptions[mode]}</p>
        </div>
        <datalist id={listId}>
          {symbols.map((symbol) => (
            <option key={symbol} value={symbol} />
          ))}
        </datalist>
        <div className="ao-column-head" aria-hidden>
          <span>Row</span>
          <span>Symbol</span>
          <span>Side</span>
          <span>Shares</span>
          <span>Order type</span>
          <span>Limit</span>
          <span>Stop</span>
          <span>TIF</span>
          <span>Manage</span>
        </div>
        {rows.map((row, index) => {
          const n = index + 1
          const quote = quotes.get(row.symbol)
          const ready = available && !quoteIssue(row.symbol, quote, asOf, source)
          const label = (name: string) => 'Row ' + n + ' ' + name
          const result = proposal?.results[index]
          return (
            <div
              key={row.key}
              role="group"
              aria-label={'Order ' + n}
              className="ao-order"
              data-side={row.side}
            >
              <div className="ao-line">
                <strong className="ao-marker">{n}</strong>
                <label className="ao-symbol">
                  <span>Symbol</span>
                  <input
                    value={row.symbol}
                    aria-label={label('symbol')}
                    list={listId}
                    maxLength={20}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    placeholder="Ticker"
                    onChange={(e) => update(index, { symbol: e.target.value.trim().toUpperCase() })}
                  />
                </label>
                <label className="ao-side">
                  <span>Side</span>
                  <select
                    value={row.side}
                    aria-label={label('side')}
                    onChange={(e) => update(index, { side: e.target.value as Row['side'] })}
                  >
                    <option value="buy">BUY</option>
                    <option value="sell">SELL</option>
                  </select>
                </label>
                <label className="ao-qty">
                  <span>Shares</span>
                  <input
                    inputMode="numeric"
                    maxLength={15}
                    value={row.quantity}
                    aria-label={label('shares')}
                    onChange={(e) => update(index, { quantity: e.target.value })}
                  />
                </label>
                <label className="ao-type">
                  <span>Order type</span>
                  <select
                    value={row.type}
                    aria-label={label('order type')}
                    onChange={(e) => update(index, { type: e.target.value as Row['type'] })}
                  >
                    {types.map((t) => (
                      <option key={t} value={t}>
                        {orderNames[t]}
                      </option>
                    ))}
                  </select>
                </label>
                {(['limit', 'stop'] as const).map((field) => {
                  const enabled = field === 'limit' ? hasLimit(row) : hasStop(row)
                  return (
                    <label key={field} className={'ao-' + field}>
                      <span>{field === 'limit' ? 'Limit' : 'Stop'}</span>
                      <input
                        inputMode="decimal"
                        maxLength={18}
                        disabled={!enabled}
                        placeholder={enabled ? '0.00' : '—'}
                        value={enabled ? row[field] : ''}
                        aria-label={label(field)}
                        onChange={(e) => update(index, { [field]: e.target.value })}
                      />
                    </label>
                  )
                })}
                <label className="ao-tif">
                  <span>TIF</span>
                  <select
                    value={row.tif}
                    aria-label={label('duration')}
                    onChange={(e) => update(index, { tif: e.target.value as Row['tif'] })}
                  >
                    <option value="day">DAY</option>
                    <option value="gtc">GTC</option>
                  </select>
                </label>
                <div className="ao-manage">
                  <button
                    type="button"
                    disabled={!index}
                    aria-label={'Move row ' + n + ' up'}
                    title="Move up"
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp size={14} />
                  </button>
                  <button
                    type="button"
                    disabled={index === rows.length - 1}
                    aria-label={'Move row ' + n + ' down'}
                    title="Move down"
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    disabled={rows.length <= 2}
                    aria-label={'Remove row ' + n}
                    title="Remove"
                    onClick={() => edit(rows.filter((r) => r !== row))}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
              <div className="ao-tape">
                <strong>{trigger(mode, index)}</strong>
                {ready ? (
                  <>
                    {(['bid', 'ask'] as const).map((side) => (
                      <button
                        type="button"
                        key={side}
                        className="ao-price"
                        title="Use as limit price"
                        aria-label={label('use ' + side + ' as limit')}
                        onClick={() =>
                          update(index, {
                            type: hasStop(row) ? 'stop-limit' : 'limit',
                            limit: String(quote![side]),
                          })
                        }
                      >
                        {side === 'bid' ? 'Bid' : 'Ask'} <b>{unitPrice(quote?.[side])}</b>
                      </button>
                    ))}
                    <span>{time(row.side === 'buy' ? quote?.askTime : quote?.bidTime)}</span>
                  </>
                ) : (
                  <span className="ao-warning">
                    {available ? 'No eligible quote · Use a loaded stock or ETF.' : 'Quotes paused'}
                  </span>
                )}
                {result && (
                  <span className="ao-preview">
                    {result.status === 'filled'
                      ? 'Fill near ' + shareValue(result.fillPrice)
                      : result.status === 'working'
                        ? 'Working'
                        : paperStatus(result)}
                  </span>
                )}
              </div>
            </div>
          )
        })}
        <div className="ao-add">
          <button type="button" disabled={rows.length >= MAX_SET_ORDERS} onClick={add}>
            <Plus size={14} /> Add order
          </button>
          <span>
            {rows.length} / {MAX_SET_ORDERS} rows
          </span>
        </div>
        <div className="ao-summary">
          <h3>Paper buying power</h3>
          <dl>
            <div>
              <dt>Available now</dt>
              <dd>{cash}</dd>
            </div>
            <div>
              <dt>Already reserved</dt>
              <dd>{money(book.reserved)}</dd>
            </div>
            <div>
              <dt>After estimated fills</dt>
              <dd>{money(proposal?.projectedCash)}</dd>
            </div>
          </dl>
          <p>
            Queued rows reserve nothing until release. If a row loses funding, it and its dependents
            cancel. Estimates use current quotes, limits or stops. Fills can differ.
          </p>
          <p>
            {source === 'demo'
              ? 'The demo clock is fixed.'
              : 'Paper fills require fresh regular-session quotes.'}{' '}
            Only an open, visible desk can process orders. DAY ends at the regular close.
          </p>
        </div>
      </div>
      <footer className="ao-footer">
        {sent ? (
          <p role="status" className="positive">
            {sent}
          </p>
        ) : issue ? (
          <p role="status" className="ao-warning">
            {issue}
          </p>
        ) : (
          <p>Local simulation · No broker orders</p>
        )}
        {sent ? (
          <button type="button" className="subtle" onClick={() => setSent('')}>
            Edit set
          </button>
        ) : (
          <button type="button" className="action" disabled={!!issue || !proposal} onClick={startReview}>
            Review paper set
          </button>
        )}
      </footer>
      {review && (
        <Dialog title="Review paper order set" close={() => reviewing(null)} wide>
          <div className="modal-body ao-review">
            <h3>
              {SET_LABELS[review.mode]} · {review.entries.length} orders
            </h3>
            <p>
              {descriptions[review.mode]} {timestamp(review.time)}
            </p>
            <ol>
              {review.entries.map(({ draft: d, reference, quotedAt }, i) => (
                <li key={i}>
                  <strong className={d.side === 'buy' ? 'positive' : 'negative'}>
                    {d.side.toUpperCase()} {d.quantity} {d.symbol}
                  </strong>
                  {' · ' +
                    orderNames[d.type] +
                    (d.limitPrice != null ? ' · Limit ' + shareValue(d.limitPrice) : '') +
                    (d.stopPrice != null ? ' · Stop ' + shareValue(d.stopPrice) : '') +
                    ' · ' +
                    (d.tif ?? 'gtc').toUpperCase()}
                  <small>
                    {trigger(review.mode, i)} · {d.side === 'buy' ? 'Ask' : 'Bid'}{' '}
                    {shareValue(reference)} at {time(quotedAt)} ET ·{' '}
                    {review.results[i].status === 'filled'
                      ? 'Estimated fill'
                      : paperStatus(review.results[i])}
                  </small>
                </li>
              ))}
            </ol>
            <p>
              Estimated available cash after all fills <b>{money(review.projectedCash)}</b>. Queued
              orders need a fresh quote and available funds at release. DAY starts when you submit the
              set.
            </p>
            <p>Local paper simulation only. No broker orders.</p>
            {changed && (
              <p role="alert" className="ao-warning">
                {changed}
              </p>
            )}
            <div className="actions">
              <button type="button" className="subtle" onClick={() => reviewing(null)}>
                Back
              </button>
              {changed ? (
                <button
                  type="button"
                  className="action"
                  disabled={!proposal || !!issue}
                  onClick={startReview}
                >
                  Refresh review
                </button>
              ) : (
                <button type="button" className="action" onClick={confirm}>
                  Confirm paper set
                </button>
              )}
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}
