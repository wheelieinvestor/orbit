import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { ArrowDown, ArrowUp, ChevronDown, Crosshair, ListOrdered, Settings2, Link2 } from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import type { PaperOrder } from '../broker/engine.ts'
import { compact, now, time, timestamp, tradingDay } from '../lib/format.ts'
import {
  closestIndex,
  defaultStep,
  display,
  fillLevels,
  makeLevels,
  RADIUS,
  SCALE,
  type Side,
  sidesFor,
  stagingIssue,
  stampAge,
  STEPS,
  validClock,
  workingLevels,
  stopLevels,
} from './levels.ts'
import { read, write } from '../lib/store.ts'
import type { ExitFields } from '../broker/templates.ts'
import { ColumnsDialog, LinkedDialog } from './Settings.tsx'
import { ButtonRows, ButtonsDialog } from './QuickButtons.tsx'
import { readButtons } from './quickButtons.ts'
import { FillsDialog } from './FillsDialog.tsx'
import { PaperPL, VolumeCell, VolumeScope } from './Volume.tsx'
import type { PaperHolding } from './volume.ts'
import {
  actions,
  ladderExits,
  linkedLevel,
  readColumns,
  stageProblem,
  tierCount,
  type LadderMode,
} from './staging.ts'
import './ladder.css'

export interface PriceLadderProps {
  symbol: string
  quote: Quote | null
  source: Source
  orders: readonly PaperOrder[]
  asOf: number
  onStage: (side: Side, price: number, mode?: LadderMode, exits?: ExitFields[]) => void
  active?: {
    available: boolean
    quantity: string
    setQuantity: (value: string) => void
    free: number
    mark: number | null
    position?: PaperHolding
    streamSymbol: string | null
    count: number
    actions: ReactNode
    working: () => void
  }
}

export type { LadderMode } from './staging.ts'

function Direction({ offset }: { offset: number }) {
  if (offset > 0) return <ArrowUp size={11} aria-label="Above view" />
  if (offset < 0) return <ArrowDown size={11} aria-label="Below view" />
  return null
}

function clockText(stamp: number | null, asOf: number) {
  if (!validClock(stamp)) return 'Time unavailable'
  return validClock(asOf) && tradingDay(stamp) === tradingDay(asOf)
    ? time(stamp) + ' ET'
    : timestamp(stamp)
}

function showSize(size: number | null | undefined) {
  return size !== null && size !== undefined && Number.isFinite(size) && size >= 0
    ? size < 10000
      ? String(size)
      : compact(size)
    : '—'
}

function navigateLevels(e: KeyboardEvent<HTMLDivElement>) {
  const target = e.target
  // A detached ladder owns a different realm's element constructors.
  const view = e.currentTarget.ownerDocument.defaultView
  if (!view || !(target instanceof view.HTMLButtonElement) || !target.dataset.side) return
  if (
    !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(
      e.key,
    )
  )
    return
  e.preventDefault()
  e.stopPropagation()
  const rows = e.currentTarget.querySelectorAll('.ld-row')
  const index = Number(target.dataset.row)
  const page = Math.max(1, Math.floor(e.currentTarget.clientHeight / (rows[0]?.clientHeight || 24)) - 1)
  const directions: Record<string, number> = {
    ArrowUp: index - 1,
    ArrowDown: index + 1,
    PageUp: index - page,
    PageDown: index + page,
    Home: 0,
    End: rows.length - 1,
  }
  const next = Math.max(0, Math.min(directions[e.key] ?? index, rows.length - 1))
  const side = e.key === 'ArrowLeft' ? 'buy' : e.key === 'ArrowRight' ? 'sell' : target.dataset.side
  const pool = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>('[data-side="' + side + '"]:enabled'),
  )
  const button = pool.reduce<HTMLButtonElement | undefined>(
    (near, cell) =>
      !near || Math.abs(Number(cell.dataset.row) - next) < Math.abs(Number(near.dataset.row) - next)
        ? cell
        : near,
    undefined,
  )
  button?.focus({ preventScroll: true })
  button?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

