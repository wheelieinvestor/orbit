import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { SlidersHorizontal } from 'lucide-react'
import { tone } from '../lib/format.ts'
import { buildFlow, delta, sizeOf, type Flow, type Scope } from './depthFlow.ts'
import type { MapHistory } from './depthModel.ts'
import { paint, axis, priceAt, quote, amount, stamp, type Display } from './depthPaint.ts'
import { DepthLadder, signedAmount, pct, type LadderOptions } from './DepthLadder.tsx'
import './depthMap.css'

type Cursor = { time: number; price?: number; fixed?: boolean }
type Settings = Display & LadderOptions
const defaults: Settings = {
  floor: 0,
  dots: 1,
  volume: true,
  cvd: 'net',
  brightness: 1,
  running: false,
  halfLife: 0,
  columns: { volume: true, trades: true, changes: true, net: true },
}
const clamp = (n: number, length: number) => Math.min(length - 1, Math.max(0, n))

function Chart({
  flow,
  display,
  scope,
  changeScope,
  resetAt,
}: {
  flow: Flow
  display: Settings
  scope: Scope
  changeScope: (value: Scope) => void
  resetAt: (value?: number) => void
}) {
  const { columns, peak } = flow.chart
  const canvas = useRef<HTMLCanvasElement>(null)
  const [cursor, point] = useState<Cursor>()
  const index = cursor && columns.findIndex((c) => c.at === cursor.time)
  const focus = index != null && index >= 0 ? index : undefined
  const at = focus ?? columns.length - 1
  const pinned = !!cursor?.fixed && focus != null
  const price = focus != null ? cursor?.price : undefined
  const frame = columns[at]
  const { bar, visible, capture, cumulative } = flow.samples[at]
  const ask = frame.asks[0][0],
    bid = frame.bids[0][0]
  const estimated = cumulative.buy + cumulative.sell
  const current = flow.reset != null ? 'Since reset' : scope === 'visible' ? 'Window' : 'Capture'
  const readout =
    stamp(frame.at) +
    ' ET, bid ' +
    quote(bid) +
    ', ask ' +
    quote(ask) +
    ', ' +
    bar.count +
    (bar.count === 1 ? ' trade, volume ' : ' trades, volume ') +
    amount(sizeOf(bar)) +
    ', estimated cumulative delta ' +
    (estimated ? amount(delta(cumulative)) : 'unavailable')

  useLayoutEffect(() => {
    const el = canvas.current
    if (!el) return
    const draw = () => paint(el, flow, focus, price, display)
    const observer = new ResizeObserver(draw)
    observer.observe(el)
    draw()
    return () => observer.disconnect()
  }, [flow, display, focus, price])

  function where(e: { clientX: number; clientY: number; currentTarget: HTMLCanvasElement }) {
    const r = e.currentTarget.getBoundingClientRect()
    const i = clamp(
      Math.floor(((e.clientX - r.left) / Math.max(1, r.width - axis)) * columns.length),
      columns.length,
    )
    return { time: columns[i].at, price: priceAt(r.height, e.clientY - r.top, display, flow) }
  }
  return (
    <>
      <div className="dm-readout">
        <strong>
          {pinned ? 'Pinned' : focus == null ? 'Latest' : 'Inspect'} · {stamp(frame.at)} ET
          {frame.packetTime ? ' · packet time' : ''}
        </strong>
        <span>
          Bid <b className="positive">{quote(bid)}</b>
        </span>
        <span>
          Ask <b className="negative">{quote(ask)}</b>
        </span>
        <span>
          Spread <b>{quote(ask - bid)}</b>
        </span>
        <span>
          Trades <b>{amount(bar.count)}</b> · Size <b>{amount(sizeOf(bar))}</b>
        </span>
        <span className="dm-shares">
          <b className="positive">B {amount(bar.buy)}</b> /{' '}
          <b className="negative">S {amount(bar.sell)}</b> /{' '}
          <b className="dm-dot">? {amount(bar.unknown)}</b>
        </span>
        {pinned && <button onClick={() => point(undefined)}>Unpin</button>}
      </div>
      <div className="dm-hist">
        <div className="dm-canvas">
          <canvas
            ref={canvas}
            tabIndex={0}
            role="slider"
            aria-label="Inspect depth snapshot"
            aria-valuemin={1}
            aria-valuemax={columns.length}
            aria-valuenow={at + 1}
            aria-valuetext={readout}
            onPointerMove={(e) => {
              if (!pinned && e.pointerType !== 'touch') point(where(e))
            }}
            onPointerLeave={() => {
              if (!pinned) point(undefined)
            }}
            onClick={(e) => {
              const next = where(e)
              point(pinned && next.time === cursor?.time ? undefined : { ...next, fixed: true })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                point(undefined)
                return
              }
              if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key))
                return
              e.preventDefault()
              e.stopPropagation()
              const i =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? columns.length - 1
                    : clamp(at + (['ArrowLeft', 'ArrowDown'].includes(e.key) ? -1 : 1), columns.length)
              point({ time: columns[i].at, fixed: true })
            }}
          />
        </div>
        <DepthLadder flow={flow} index={at} options={display} hover={price} />
      </div>
      <div
        className="dm-readout dm-flow"
        role="group"
        aria-label="Observed volume through inspected snapshot"
      >
        <label>
          Totals
          <select
            aria-label="Depth totals period"
            value={scope}
            onChange={(e) => {
              changeScope(e.target.value as Scope)
              resetAt()
            }}
          >
            <option value="visible">Visible window</option>
            <option value="capture">Capture</option>
          </select>
        </label>
        <span>
          Visible <b>{amount(visible.count)}</b> · Capture <b>{amount(capture.count)}</b> trades
        </span>
        <span>
          {current} volume <b>{amount(sizeOf(cumulative))}</b> · Unknown{' '}
          <b className="dm-dot">{amount(cumulative.unknown)}</b>
        </span>
        <span title="Estimated buy size minus estimated sell size. Unclassified volume excluded.">
          Est. CVD{' '}
          <b className={estimated ? tone(delta(cumulative)) : ''}>
            {estimated ? signedAmount(delta(cumulative)) : '—'}
          </b>
        </span>
        <span title="Estimated buy volume minus sell volume, divided by classified volume">
          Flow <b>{estimated ? pct(delta(cumulative) / estimated) : '—'}</b>
        </span>
        <button
          onClick={() => {
            changeScope('capture')
            resetAt(frame.at)
          }}
          title="Rebase volume, CVD and ladder counters after the selected book. Pin a book first to choose a past time."
        >
          Reset here
        </button>
        {flow.reset != null && (
          <button onClick={() => resetAt()}>Clear reset · {stamp(flow.reset)}</button>
        )}
      </div>
      <div className="dm-foot">
        <span>
          <b className="positive">Bid</b> / <b className="negative">Ask</b> · peak {amount(peak)}
        </span>
        <span>
          Dots &amp; bars · <b className="positive">est. buy</b> / <b className="negative">est. sell</b>{' '}
          / <b className="dm-dot">unknown</b>
        </span>
        <span>Observed snapshots only · gaps vary · tap to pin</span>
        {flow.pending > 0 && (
          <span>
            {amount(flow.pending)} {flow.pending === 1 ? 'print awaits' : 'prints await'} next book
          </span>
        )}
      </div>
    </>
  )
}

