import { useViewDocument, OrderGadgetScope } from './viewDocument.ts'
import { useContext, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Panel } from './Panel.tsx'
import { loadPanel } from './loadPanel.tsx'
import './paperConditions.css'
import { orderNames, paperPrices, ticketDetail } from '../broker/presentation.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import {
  amendDraft,
  isTrailing,
  isStopLimit,
  quoteIssue,
  supportsBracket,
  replacementBasis,
  type PaperOrder,
} from '../broker/engine.ts'
import { readPreferences, exitLevels, type ExitFields } from '../broker/templates.ts'
import { ExitEditor, TicketSettings } from '../broker/TicketExtras.tsx'
import { describeRules } from '../broker/rules.ts'
import { SymbolActions } from '../broker/SymbolActions.tsx'
import type { TicketDraft, TicketFields } from '../broker/ticketDraft.ts'
import {
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Minus,
  PanelRightClose,
  Plus,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import { markBook, preview, type PaperControls, type PaperDraft } from '../broker/index.ts'
import { compact, money, now, unitPrice, shareValue, timestamp, tone, valid } from '../lib/format.ts'
import { offline, providerLabel } from '../lib/data.ts'
import { Dialog, IconButton, ErrorPanel } from './Core.tsx'

const OrderRulesEditor = lazy(async () => ({
  default: (await import('../broker/OrderRulesEditor.tsx')).OrderRulesEditor,
}))
const Ledger = loadPanel('paper activity', async () => (await import('../broker/Ledger.tsx')).Ledger)
const OptionLots = loadPanel(
  'paper option positions',
  async () => (await import('../broker/OptionLots.tsx')).OptionLots,
)
const PriceLadder = lazy(async () => ({ default: (await import('../ladder/index.ts')).PriceLadder }))

export interface PaperProps {
  controls: PaperControls
  source: Source
  quotes: Map<string, Quote>
  onSelect: (s: string) => void
}
export type StageQuote = { side: 'buy' | 'sell'; price: number; symbol: string; quantity?: number }
type TicketProps = PaperProps & {
  memory?: TicketDraft
  onAdvanced?: () => void
  shortcutsEnabled?: boolean
  staged?: StageQuote
  onConsumed?: () => void
  replacing?: PaperOrder
  floating: boolean
  ladder: boolean
  ladderStreamSymbol?: string | null
  onMode: (ladder: boolean) => void
  symbol: string
  asOf: number
  available: boolean
  onHide: () => void
  onMonitor: () => void
  notify: (s: string) => void
}
function PriceField({
  id,
  label,
  value,
  change,
}: {
  id: string
  label: string
  value: string
  change: (value: string) => void
}) {
  return (
    <div className="ticket-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        inputMode="decimal"
        autoComplete="off"
        value={value}
        onChange={(e) => {
          if (/^\d{0,8}(\.\d{0,4})?$/.test(e.target.value)) change(e.target.value)
        }}
      />
    </div>
  )
}

export function Ticket(props: TicketProps) {
  return <PaperTicket key={props.source + '-' + props.symbol} {...props} />
}
function PaperTicket({
  memory,
  onAdvanced,
  shortcutsEnabled = true,
  staged,
  onConsumed,
  floating,
  ladder,
  ladderStreamSymbol,
  onMode,
  controls,
  source,
  symbol,
  quotes,
  asOf,
  available,
  onHide,
  onMonitor,
  notify,
  replacing,
}: TicketProps) {
  const owner = useViewDocument()
  const gadget = useContext(OrderGadgetScope)
  const selected = quotes.get(symbol)
  const q = selected?.symbol === symbol ? selected : undefined
  const [prefs, savePrefs, prefsFailed] = useDeskValue('paper.preferences.' + source, readPreferences)
  const initial = replacing ? amendDraft(replacing) : undefined
  const [pending] = useState(() =>
    replacing || gadget || staged ? undefined : memory?.read(source, symbol),
  )
  const [side, setSide] = useState<PaperDraft['side']>(
    pending?.side ?? initial?.side ?? (prefs.type === 'oco' ? 'sell' : 'buy'),
  )
  const [kind, orderType] = useState<PaperDraft['type']>(pending?.kind ?? initial?.type ?? prefs.type)
  const [qty, setQty] = useState(pending?.qty ?? String(initial?.quantity ?? prefs.size))
  const [limit, setLimit] = useState(
    pending?.limit ?? String(initial?.limitPrice ?? (kind === 'limit' ? (q?.ask ?? '') : '')),
  )
  const [stop, setStop] = useState(pending?.stop ?? String(initial?.stopPrice ?? ''))
  const [trail, setTrail] = useState(pending?.trail ?? String(initial?.trailAmount ?? ''))
  const [trailUnit, setTrailUnit] = useState<NonNullable<PaperDraft['trailUnit']>>(
    pending?.trailUnit ?? initial?.trailUnit ?? 'dollars',
  )
  const [offset, setOffset] = useState(pending?.offset ?? String(initial?.limitOffset ?? ''))
  const [exits, setExits] = useState<ExitFields[]>(
    () => pending?.exits ?? (initial ? exitLevels(initial) : []),
  )
  const [rules, setRules] = useState(pending?.rules ?? initial?.rules)
  const [editingRules, editRules] = useState(false)
  const [duration, setDuration] = useState(
    pending?.duration ?? (replacing ? (initial?.tif ?? 'gtc') : prefs.tif),
  )
  const fields = useMemo<TicketFields>(
    () => ({ side, kind, qty, limit, stop, trail, trailUnit, offset, exits, rules, duration }),
    [side, kind, qty, limit, stop, trail, trailUnit, offset, exits, rules, duration],
  )
  const signature = useMemo(() => JSON.stringify(fields), [fields])
  const baseline = useRef(pending ? null : signature)
  useLayoutEffect(() => {
    if (!memory || replacing || gadget || staged) return
    memory.update(signature === baseline.current ? undefined : fields)
  }, [memory, replacing, gadget, staged, fields, signature])
  const [review, setReview] = useState<string | null>(null)
  const lockedQty = !!replacing?.parentId
  const prefix = replacing ? 'amend-' : gadget ? 'gadget-' : ''
  const [help, showHelp] = useState(false)
  const [localError, setError] = useState('')
  const hasLimit = kind === 'limit' || kind === 'stop-limit' || kind === 'oco'
  const hasStop = kind === 'stop' || kind === 'stop-limit' || kind === 'oco'
  const trailing = kind === 'trailing' || kind === 'trailing-limit'
  const advanced = hasStop || trailing
  const draft: PaperDraft = {
    symbol,
    quantity: Number(qty),
    type: kind,
    side,
    ...(hasLimit ? { limitPrice: Number(limit) } : {}),
    ...(hasStop ? { stopPrice: Number(stop) } : {}),
    ...(trailing ? { trailAmount: Number(trail), trailUnit } : {}),
    ...(kind === 'trailing-limit' ? { limitOffset: offset.trim() === '' ? NaN : Number(offset) } : {}),
    ...(kind !== 'market' || exits.length ? { tif: duration } : {}),
    ...(rules ? { rules } : {}),
    ...(exits.length
      ? {
          bracket: exits.map((r) => ({
            quantity: Number(exits.length === 1 ? qty : r.quantity),
            target: Number(r.target),
            stop: Number(r.stop),
          })),
        }
      : {}),
  }
  function loadDraft(d: PaperDraft) {
    setSide(d.side)
    orderType(d.type)
    setQty(String(d.quantity))
    setLimit(String(d.limitPrice ?? ''))
    setStop(String(d.stopPrice ?? ''))
    setTrail(String(d.trailAmount ?? ''))
    setTrailUnit(d.trailUnit ?? 'dollars')
    setDuration(d.tif ?? prefs.tif)
    setOffset(String(d.limitOffset ?? ''))
    setExits(exitLevels(d))
    setRules(d.rules)
    editRules(false)
    setReview(null)
    setError('')
  }
  useEffect(() => {
    if (!staged) return
    if (staged.symbol === symbol) {
      if (
        staged.quantity !== undefined &&
        Number.isSafeInteger(staged.quantity) &&
        staged.quantity > 0 &&
        staged.quantity <= 99_999_999
      )
        setQty(String(staged.quantity))
      setSide(staged.side)
      orderType('limit')
      setLimit(String(staged.price))
      setExits([])
      setRules(undefined)
      editRules(false)
      setReview(null)
      setError('')
    }
    onConsumed?.()
  }, [staged, symbol, onConsumed])
  const { book } = controls
  const held = book.positions.find((p) => p.symbol === symbol)
  const marked =
    ladder && held ? markBook(book, quotes).positions.find((p) => p.symbol === symbol) : undefined
  const workingCount = book.orders.filter((o) => o.status === 'working' && o.symbol === symbol).length
  const queued = book.orders.filter((o) => o.status === 'queued')
  const free = (held?.quantity ?? 0) - (held?.reserved ?? 0)
  let basis = book
  let amendError = ''
  if (replacing) {
    try {
      if (!book.orders.includes(replacing))
        throw new Error('The order changed. Close this window and review the latest terms.')
      basis = replacementBasis(book, replacing.id, draft, asOf)
    } catch (err) {
      amendError = err instanceof Error ? err.message : 'Check the original order.'
    }
  }
  const check = preview(basis, draft, q, asOf, source)
  const fingerprint = JSON.stringify([
    draft,
    check.willFill,
    check.price,
    check.initialStop,
    check.initialLimit,
  ])
  const changed = !!review && review !== fingerprint
  const buy = side === 'buy'
  const label = buy ? 'Buy' : 'Sell'
  const sideMark = q?.closeDate ? q.last : buy ? q?.ask : q?.bid
  const quantity = Number(qty)
  const priceBasis = kind === 'market' ? sideMark : kind === 'limit' ? Number(limit) : null
  const estimate =
    valid(priceBasis) && priceBasis > 0 && Number.isSafeInteger(quantity) && quantity > 0
      ? priceBasis * quantity
      : null
  const valueLabel =
    kind === 'oco'
      ? 'At profit target'
      : isStopLimit(draft)
        ? 'At limit'
        : advanced
          ? 'At initial stop'
          : q?.closeDate && kind === 'market'
            ? 'Value at close'
            : buy
              ? 'Est. cost'
              : 'Est. proceeds'
  const canAct = !changed && !amendError && check.ok && available && controls.writable
  const error =
    amendError ||
    controls.error ||
    localError ||
    (!available ? 'Waiting for a current quote.' : check.error)
  useEffect(() => {
    if (!shortcutsEnabled) return
    function hotkey(event: KeyboardEvent) {
      if (
        !event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.defaultPrevented ||
        event.repeat ||
        !['KeyB', 'KeyS'].includes(event.code) ||
        owner.querySelector('dialog[open],.flyout,.ct-chart-pop') ||
        (event.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable=true]')
      )
        return
      event.preventDefault()
      const side = event.code === 'KeyB' ? 'buy' : 'sell'
      const price = side === 'buy' ? q?.ask : q?.bid
      if (
        !available ||
        !valid(price) ||
        quoteIssue(symbol, q, source !== 'demo' ? now() : asOf, source)
      ) {
        notify('Wait for a current quote before staging a limit.')
        return
      }
      setSide(side)
      orderType('limit')
      setLimit(String(price))
      setExits([])
      setRules(undefined)
      setReview(null)
      setError('')
      onMode(false)
    }
    owner.addEventListener('keydown', hotkey)
    return () => owner.removeEventListener('keydown', hotkey)
  }, [q, onMode, available, notify, symbol, asOf, source, owner, shortcutsEnabled])
  function send() {
    if (!canAct) return
    if (!review) {
      setReview(fingerprint)
      return
    }
    if (replacing ? controls.replace(replacing, draft) : controls.submit(draft)) {
      baseline.current = signature
      memory?.clear()
      notify(
        check.willFill
          ? 'Paper fill · ' + label + ' ' + qty + ' ' + symbol + ' at ' + shareValue(check.price)
          : 'Working paper ' +
              (kind === 'oco' ? 'OCO exit' : orderNames[kind].toLowerCase()) +
              ' · ' +
              symbol +
              (kind === 'limit'
                ? ' at ' + shareValue(draft.limitPrice)
                : ' · Stop ' + shareValue(check.initialStop)),
      )
      setReview(null)
      if (replacing) onHide()
      setError('')
    } else {
      setReview(null)
      setError('Unable to submit. Check the latest quote and paper balance.')
    }
  }
  return (
    <aside
      className={'ticket' + (replacing ? ' paper-replacing' : '')}
      aria-label={replacing ? 'Replacement ticket' : 'Paper order ticket'}
    >
      {!replacing && (
        <>
          <div className="ticket-head">
            <strong>{floating ? symbol : ladder ? 'Active Trader' : 'Order entry'}</strong>
            <span className="paper-badge">PAPER</span>
            <IconButton label="Paper trading details" onClick={() => showHelp(true)}>
              <CircleHelp size={15} />
            </IconButton>
            <IconButton label="Hide order entry" onClick={onHide}>
              <PanelRightClose size={16} />
            </IconButton>
          </div>
          <div className="ticket-mode">
            <button type="button" aria-pressed={!ladder} onClick={() => onMode(false)}>
              Ticket
            </button>
            <button type="button" aria-pressed={ladder} onClick={() => onMode(true)}>
              Price ladder
            </button>
            {onAdvanced && (
              <button type="button" onClick={onAdvanced} aria-label="Open advanced orders">
                Advanced
              </button>
            )}
          </div>
        </>
      )}
      {ladder ? (
        <Panel name="Active Trader">
          <PriceLadder
            symbol={symbol}
            source={source}
            asOf={asOf}
            quote={q ?? null}
            orders={book.orders}
            active={{
              quantity: qty,
              setQuantity: setQty,
              free,
              available,
              mark: held ? (marked?.unrealized ?? null) : 0,
              position: marked,
              streamSymbol: gadget ? (ladderStreamSymbol ?? null) : symbol,
              count: workingCount,
              actions: (
                <SymbolActions
                  controls={controls}
                  symbol={symbol}
                  quote={q}
                  ladder={{
                    held: !!held,
                    working: workingCount > 0 || queued.some((o) => o.symbol === symbol),
                  }}
                />
              ),
              working: onMonitor,
            }}
            onStage={(newSide, level, mode, tiers) => {
              setSide(newSide)
              orderType(
                mode === 'stop' ? 'stop' : mode === 'market' || mode === 'close' ? 'market' : 'limit',
              )
              setLimit(mode === 'limit' || tiers?.length ? String(level) : '')
              setStop(mode === 'stop' ? String(level) : '')
              if (mode === 'close') setQty(String(free))
              setExits(tiers ?? [])
              setRules(undefined)
              setReview(null)
              setError('')
              onMode(false)
            }}
          />
        </Panel>
      ) : (
        <div className="ticket-scroll">
          <div className="top-book">
            {q?.closeDate ? (
              <>
                <div className="book-half bid">
                  <div>Previous close</div>
                  <b>{unitPrice(q.previousClose)}</b>
                </div>
                <div className="book-half closed-book">
                  <div>Session close</div>
                  <b>{unitPrice(q.last)}</b>
                </div>
              </>
            ) : (
              (['bid', 'ask'] as const).map((k) => (
                <div
                  className={'book-half ' + k}
                  key={k}
                  title={timestamp(q?.[(k + 'Time') as 'bidTime' | 'askTime'])}
                >
                  <div>
                    <span>{k === 'bid' ? 'Bid' : 'Ask'}</span>
                    <span>× {compact(q?.[k === 'bid' ? 'bidSize' : 'askSize'])}</span>
                  </div>
                  <b>{unitPrice(q?.[k])}</b>
                </div>
              ))
            )}
          </div>
          <div className="ticket-body">
            {replacing ? (
              <p className="paper-condition">
                Replacing {replacing.side} {replacing.quantity} {symbol} · {orderNames[replacing.type]} ·{' '}
                {paperPrices(replacing)}. The current order stays active until you confirm.{' '}
                {isTrailing(draft) && 'A replacement starts a new trail from the current quote.'}
              </p>
            ) : (
              <TicketSettings
                prefs={prefs}
                save={savePrefs}
                failed={prefsFailed}
                order={draft}
                valid={check.ok}
                load={loadDraft}
              />
            )}
            <div className="ticket-side">
              {(['buy', 'sell'] as const).map((x) => (
                <button
                  type="button"
                  key={x}
                  aria-pressed={x === side}
                  disabled={!!replacing || (kind === 'oco' && x === 'buy')}
                  title={kind === 'oco' && x === 'buy' ? 'OCO exits sell existing shares.' : undefined}
                  className={x}
                  onClick={() => {
                    if (side !== x && advanced) {
                      setStop('')
                      setLimit('')
                    }
                    setSide(x)
                    if (x !== side) {
                      setExits([])
                      setRules(undefined)
                    }
                    setError('')
                    if (kind === 'limit' && side !== x)
                      setLimit(String((x === 'buy' ? q?.ask : q?.bid) ?? ''))
                  }}
                >
                  {x === 'buy' ? 'Buy' : 'Sell'}
                </button>
              ))}
            </div>
            <div className="ticket-field">
              <label htmlFor={prefix + 'qty'}>Quantity</label>
              <div className="number-entry">
                <IconButton
                  label="Decrease quantity"
                  disabled={lockedQty}
                  onClick={() => setQty(String(Math.max(1, quantity - prefs.increment)))}
                >
                  <Minus size={14} />
                </IconButton>
                <input
                  id={prefix + 'qty'}
                  disabled={lockedQty}
                  inputMode="numeric"
                  value={qty}
                  onChange={(e) => {
                    if (/^\d{0,8}$/.test(e.target.value)) {
                      setQty(e.target.value)
                      setError('')
                    }
                  }}
                />
                <IconButton
                  label="Increase quantity"
                  disabled={lockedQty}
                  onClick={() => setQty(String(Math.min(99999999, quantity + prefs.increment)))}
                >
                  <Plus size={14} />
                </IconButton>
              </div>
            </div>
            <div className="quick-sizes">
              {[1, 10, 50, 100].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-pressed={n === quantity}
                  disabled={lockedQty}
                  onClick={() => {
                    setQty(String(n))
                    setError('')
                  }}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="ticket-field">
              <label htmlFor={prefix + 'order-type'}>Order type</label>
              <select
                id={prefix + 'order-type'}
                disabled={!!replacing}
                value={kind}
                onChange={(e) => {
                  const next = e.target.value as PaperDraft['type']
                  orderType(next)
                  if (next === 'oco') setSide('sell')
                  setLimit(next === 'limit' ? String(sideMark ?? '') : '')
                  setStop('')
                  setTrail('')
                  setOffset('')
                  setExits([])
                  setRules(undefined)
                  setError('')
                }}
              >
                {Object.entries(orderNames).map(([value, name]) => (
                  <option key={value} value={value}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
            {hasStop && (
              <PriceField
                id={prefix + 'paper-stop'}
                label="Stop price"
                value={stop}
                change={(n) => {
                  setStop(n)
                  setError('')
                }}
              />
            )}
            {hasLimit && (
              <PriceField
                id={prefix + 'limit'}
                label={kind === 'oco' ? 'Profit target' : 'Limit price'}
                value={limit}
                change={(n) => {
                  setLimit(n)
                  setError('')
                }}
              />
            )}
            {trailing && (
              <>
                <div className="ticket-field">
                  <label htmlFor={prefix + 'paper-trail-unit'}>Trail unit</label>
                  <select
                    id={prefix + 'paper-trail-unit'}
                    value={trailUnit}
                    onChange={(e) => {
                      setTrailUnit(e.target.value === 'percent' ? 'percent' : 'dollars')
                      setTrail('')
                      setError('')
                    }}
                  >
                    <option value="dollars">Dollars ($)</option>
                    <option value="percent">Percent (%)</option>
                  </select>
                </div>
                <PriceField
                  id={prefix + 'paper-trail'}
                  label="Trail amount"
                  value={trail}
                  change={(n) => {
                    setTrail(n)
                    setError('')
                  }}
                />
                {kind === 'trailing-limit' && (
                  <PriceField
                    id={prefix + 'limit-offset'}
                    label="Limit offset ($)"
                    value={offset}
                    change={(x) => {
                      setOffset(x)
                      setError('')
                    }}
                  />
                )}
              </>
            )}
            {advanced && (
              <div className="paper-condition">
                {kind === 'oco'
                  ? 'Sell held shares once. Either exit cancels the other.'
                  : kind === 'stop-limit'
                    ? 'A ' +
                      (buy ? 'rising ask' : 'falling bid') +
                      ' activates the limit. A fill is not guaranteed.'
                    : trailing
                      ? 'Tracks the ' + (buy ? 'lowest ask' : 'highest bid') + '. '
                      : (buy ? 'Ask at or above' : 'Bid at or below') +
                        ' the stop triggers a market order.'}
                {trailing && <b>Initial stop {shareValue(check.initialStop)}</b>}
                {kind === 'trailing-limit' && (
                  <> · Limit {shareValue(check.initialLimit)}. Both freeze at the trigger.</>
                )}
              </div>
            )}
            {supportsBracket(draft) && (!replacing || replacing.bracket) && (
              <ExitEditor
                quantity={quantity}
                rows={exits}
                change={(rows) => {
                  setExits(rows)
                  setError('')
                }}
                locked={!!replacing}
              />
            )}
            {kind === 'market' && !exits.length ? (
              <div className="ticket-line">
                <span>Time in force</span>
                <b>Immediate</b>
              </div>
            ) : (
              <div className="ticket-field">
                <label htmlFor={prefix + 'paper-tif'}>
                  {kind === 'market' ? 'Exit duration' : 'Time in force'}
                </label>
                <select
                  id={prefix + 'paper-tif'}
                  value={duration}
                  onChange={(e) => setDuration(e.target.value === 'day' ? 'day' : 'gtc')}
                >
                  <option value="gtc">GTC</option>
                  <option value="day">DAY</option>
                </select>
              </div>
            )}
            {kind === 'limit' && !exits.length && (
              <div className="paper-rules-link">
                <button type="button" aria-haspopup="dialog" onClick={() => editRules(true)}>
                  <Settings size={14} /> {rules ? 'Edit order rules' : 'Order rules'}
                </button>
                {rules && <div className="paper-condition">{describeRules(rules)}</div>}
              </div>
            )}
            <div className="ticket-sum">
              <div className="ticket-line">
                <span>{valueLabel}</span>
                <b>{money(check.total ?? estimate)}</b>
              </div>
              {kind === 'oco' && (
                <div className="ticket-line">
                  <span>At stop</span>
                  <b>{money(check.initialStop != null ? check.initialStop * quantity : null)}</b>
                </div>
              )}
              <div className="ticket-line">
                <span>{buy ? 'Paper cash available' : 'Shares available'}</span>
                <b>{buy ? money(check.availableCash) : check.availableQuantity}</b>
              </div>
            </div>
            <button disabled={!canAct} className={'review-order ' + side} onClick={send}>
              {replacing ? 'Review replacement' : 'Review paper ' + side + ' · ' + symbol}
            </button>
            {error && <p className="ticket-hint">{error}</p>}
            {replacing ? (
              <button className="subtle" onClick={onHide}>
                Keep current order
              </button>
            ) : (
              <div className="ticket-foot">
                <div className="ticket-line">
                  <span>Paper position</span>
                  <b>{book.positions.find((p) => p.symbol === symbol)?.quantity ?? 0} sh</b>
                </div>
                <div className="ticket-line">
                  <span>Open orders</span>
                  <button className="text-action" onClick={onMonitor}>
                    {book.orders.filter((o) => o.status === 'working').length} working
                    {queued.length > 0 && ' · ' + queued.length + ' queued'}
                  </button>
                </div>
              </div>
            )}
          </div>
          <p className="paper-disclosure">Local simulation · No broker orders</p>
        </div>
      )}
      {editingRules && (
        <Panel name="Order rules" close={() => editRules(false)}>
          <OrderRulesEditor
            draft={draft}
            quotes={quotes}
            source={source}
            asOf={asOf}
            close={() => editRules(false)}
            save={(value) => {
              setRules(value)
              editRules(false)
              setReview(null)
              setError('')
            }}
          />
        </Panel>
      )}
      {review && (
        <Dialog
          title={replacing ? 'Review paper replacement' : 'Review paper order'}
          close={() => setReview(null)}
        >
          <div className="modal-body">
            <h3 className={buy ? 'positive' : 'negative'}>
              {label} {qty} {symbol} · {advanced ? orderNames[kind] : kind}
              {kind === 'limit' ? ' at ' + shareValue(draft.limitPrice) : ''}
            </h3>
            <p>
              {check.willFill
                ? 'Current simulated fill at ' +
                  shareValue(check.price) +
                  ' for ' +
                  money(check.total) +
                  '.'
                : check.ok
                  ? ticketDetail(draft, check.initialStop, check.initialLimit)
                  : error}
            </p>
            {draft.rules && check.ok && (
              <p>
                {buy
                  ? 'Reserves ' + money(check.total) + ' in paper cash.'
                  : 'Reserves ' + qty + ' shares.'}{' '}
                The first qualifying quote can activate and fill this limit immediately. Missing or stale
                quotes cannot trigger it. Only a visible desk checks rules.
                {draft.rules.cancelWhen &&
                  ' Cancellation takes priority, including before the submit time. A missing cancel quote pauses activation and fills.'}
                {source === 'demo' && (draft.rules.submitAt || draft.rules.cancelAt)
                  ? ' Demo time is frozen.'
                  : ''}
              </p>
            )}
            {advanced && check.ok && (
              <p>
                {buy
                  ? 'Reserves ' + money(check.total) + ' in paper cash.'
                  : 'Reserves ' + qty + ' shares' + (kind === 'oco' ? ' across both exits.' : '.')}
                {!isStopLimit(draft) && ' The fill can differ from the stop.'}
                {buy && !isStopLimit(draft) && ' An unfunded price gap cancels this order.'} Only checked
                while this feed is open and visible.
              </p>
            )}
            {replacing && (
              <p>
                Confirming cancels and replaces the original order in one step.{' '}
                {isTrailing(draft) && 'The trail restarts at the current quote.'}
              </p>
            )}
            {draft.bracket && (
              <div className="paper-review-bracket">
                <b>
                  First triggers OCO · {draft.bracket.length}{' '}
                  {draft.bracket.length === 1 ? 'exit' : 'exits'}
                </b>
                {draft.bracket.map((b, i) => (
                  <p key={i}>
                    {b.quantity} sh · Target {shareValue(b.target)} · Stop {shareValue(b.stop)}
                  </p>
                ))}
                <p>
                  Each pair reserves shares only after entry fills. A target or stop fill cancels its
                  sibling. A gap can change the fill price. Only a visible desk checks exits.
                </p>
              </div>
            )}
            {draft.tif && (
              <p>
                {draft.tif === 'day'
                  ? 'DAY · Working orders and exits expire at regular session close.'
                  : draft.rules?.cancelAt
                    ? 'GTC · The cancellation deadline still applies.'
                    : 'GTC · Working orders and exits stay open until filled or canceled.'}{' '}
                {ephemeral && 'Reloading clears this simulation.'}
              </p>
            )}
            {changed && (
              <p role="alert">
                The estimated fill or trigger changed. Go back and review the latest prices.
              </p>
            )}
            {!changed && !canAct && check.ok && (
              <p role="alert">{error || 'The simulation is paused.'}</p>
            )}
            <p>
              Uses the latest eligible {source !== 'demo' ? providerLabel : 'demo'} quote when confirmed.
              No money moves.
            </p>
            <div className="actions">
              <button className="subtle" onClick={() => setReview(null)}>
                Back
              </button>
              <button className={'action ' + (buy ? '' : 'danger')} disabled={!canAct} onClick={send}>
                {replacing ? 'Confirm paper replacement' : 'Confirm paper ' + side}
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {help && (
        <Dialog title="How the paper account works" close={() => showHelp(false)}>
          <div className="modal-body">
            <p>
              {ephemeral
                ? 'This page has a temporary $100,000 paper account. Reloading clears it.'
                : 'Each data source has its own virtual $100,000 cash account on this device.'}{' '}
              Buy at the ask and sell at the bid. Only whole shares of stocks and ETFs are supported. No
              shorting, margin or fees.
            </p>
            <p>
              Working orders reserve cash or shares until filled or canceled. Only visible tabs with
              write access check orders on the active feed. Fills assume the full displayed-side price
              for every share, without queue modeling.
            </p>
            <p>
              Stops use the ask for buys and the bid for sells. A price gap can change a market fill or
              leave a triggered limit waiting. A trailing stop follows favorable prices in dollars or
              percent. A trailing stop limit moves the limit along with the stop until triggered. OCO
              links a sell limit to a protective stop. Filling either exit removes its partner.
            </p>
            <p>
              First triggers OCO activates up to three exit pairs when the buy fills. DAY expires working
              orders and exits at the regular close. GTC keeps them open until filled or canceled within
              this simulation.
            </p>
            <p>
              {!offline &&
                'Paper fills on ' +
                  providerLabel +
                  ' require fresh, two-sided quotes in regular hours. '}
              Demo uses a fixed, simulated session. A working order stays open until canceled or a
              matching quote arrives.
            </p>
          </div>
        </Dialog>
      )}
    </aside>
  )
}
export function PaperTable({
  controls,
  quotes,
  onSelect,
  section,
  monitor = false,
}: {
  section: 'Positions' | 'Orders'
  controls: PaperControls
  quotes: Map<string, Quote>
  onSelect: (symbol: string) => void
  monitor?: boolean
}) {
  const [replacing, edit] = useState<PaperOrder | null>(null)
  const close = () => edit(null)
  return (
    <>
      <Panel name="Paper activity">
        <Ledger
          key={controls.book.source + '-' + section}
          controls={controls}
          quotes={quotes}
          onSelect={onSelect}
          section={section}
          monitor={monitor}
          onReplace={edit}
        />
      </Panel>
      {replacing && (
        <Dialog title={'Replace paper order · ' + replacing.symbol} close={close}>
          <PaperTicket
            key={replacing.id}
            replacing={replacing}
            source={controls.book.source}
            floating={false}
            symbol={replacing.symbol}
            controls={controls}
            quotes={quotes}
            asOf={controls.asOf}
            available={controls.available}
            onHide={close}
            ladder={false}
            onMode={() => {}}
            onSelect={onSelect}
            onMonitor={close}
            notify={() => {}}
          />
        </Dialog>
      )}
    </>
  )
}
export function AccountTotals({ controls, quotes }: Pick<PaperProps, 'controls' | 'quotes'>) {
  const { book } = controls
  const marks = markBook(book, quotes)
  const [expanded, toggle] = useState(false)
  return (
    <div className="totals" data-expanded={expanded}>
      {(
        [
          ['Paper equity', marks.equity],
          ['Available cash', book.cash - book.reserved],
          ['Reserved', book.reserved],
          ['Open P/L', marks.unrealized],
          ['Realized P/L', book.realized],
        ] as const
      ).map(([label, v], i) => (
        <div key={label}>
          {i === 0 && (
            <button
              type="button"
              className="paper-expand"
              aria-expanded={expanded}
              onClick={() => toggle(!expanded)}
            >
              {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />} Paper equity
            </button>
          )}
          <span>{label}</span>
          <strong className={i > 2 ? tone(v) : ''}>{money(v)}</strong>
        </div>
      ))}
    </div>
  )
}
export function Monitor(
  props: PaperProps & {
    section: 'Positions' | 'Orders'
    onSection: (next: 'Positions' | 'Orders') => void
    onTicket: () => void
  },
) {
  const { source, controls, quotes, onSelect, onTicket } = props
  const [reset, setReset] = useState(false)
  const { section: tab, onSection: setTab } = props
  return (
    <section className="monitor">
      <div className="monitor-title">
        <h2>Paper account</h2>
        <span className="paper-badge">{source === 'demo' ? 'Demo' : providerLabel} prices</span>
        <div className="flex-space" />
        <button className="subtle" onClick={() => setReset(true)}>
          <RotateCcw size={13} /> Reset
        </button>
        <button className="action" onClick={onTicket}>
          Order entry
        </button>
      </div>
      <AccountTotals controls={controls} quotes={quotes} />
      {controls.error && <ErrorPanel message={controls.error} />}
      <div className="ledger-tabs">
        {(['Positions', 'Orders'] as const).map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {t}{' '}
            <span>
              {t === 'Orders'
                ? controls.book.orders.length
                : controls.book.positions.filter((p) => p.quantity > 0).length}
            </span>
          </button>
        ))}
      </div>
      <PaperTable controls={controls} onSelect={onSelect} quotes={quotes} section={tab} monitor />
      <p className="mini-note">Simulated positions and orders only · No brokerage holdings</p>
      {tab === 'Positions' && source === controls.book.source && (
        <Panel name="Paper option positions">
          <OptionLots key={source} source={source} quotes={quotes} asOf={controls.asOf} />
        </Panel>
      )}
      {reset && (
        <Dialog title="Reset paper account?" close={() => setReset(false)}>
          <div className="modal-body">
            <p>
              This will erase the simulated stock positions and orders for this feed and restore $100,000
              in paper cash. Paper option lots stay separate.
              {!offline && ' Your other feed and brokerage are unaffected.'}
            </p>
            <div className="actions">
              <button className="subtle" onClick={() => setReset(false)}>
                <X size={13} /> Cancel
              </button>
              <button
                className="action danger"
                onClick={() => {
                  controls.reset()
                  setReset(false)
                }}
              >
                Reset paper account
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}