function Ladder({ symbol, quote, source, orders, asOf, onStage, active: ticket }: PriceLadderProps) {
  const [mode, setMode] = useState<LadderMode>('limit')
  const [track, setTrack] = useState(false)
  const [expanded, expand] = useState(false)
  const [dialog, show] = useState<'columns' | 'linked' | 'buttons' | null>(null)
  const [quick, more] = useState(false)
  const controlsVisible = quick || expanded
  const buttonKey = 'ladder-buttons.' + source
  const [buttons, updateButtons] = useState(() =>
    ticket ? read(buttonKey, readButtons) : readButtons(null),
  )
  const [buttonLost, setButtonLost] = useState(false)
  const [fillPrice, inspect] = useState<number | null | undefined>(undefined)
  const columnKey = 'ladder-columns.' + source
  const [columns, updateColumns] = useState(() =>
    ticket ? read(columnKey, readColumns) : readColumns(null),
  )
  const [lost, setLost] = useState(false)
  const size = ticket ? Number(ticket.quantity) : 1
  const bracketCount = tierCount(mode)
  const { selected, bid, ask, last, center } = sidesFor(symbol, quote)
  const [sync, setSync] = useState(() => (source !== 'demo' ? now() : asOf))
  const at = source === 'demo' ? asOf : Math.max(sync, asOf)
  const [localError, setLocalError] = useState(false)
  useEffect(() => {
    if (source === 'demo') return
    const clock = window.setInterval(() => setSync(now()), 1000)
    return () => window.clearInterval(clock)
  }, [source])
  const issue =
    ticket && !ticket.available
      ? 'Quotes unavailable. Staging paused.'
      : stagingIssue(symbol, selected, at, source)
  const markLevel = linkedLevel(bid, ask, 'mark', '0')
  const actionProblem =
    bracketCount > size
      ? 'Each exit needs at least one share.'
      : size <= 0
        ? 'Enter a positive quantity.'
        : null
  const columnTitle = columns.book === 'offset' ? 'Δ $' : ''
  const pending = useMemo(() => workingLevels(orders, symbol), [orders, symbol])
  const fillsEnabled = !!ticket && columns.fills !== false
  const volume = !!ticket && columns.volume === true
  const open = !!ticket && columns.open === true
  const fills = useMemo(
    () => (fillsEnabled ? fillLevels(orders, symbol, at) : new Map<number, PaperOrder[]>()),
    [orders, symbol, at, fillsEnabled],
  )
  // Do not rebuild and recenter the price grid on each clock update.
  const fillKey = [...fills.keys()].join(',')
  const fillMarks = useMemo(() => (fillKey ? fillKey.split(',').map(Number) : []), [fillKey])
  const stops = useMemo(() => stopLevels(orders, symbol), [orders, symbol])
  const stopMarks = useMemo(() => [...stops.keys()].sort((a, b) => b - a), [stops])
  const pendingMarks = useMemo(() => [...pending.keys()].sort((a, b) => b - a), [pending])
  const allOrders = useMemo(
    () =>
      ([false, true] as const).flatMap((stop) =>
        (stop ? stopMarks : pendingMarks).flatMap((level) => {
          const line = (stop ? stops : pending).get(level)!
          return (['buy', 'sell'] as const)
            .filter((side) => line[side] > 0)
            .map((side) => ({ level, side, quantity: line[side], stop }))
        }),
      ),
    [pending, pendingMarks, stops, stopMarks],
  )

  const [position, reposition] = useState<{ center: number; step: number } | null>(null)
  const [observed, selectObservation] = useState<number | null>(null)
  const first = center ?? pendingMarks[0] ?? stopMarks[0] ?? fillMarks[0] ?? null
  const anchor = position?.center ?? first
  // Only a deliberate jump may add an out-of-step tape price. It remains a
  // navigation point if the print ages out. The volume itself always expires.
  const extra = volume && observed === anchor ? observed : null
  const step = position?.step ?? defaultStep(bid, ask, anchor ?? SCALE)
  // Leave the price scale stationary when a later quote changes. The jump controls follow the book.
  useLayoutEffect(() => {
    if (!position && anchor !== null) reposition({ center: anchor, step })
  }, [anchor, position, step])
  const levels = useMemo(
    () =>
      anchor === null
        ? []
        : makeLevels(anchor, step, [bid, ask, last, extra, ...pendingMarks, ...stopMarks, ...fillMarks]),
    [anchor, step, bid, ask, last, extra, pendingMarks, stopMarks, fillMarks],
  )
  const [arrows, setArrows] = useState({ bid: 0, ask: 0, last: 0 })
  const host = useRef<HTMLDivElement>(null)
  const active = useRef<number | null>(null)
  const geometry = useRef<{ row: number; height: number } | null>(null)
  const follow = useRef<number | null>(null)
  const focusLevel = levels.length ? levels[closestIndex(levels, anchor ?? levels[0])] : null
  const focusBuy = mode === 'stop' ? levels.findLast((level) => level > (ask ?? Infinity)) : focusLevel
  const focusSell = mode === 'stop' ? levels.find((level) => level < (bid ?? 0)) : focusLevel
  const keepRange = useCallback(
    (el: HTMLDivElement, measured = false) => {
      const firstRow = el.querySelector<HTMLElement>('.ld-row')
      if (!firstRow || !levels.length || !el.clientHeight) return
      const rowH = firstRow.offsetHeight
      if (!rowH) return
      // When a breakpoint changes row heights the browser can fire scroll
      // before ResizeObserver. The old offset no longer identifies the same
      // price. Keep the prior anchor until the observer restores that price.
      const prior = geometry.current
      if (!measured && prior && (prior.row !== rowH || prior.height !== el.clientHeight)) return
      if (measured || !prior) geometry.current = { row: rowH, height: el.clientHeight }
      const indexAt = (y: number) =>
        Math.min(levels.length - 1, Math.max(0, Math.floor((y - firstRow.offsetTop) / rowH)))
      const top = levels[indexAt(el.scrollTop + rowH / 2)]
      const bottom = levels[indexAt(el.scrollTop + el.clientHeight - rowH / 2)]
      active.current = levels[indexAt(el.scrollTop + el.clientHeight / 2)]
      // Scrolling only needs a render when one of the three quote arrows changes.
      const direction = (u: number | null) => (u === null ? 0 : u > top ? 1 : u < bottom ? -1 : 0)
      const next = { bid: direction(bid), ask: direction(ask), last: direction(last) }
      setArrows((prev) =>
        prev.bid === next.bid && prev.ask === next.ask && prev.last === next.last ? prev : next,
      )
    },
    [levels, bid, ask, last],
  )
  const centerViewport = useCallback(
    (el: HTMLDivElement, p: number) => {
      const row = el.querySelectorAll<HTMLElement>('.ld-row')[closestIndex(levels, p)]
      if (!row) return
      el.scrollTop = Math.round(row.offsetTop + row.offsetHeight / 2 - el.clientHeight / 2)
      keepRange(el, true)
    },
    [levels, keepRange],
  )
  useLayoutEffect(() => {
    const el = host.current
    if (!el || !levels.length) return
    const target = follow.current ?? active.current ?? anchor
    follow.current = null
    if (target !== null) centerViewport(el, target)
    const { ResizeObserver } = el.ownerDocument.defaultView ?? window
    const observer = new ResizeObserver(() => {
      if (active.current !== null) centerViewport(el, active.current)
      else keepRange(el, true)
    })
    observer.observe(el)
    const firstRow = el.querySelector('.ld-row')
    if (firstRow) observer.observe(firstRow)
    return () => observer.disconnect()
  }, [levels, anchor, keepRange, centerViewport, columns.height, volume, open])
  function jump(target: number | null, increment = step) {
    if (!target) return
    if (track && target !== center) setTrack(false)
    if (target === anchor && increment === step && host.current) {
      centerViewport(host.current, target)
      return
    }
    follow.current = target
    reposition({ center: target, step: increment })
  }
  useLayoutEffect(() => {
    if (track && center !== null && position?.center !== center) {
      follow.current = center
      reposition({ center, step })
    }
  }, [track, center, step, position?.center])
  function stage(side: Side, level: number, kind: LadderMode = mode, prepared?: ExitFields[]) {
    const currentTime = source !== 'demo' ? Math.max(at, now()) : at
    const qty = kind === 'close' ? (ticket?.free ?? 0) : size
    const exits = prepared ?? ladderExits(kind, qty, level, ask)
    if (
      document.hidden ||
      issue ||
      !exits ||
      stageProblem(kind, side, level, bid, ask, qty) ||
      stagingIssue(symbol, selected, currentTime, source)
    ) {
      setSync(currentTime)
      setLocalError(true)
      return
    }
    setLocalError(false)
    show(null)
    onStage(side, level / SCALE, kind, exits)
  }
  const older = ([selected?.bidTime, selected?.askTime] as const).some(
    (t) => stampAge(t, at, source) !== 'current',
  )
  const left = anchor !== null && anchor > step * RADIUS
  const right = anchor !== null && Number.isSafeInteger(anchor + step * RADIUS)
  const lastAge = stampAge(selected?.lastTime, at, source)
  const close = selected?.closeDate
  const lastStamp = close ? close + ' ET' : clockText(selected?.lastTime ?? null, at)
  return (
    <section
      className="ld-ladder"
      data-fills={fills.size > 0}
      data-stats={volume && open ? 'both' : volume || open ? 'one' : undefined}
      data-active={ticket ? 'true' : undefined}
      data-expanded={controlsVisible}
      data-height={columns.height}
      aria-label={symbol + ' price ladder'}
    >
      <div className="ld-top">
        <b>Top of book</b>
        {ticket && (
          <button
            type="button"
            className="ld-fold"
            aria-expanded={controlsVisible}
            onClick={() => {
              more(false)
              expand(!controlsVisible)
            }}
          >
            {controlsVisible ? 'Fewer controls ▴' : 'More controls ▾'}
          </button>
        )}
        <span>No Level II</span>
        {ticket && (
          <div className="ld-config">
            <button
              type="button"
              className="ld-quick-open"
              aria-label="Quick sizes and buttons"
              title="Show share presets and customize ladder buttons"
              aria-expanded={quick}
              onClick={() => more(!quick)}
            >
              Sizes <ChevronDown size={12} />
            </button>
            <button
              type="button"
              aria-label="Linked price"
              title="Link to bid, ask or mark"
              onClick={() => show('linked')}
            >
              <Link2 size={13} /> Link
            </button>
            <button
              type="button"
              aria-label="Ladder columns"
              title="Ladder columns"
              onClick={() => show('columns')}
            >
              <Settings2 size={14} />
            </button>
          </div>
        )}
      </div>
      {ticket && (
        <div className="ld-active">
          <div>
            <input
              inputMode="numeric"
              aria-label="Ladder shares"
              value={ticket.quantity}
              onChange={(e) => {
                if (/^\d{0,8}$/.test(e.target.value)) ticket.setQuantity(e.target.value)
              }}
            />
            <select
              aria-label="Ladder click action"
              value={mode}
              onChange={(e) => setMode(e.target.value as LadderMode)}
            >
              {actions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-pressed={track}
              onClick={() => {
                setTrack(!track)
                if (!track) jump(center)
              }}
              title="Recenter when the bid or ask changes"
            >
              Follow
            </button>
          </div>
          <ButtonRows
            value={buttons}
            expanded={quick}
            size={size}
            setSize={ticket.setQuantity}
            bid={bid}
            ask={ask}
            free={ticket.free}
            paused={!!issue}
            stage={stage}
            setup={() => show('buttons')}
          />
          <div className="ld-exposure">
            <span>
              Open P/L{' '}
              <b className={ticket.mark == null ? '' : ticket.mark >= 0 ? 'positive' : 'negative'}>
                {ticket.mark === null ? '—' : ticket.mark.toFixed(2)}
              </b>
            </span>
            {ticket.actions}
            <button type="button" onClick={ticket.working} aria-label="Open paper orders in Monitor">
              Orders · {ticket.count}
            </button>
          </div>
        </div>
      )}
      <div className="ld-quotes">
        {(['bid', 'ask'] as const).map((side) => {
          const level = side === 'bid' ? bid : ask
          const size = side === 'bid' ? selected?.bidSize : selected?.askSize
          const stamp = (side === 'bid' ? selected?.bidTime : selected?.askTime) ?? null
          const age = stampAge(stamp, at, source)
          return (
            <button
              key={side}
              type="button"
              className={'ld-summary ld-' + side + (issue ? ' ld-muted' : '')}
              aria-label={'Jump to ' + side + ' ' + display(level)}
              disabled={!level}
              onClick={() => jump(level)}
              title={
                (side === 'bid' ? 'Bid' : 'Ask') +
                ' ' +
                display(level) +
                ' · ' +
                (size ?? 'Size unavailable') +
                ' · ' +
                clockText(stamp, at)
              }
            >
              <span>
                <b>{side === 'bid' ? 'Bid' : 'Ask'}</b>
                <span>× {showSize(size)}</span>
              </span>
              <strong>
                {display(level)} <Direction offset={arrows[side]} />
              </strong>
              <small className={age === 'current' ? '' : 'ld-warning'}>{clockText(stamp, at)}</small>
            </button>
          )
        })}
      </div>
      <button
        className="ld-last"
        type="button"
        onClick={() => jump(last)}
        disabled={!last}
        aria-label={(close ? 'Jump to session close ' : 'Jump to last price ') + display(last)}
      >
        <span>
          {close ? 'Close' : 'Last'} <b>{display(last)}</b> <Direction offset={arrows.last} />
        </span>
        <small className={lastAge === 'current' ? '' : 'ld-warning'}>
          {!close && lastAge === 'stale' ? 'Old · ' : ''}
          {lastStamp}
        </small>
      </button>
      <div className="ld-tools">
        <label>
          Step
          <select
            aria-label="Price spacing"
            value={step}
            onChange={(e) => jump(active.current ?? anchor, +e.target.value)}
            disabled={!anchor}
          >
            {STEPS.map((value) => (
              <option key={value} value={value}>
                ${display(value)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => jump(first)}
          disabled={!first}
          title="Center on bid and ask"
        >
          <Crosshair size={13} />
          Center
        </button>
      </div>
      <VolumeScope
        enabled={volume}
        symbol={symbol}
        source={source}
        streamSymbol={ticket?.streamSymbol ?? null}
        asOf={asOf}
        price={last === null ? null : last / SCALE}
        levels={levels}
        center={(level) => {
          selectObservation(level)
          jump(level)
        }}
      >
        <div className="ld-heading">
          {(volume || open) && (
            <div className="ld-stats">
              {volume && <b title="Reported sizes at this price · Partial 30s window">Volume</b>}
              {open && <b title="Paper P/L Open at this price">P/L Open</b>}
            </div>
          )}
          <span>
            <b>Buy</b>
            {columns.book === 'size' ? 'Bid' : columnTitle}
          </span>
          <b>Price</b>
          {fills.size > 0 && (
            <button
              type="button"
              className="ld-fill-head"
              title="View today's paper fills"
              aria-label={'View all ' + symbol + ' paper fills'}
              onClick={() => inspect(null)}
            >
              Fills
            </button>
          )}
          <span>
            {columns.book === 'size' ? 'Ask' : columnTitle}
            <b>Sell</b>
          </span>
        </div>
        {levels.length ? (
          <div
            ref={host}
            className={'ld-levels' + (issue ? ' ld-paused' : '')}
            onScroll={(e) => keepRange(e.currentTarget)}
            onKeyDown={navigateLevels}
          >
            {right && (
              <button type="button" className="ld-more" onClick={() => jump(anchor! + step * RADIUS)}>
                <ArrowUp size={12} /> Higher levels
              </button>
            )}
            {levels.map((level, i) => {
              const working = pending.get(level)
              const alerts = stops.get(level)
              const count = fills.get(level)?.length ?? 0
              const mark = level === last
              const buttons = (side: Side) => {
                const buy = side === 'buy'
                const quoted = level === (buy ? bid : ask)
                const qty = working?.[side] ?? 0
                const stopQty = alerts?.[side] ?? 0
                const size = quoted ? (buy ? selected?.bidSize : selected?.askSize) : null
                const label =
                  'Stage paper ' +
                  (mode === 'limit' ? '' : mode === 'stop' ? 'stop ' : 'bracket ') +
                  side +
                  ' ' +
                  symbol +
                  ' at ' +
                  display(level)
                const badStop =
                  mode === 'stop' && (buy ? level <= (ask ?? Infinity) : level >= (bid ?? 0))
                const blocked = badStop || (!!bracketCount && !buy) || !!actionProblem
                const badge = columns.orders && (
                  <strong className="ld-working">
                    {qty ? showSize(qty) : ''}
                    {stopQty ? <span className="ld-stop-mark">S{showSize(stopQty)}</span> : null}
                  </strong>
                )
                const delta = markLevel === null ? null : level - markLevel
                const deltaLabel =
                  delta === null
                    ? '—'
                    : (delta < 0 ? '−' : delta > 0 ? '+' : '') + display(Math.abs(delta))
                const atQuote =
                  columns.book === 'none' ? null : columns.book === 'offset' ? (
                    <span title={'From mark · ' + deltaLabel} className="ld-delta">
                      {deltaLabel}
                    </span>
                  ) : (
                    <span className="ld-size">{quoted ? showSize(size) : ''}</span>
                  )
                return (
                  <button
                    type="button"
                    className={
                      'ld-cell ld-' + side + (quoted ? ' ld-book' : '') + (qty ? ' ld-pending' : '')
                    }
                    aria-label={
                      label +
                      (qty ? ' · ' + qty + ' working' : '') +
                      (stopQty ? ' · ' + stopQty + ' stop shares' : '') +
                      (quoted ? ' · ' + (buy ? 'Bid' : 'Ask') + ' size ' + (size ?? 'unknown') : '')
                    }
                    title={
                      issue ??
                      actionProblem ??
                      (blocked
                        ? badStop
                          ? 'Buy stops go above the ask. Sell stops go below the bid.'
                          : 'Entry brackets require a buy.'
                        : label +
                          (qty ? ' · ' + qty + ' shares working' : '') +
                          (stopQty ? ' · ' + stopQty + ' stop shares' : '') +
                          (quoted ? ' · Size ' + (size ?? 'unavailable') : ''))
                    }
                    data-side={side}
                    data-row={i}
                    tabIndex={level === (buy ? focusBuy : focusSell) ? 0 : -1}
                    disabled={!!issue || blocked}
                    onClick={() => stage(side, level)}
                  >
                    {buy ? badge : atQuote}
                    {buy ? atQuote : badge}
                  </button>
                )
              }
              const kind = mark
                ? ' ld-at-last'
                : level === bid
                  ? ' ld-at-bid'
                  : level === ask
                    ? ' ld-at-ask'
                    : ''
              return (
                <div className={'ld-row' + kind} data-level={display(level)} key={level}>
                  {(volume || open) && (
                    <div className="ld-stats">
                      {volume && <VolumeCell level={level} />}
                      {open && <PaperPL position={ticket?.position} symbol={symbol} level={level} />}
                    </div>
                  )}
                  {buttons('buy')}
                  <span
                    className="ld-price"
                    title={
                      mark ? (close ? 'Session close · ' : 'Last trade · ') + lastStamp : 'Price level'
                    }
                  >
                    {display(level)}
                  </span>
                  {fills.size > 0 &&
                    (count ? (
                      <button
                        type="button"
                        className="ld-fill-count"
                        title={count + ' paper ' + (count === 1 ? 'fill' : 'fills') + ' · Show details'}
                        aria-label={
                          'View ' +
                          count +
                          ' ' +
                          symbol +
                          ' paper ' +
                          (count === 1 ? 'fill' : 'fills') +
                          ' at ' +
                          display(level)
                        }
                        onClick={() => inspect(level)}
                      >
                        {count}
                      </button>
                    ) : (
                      <span className="ld-fill-empty" />
                    ))}
                  {buttons('sell')}
                </div>
              )
            })}
            {left && (
              <button type="button" className="ld-more" onClick={() => jump(anchor! - step * RADIUS)}>
                <ArrowDown size={12} /> Lower levels
              </button>
            )}
          </div>
        ) : (
          <div className="ld-empty">No reference price for {symbol}.</div>
        )}
      </VolumeScope>
      {allOrders.length > 0 && (
        <label className="ld-orders">
          <ListOrdered size={14} />
          Working
          <select
            aria-label="Jump to working paper limit"
            value=""
            onChange={(e) => jump(Number(e.target.value.split('/')[0]))}
          >
            <option value="" disabled>
              {allOrders.length} {allOrders.length === 1 ? 'level' : 'levels'} · Jump to
            </option>
            {allOrders.map(({ level, side, quantity, stop }) => (
              <option value={level + '/' + side + '/' + stop} key={level + '/' + side + '/' + stop}>
                {side === 'buy' ? 'Buy' : 'Sell'} {quantity} {stop ? 'stop ' : ''}@ {display(level)}
              </option>
            ))}
          </select>
        </label>
      )}
      <footer className={issue || localError ? 'ld-warning' : ''} role="status">
        {issue ??
          actionProblem ??
          (localError
            ? 'Select a price again.'
            : mode === 'stop'
              ? 'Stage a buy stop above the ask or a sell stop below the bid.'
              : bracketCount
                ? 'Pick a buy limit, then set paired exits and review.'
                : 'Pick a buy or sell cell to stage a paper limit.')}
        {issue && older && !issue.includes('Stale') && selected && !close && (
          <span> Check quote times.</span>
        )}
        {lost && <span> Column settings could not be saved.</span>}
        {buttonLost && <span> Button settings could not be saved.</span>}
      </footer>
      {ticket && dialog === 'buttons' && (
        <ButtonsDialog
          value={buttons}
          close={() => show(null)}
          apply={(settings) => {
            updateButtons(settings)
            setButtonLost(!write(buttonKey, settings))
            show(null)
          }}
        />
      )}
      {ticket && fillPrice !== undefined && (
        <FillsDialog
          symbol={symbol}
          levels={fills}
          level={fillPrice}
          asOf={at}
          all={() => inspect(null)}
          close={() => inspect(undefined)}
          jump={jump}
        />
      )}
      {ticket && dialog === 'columns' && (
        <ColumnsDialog
          value={columns}
          close={() => show(null)}
          apply={(settings) => {
            updateColumns(settings)
            setLost(!write(columnKey, settings))
            show(null)
          }}
        />
      )}
      {ticket && dialog === 'linked' && (
        <LinkedDialog
          symbol={symbol}
          bid={bid}
          ask={ask}
          quantity={size}
          free={ticket.free}
          issue={issue}
          mode={mode}
          stage={stage}
          close={() => show(null)}
        />
      )}
    </section>
  )
}

export function PriceLadder(props: PriceLadderProps) {
  return <Ladder key={props.source + ':' + props.symbol} {...props} />
}