function Options({
  display,
  patch,
}: {
  display: Settings
  patch: (settings: Partial<Settings>) => void
}) {
  return (
    <div className="dm-settings">
      <div className="tw-actions">
        <label>
          Dots
          <select
            aria-label="Trade dot size"
            value={display.dots}
            onChange={(e) => patch({ dots: Number(e.target.value) })}
          >
            <option value={0}>Off</option>
            <option value={0.65}>Small</option>
            <option value={1}>Medium</option>
            <option value={1.55}>Large</option>
          </select>
        </label>
        <label>
          Min size
          <input
            type="number"
            aria-label="Minimum displayed size"
            min={0}
            max={100000000}
            step="any"
            value={display.floor}
            onChange={(e) => patch({ floor: Math.min(1e8, Math.max(0, Number(e.target.value))) })}
          />
        </label>
        <label>
          Heat
          <input
            aria-label="Heat brightness"
            type="range"
            value={display.brightness}
            min={0.2}
            max={2}
            step={0.1}
            onChange={(e) => patch({ brightness: Number(e.target.value) })}
          />
        </label>
        <label>
          Book weight
          <select
            aria-label="Depth weight half-life"
            value={display.halfLife}
            onChange={(e) => patch({ halfLife: Number(e.target.value) })}
          >
            <option value={0}>Equal</option>
            {[1, 3, 5, 10].map((n) => (
              <option key={n} value={n}>
                ½ per {n} {n === 1 ? 'level' : 'levels'}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={display.running}
            onChange={(e) => patch({ running: e.target.checked })}
          />
          Cumulative size
        </label>
        {(['volume', 'trades', 'changes', 'net'] as const).map((k) => (
          <label key={k}>
            <input
              type="checkbox"
              checked={display.columns[k]}
              onChange={(e) => patch({ columns: { ...display.columns, [k]: e.target.checked } })}
            />
            {
              {
                volume: 'Price volume',
                trades: 'Trade count',
                changes: 'Quote changes',
                net: 'Size delta',
              }[k]
            }
          </label>
        ))}
        <button onClick={() => patch(defaults)}>Restore display</button>
      </div>
      <div className="dm-guide">
        <span>
          Minimum size filters heat and individual prints in dots. Bars and totals include all observed
          prints through the selected book.
        </span>
        <span>
          Direction is estimated at the bid or ask of a book up to 2 seconds old. Inside-spread, locked
          and packet-time prints remain unknown. CVD excludes them.
        </span>
        <span>
          Chg counts visible size changes at the same price and side. Size Δ shows reductions (+) or
          additions (−) while that side’s best price holds. Snapshots cannot identify order events.
        </span>
        <span>
          Capture begins with the first retained book. Pin a column or use the arrow keys to inspect it.
          Reset here starts totals after that book.
        </span>
      </div>
    </div>
  )
}

export function Panel({
  history,
  symbol,
  status,
  controls,
  live = false,
  epoch = 0,
  embedded = false,
}: {
  history: MapHistory
  symbol: string
  status: ReactNode
  controls?: ReactNode
  live?: boolean
  epoch?: number
  embedded?: boolean
}) {
  const [length, setLength] = useState(120)
  const [depth, setDepth] = useState(10)
  const [scope, changeScope] = useState<Scope>('visible')
  const [reset, resetAt] = useState<{ time: number; epoch: number }>()
  const [display, setDisplay] = useState(defaults)
  const [open, toggle] = useState(false)
  const patch = (p: Partial<Settings>) => setDisplay((s) => ({ ...s, ...p }))
  const data = useMemo(
    () =>
      buildFlow(history, {
        window: length,
        levels: depth,
        floor: display.floor,
        scope,
        reset: reset?.epoch === epoch ? reset.time : undefined,
        live,
      }),
    [history, length, depth, display.floor, scope, reset, epoch, live],
  )
  return (
    <section className={'tw-page dm' + (embedded ? ' dm-embedded' : '')} aria-label="Depth map">
      <div className="tw-actions">
        <strong>{symbol}</strong>
        {status}
        {controls}
        <label>
          Window
          <select
            aria-label="Depth samples"
            value={length}
            onChange={(e) => setLength(Number(e.target.value))}
          >
            {[30, 60, 120, 240].map((n) => (
              <option key={n} value={n}>
                {n} books
              </option>
            ))}
          </select>
        </label>
        <label>
          Levels
          <select
            aria-label="Depth levels per side"
            value={depth}
            onChange={(e) => setDepth(Number(e.target.value))}
          >
            {[5, 10, 12, live ? 20 : 24].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button aria-pressed={display.volume} onClick={() => patch({ volume: !display.volume })}>
          Volume bars
        </button>
        <label>
          CVD
          <select
            aria-label="Cumulative volume delta"
            value={display.cvd}
            onChange={(e) => patch({ cvd: e.target.value as Display['cvd'] })}
          >
            <option value="net">Net</option>
            <option value="split">Split</option>
            <option value="off">Off</option>
          </select>
        </label>
        <button aria-expanded={open} onClick={() => toggle(!open)}>
          <SlidersHorizontal size={13} /> Display
        </button>
      </div>
      {open && <Options display={display} patch={patch} />}
      {data ? (
        <Chart
          key={epoch}
          flow={data}
          display={display}
          scope={scope}
          changeScope={changeScope}
          resetAt={(time) => resetAt(time == null ? undefined : { time, epoch })}
        />
      ) : (
        <div className="dm-placeholder">No two-sided depth to display.</div>
      )}
    </section>
  )
}
