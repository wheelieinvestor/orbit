import {
  memo,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { ChevronLeft, ChevronRight, Minus, Plus, Settings2 } from 'lucide-react'
import { useBox } from '../desktop/ChartSizing.tsx'
import { compact, time, tone } from '../lib/format.ts'
import { useStored } from '../lib/store.ts'
import { CounterControls, TickCounter } from './TickCounter.tsx'
import { readCounter, tickCounter, type CounterSettings } from './counter.ts'
import { brickHeight } from './renko.ts'
import { PriceStepDialog, stepLabel } from './PriceStepDialog.tsx'
import {
  barLimit,
  type Aggregation,
  printKinds,
  supported,
  type PrintBar,
  type PrintCapture,
  type PrintKind,
  type PrintWindow,
} from './bars.ts'
import './printChart.css'

const price = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 8 })
const qty = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 })
const show = (n: number) => price.format(n)
const amount = (n: number) => qty.format(n)
const stamp = (ms: number) => time(ms / 1000) + '.' + String(ms % 1000).padStart(3, '0')
const labels = { ticks: 'Ticks', volume: 'Volume', range: 'Range', renko: 'Renko' }
const unit = { ticks: 'trades', volume: 'shares', range: 'USD', renko: 'USD' }
const prices = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5]
const presets = {
  ticks: [1, 10, 20, 50, 100, 133, 200, 500, 1000],
  volume: [100, 500, 1000, 2000, 5000, 10000, 25000, 100000],
  range: prices,
  renko: prices,
}
const bounds = {
  ticks: 'Choose 1–100,000 whole trades.',
  volume: 'Choose 1–1,000,000,000 whole shares.',
  range: 'Use a positive dollar range up to 1,000,000 with up to six decimals.',
  renko: 'Use a positive USD brick size up to 1,000,000 with up to six decimals.',
}
const zoom = [12, 20, 40, 60, 90, 133, 200, 300] as const
type Style = 'Candles' | 'OHLC' | 'Line'
function shows(b: PrintBar, kind: PrintKind) {
  return kind === 'ticks'
    ? amount(b.trades)
    : kind === 'volume'
      ? amount(b.volume)
      : show(kind === 'renko' ? brickHeight(b) : b.high - b.low)
}
const text = (b: PrintBar) =>
  'Bar ' +
  b.id +
  ' · ' +
  stamp(b.last) +
  ' ET · ' +
  (b.complete ? 'Closed' : 'Partial') +
  ', open ' +
  show(b.open) +
  ', high ' +
  show(b.high) +
  ', low ' +
  show(b.low) +
  ', close ' +
  show(b.close) +
  ', size ' +
  amount(b.volume) +
  ', trades ' +
  b.trades +
  (b.trades === 0 ? ', price-only brick' : '')

function Chart({
  data,
  style,
  vwap,
  symbol,
  compactMode,
  counter,
  counterLocation,
}: {
  data: PrintWindow
  style: Style
  vwap: boolean
  symbol: string
  compactMode: boolean
  counter: ReactNode
  counterLocation: CounterSettings['location']
}) {
  const host = useRef<HTMLDivElement>(null)
  const { width, height } = useBox(host)
  const [cursor, choose] = useState<number | null>(null)
  const [anchor, pan] = useState<number | null>(null)
  const [level, zoomTo] = useState(4)
  const [hover, point] = useState<number | null>(null)
  const { bars, settings } = data
  const renko = settings.kind === 'renko'
  const latest = bars.at(-1)!
  const first = bars[0].id
  const current = cursor === null ? latest.id : Math.min(latest.id, Math.max(first, cursor))
  const W = Math.max(width, 220),
    H = Math.max(height, 134)
  const right = W - Math.min(94, Math.max(78, Math.floor(W * 0.24)))
  const bottom = H - 23
  const top = 12,
    main = Math.round((bottom - top) * 0.74)
  const barSpace = Math.max(10, Math.floor((right - 5) / 3))
  const capacity = Math.min(barSpace, Math.max(bars.length, 12))
  const maxLevel = zoom.findIndex((n) => n >= capacity)
  const lastLevel = maxLevel < 0 ? zoom.length - 1 : maxLevel
  const effectiveLevel = Math.min(level, lastLevel)
  const count = Math.min(bars.length, zoom[effectiveLevel], barSpace)
  const end =
    anchor === null
      ? latest.id
      : Math.max(first + count - 1, current, Math.min(anchor, latest.id, current + count - 1))
  const rows = bars.slice(end - first + 1 - count, end - first + 1)
  const slot = (right - 6) / Math.max(count, Math.min(12, zoom[level]))
  const selected = Math.max(rows[0].id, Math.min(end, hover ?? current))
  const chosen = bars[selected - first]
  const lo = Math.min(...rows.map((b) => (vwap ? Math.min(b.low, b.cumulativeVWAP) : b.low)))
  const hi = Math.max(...rows.map((b) => (vwap ? Math.max(b.high, b.cumulativeVWAP) : b.high)))
  const pad = Math.max(0.000001, hi === lo ? hi * 0.0005 : (hi - lo) * 0.09)
  const vmax = Math.max(...rows.map((b) => b.volume))
  const y = (p: number) => top + ((hi + pad - p) * main) / (hi - lo + 2 * pad)
  const x = (i: number) => 6 + (i + 0.5) * slot
  const vw = Math.max(1, Math.min(renko ? slot - 1 : slot * 0.68, 21))
  const selectedX = x(selected - rows[0].id)
  const follow = () => {
    choose(null)
    pan(null)
    point(null)
  }
  function inspect(id: number) {
    const next = Math.max(first, Math.min(latest.id, id))
    choose(next)
    if (next > end || next < rows[0].id || anchor === null)
      pan(Math.min(latest.id, Math.max(first + count - 1, next + Math.floor(count / 2))))
    point(null)
  }
  function move(direction: number) {
    inspect(current + direction)
  }
  function scale(step: number) {
    const next = Math.max(0, Math.min(lastLevel, effectiveLevel + step))
    zoomTo(next)
    if (cursor !== null)
      pan(Math.min(latest.id, current + Math.floor(Math.min(barSpace, zoom[next]) / 2)))
    point(null)
  }
  function key(e: KeyboardEvent<SVGSVGElement>) {
    switch (e.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        move(-1)
        break
      case 'ArrowRight':
      case 'ArrowUp':
        move(1)
        break
      case 'PageUp':
        move(count)
        break
      case 'PageDown':
        move(-count)
        break
      case '+':
      case '=':
        scale(-1)
        break
      case '-':
        scale(1)
        break
      case 'Home':
        inspect(first)
        break
      case 'End':
        follow()
        break
      default:
        return
    }
    e.preventDefault()
  }
  function hit(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    return (
      rows[0].id +
      Math.max(
        0,
        Math.min(count - 1, Math.floor((((e.clientX - rect.left) * W) / rect.width - 6) / slot)),
      )
    )
  }
  const line = (field: 'cumulativeVWAP' | 'close') =>
    rows.map((b, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(b[field])).join(' ')
  const color = (b: PrintBar) =>
    b.close === b.open ? 'var(--text)' : b.close > b.open ? 'var(--up)' : 'var(--down)'
  const last = rows.at(-1)!
  const nTicks = right < 350 || H < 185 ? 2 : 5
  const decimals = Math.max(2, Math.min(8, Math.ceil(1 - Math.log10((hi - lo + 2 * pad) / nTicks))))
  const axis = (n: number, dp = decimals) => {
    const value = show(Number(n.toFixed(dp)))
    return value.length * 7 + 9 <= W - right ? value : n.toExponential(4)
  }
  // A sparse viewport still reserves at least twelve slots. Fit timestamps
  // to the occupied span so two adjacent bricks never paint over each other.
  const marks = Math.max(1, Math.min(Math.floor((slot * count) / 91), count))
  return (
    <>
      <div className="pc-readout" aria-label="Selected print bar">
        <span className="pc-id">
          #{chosen.id} <b>{chosen.complete ? 'Closed' : 'Partial'}</b>
          {chosen.trades === 0 && ' · Price only'}
        </span>
        {(['open', 'high', 'low', 'close'] as const).map((field) => (
          <span key={field}>
            {field[0].toUpperCase()}{' '}
            <b className={field === 'close' ? tone(chosen.close - chosen.open) : ''}>
              {show(chosen[field])}
            </b>
          </span>
        ))}
        <span>
          Vol <b>{amount(chosen.volume)}</b>
        </span>
        <span>
          Trades <b>{amount(chosen.trades)}</b>
        </span>
        <span>
          Bar VWAP <b>{chosen.volume ? show(chosen.turnover / chosen.volume) : '—'}</b>
        </span>
        {vwap && (
          <span className="pc-vwap">
            Running VWAP <b>{show(chosen.cumulativeVWAP)}</b>
          </span>
        )}
      </div>
      {counterLocation === 'Top' && counter}
      <div className="pc-plot" ref={host} data-compact={compactMode}>
        <svg
          viewBox={'0 0 ' + W + ' ' + H}
          role="slider"
          aria-label="Inspect print bars"
          aria-valuemin={first}
          aria-valuemax={latest.id}
          aria-valuenow={chosen.id}
          aria-valuetext={text(chosen)}
          tabIndex={0}
          onKeyDown={key}
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse' && !e.buttons) point(hit(e))
            else if (e.buttons) inspect(hit(e))
          }}
          onPointerDown={(e) => {
            if (e.isPrimary && e.button === 0) {
              e.currentTarget.focus({ preventScroll: true })
              inspect(hit(e))
            }
          }}
          onPointerLeave={() => point(null)}
        >
          <title>
            {symbol} · {text(chosen)}
          </title>
          {Array.from({ length: nTicks + 1 }, (_, i) => {
            const n = hi + pad - (i * (hi - lo + 2 * pad)) / nTicks
            return (
              <g key={i}>
                <path d={'M0 ' + y(n) + ' H' + right} className="pc-grid" />
                {Math.abs(y(n) - y(last.close)) > 14 && (
                  <text x={right + 5} y={y(n) + 4}>
                    {axis(n)}
                  </text>
                )}
              </g>
            )
          })}
          <path
            d={'M0 ' + (top + main + 8) + ' H' + right + ' M0 ' + bottom + ' H' + right + ' V0'}
            className="pc-grid"
          />
          {Array.from({ length: marks }, (_, i) => Math.floor((i * count) / marks)).map((i) => (
            <g key={i}>
              <path d={'M' + x(i) + ' 0 V' + bottom} className="pc-grid" />
              <text x={Math.min(right - 59, Math.max(5, x(i) - 5))} y={bottom + 15}>
                {time(rows[i].first / 1000)}
              </text>
            </g>
          ))}
          <text x={right + 5} y={top + main + 23}>
            {compact(vmax)}
          </text>
          <text x={right + 5} y={bottom + 15}>
            ET
          </text>
          {rows.map((b, i) => {
            const center = x(i),
              height = Math.max(1, Math.abs(y(b.open) - y(b.close))),
              vol = b.volume ? Math.max(1, ((bottom - top - main - 12) * b.volume) / vmax) : 0
            const cap = Math.min(9, vw / 2)
            return (
              <g
                key={b.id}
                fill={color(b)}
                data-bar={b.id}
                data-state={b.complete ? 'closed' : 'partial'}
              >
                {style === 'Candles' ? (
                  <>
                    {!renko && (
                      <path d={'M' + center + ' ' + y(b.high) + ' V' + y(b.low)} stroke={color(b)} />
                    )}
                    <rect
                      x={center - vw / 2}
                      width={vw}
                      y={Math.min(y(b.open), y(b.close))}
                      height={height}
                      stroke={color(b)}
                      strokeWidth={renko ? 1.2 : 0.6}
                      strokeDasharray={renko && !b.complete ? '3 2' : undefined}
                      fillOpacity={renko && !b.complete ? 0.35 : 1}
                      fill={
                        renko
                          ? b.close < b.open
                            ? color(b)
                            : 'none'
                          : b.complete
                            ? color(b)
                            : 'var(--desk-canvas,var(--deep))'
                      }
                    />
                  </>
                ) : style === 'OHLC' ? (
                  <path
                    stroke={color(b)}
                    strokeWidth={1.4}
                    d={
                      'M' +
                      center +
                      ' ' +
                      y(b.high) +
                      ' V' +
                      y(b.low) +
                      ' M' +
                      (center - cap) +
                      ' ' +
                      y(b.open) +
                      ' h' +
                      cap +
                      ' M' +
                      center +
                      ' ' +
                      y(b.close) +
                      ' h' +
                      cap
                    }
                  />
                ) : null}
                {vol > 0 && (
                  <rect
                    x={center - vw / 2}
                    width={vw}
                    y={bottom - vol}
                    height={vol}
                    opacity={b.complete ? 0.62 : 0.32}
                  />
                )}
              </g>
            )
          })}
          {style === 'Line' && (
            <path d={line('close')} strokeWidth={1.5} fill="none" stroke="var(--blue)" />
          )}
          {vwap && (
            <path d={line('cumulativeVWAP')} strokeWidth={1.3} fill="none" stroke="var(--gold)" />
          )}
          <path
            d={'M0 ' + y(last.close) + ' H' + right}
            stroke={color(last)}
            strokeDasharray="2 4"
            opacity=".6"
          />
          <rect x={right} y={y(last.close) - 9} width={W - right} height={18} fill={color(last)} />
          <text x={right + 4} y={y(last.close) + 4} className="pc-last">
            {axis(last.close, 8)}
          </text>
          <path d={'M' + selectedX + ' 0 V' + bottom} stroke="var(--muted)" strokeDasharray="3 2" />
          <circle cx={selectedX} cy={y(chosen.close)} r={3} stroke="var(--text)" fill="var(--panel)" />
        </svg>
      </div>
      {counterLocation === 'Bottom' && counter}
      <div className="pc-band">
        <span>
          {stamp(chosen.first)} → {stamp(chosen.last)} ET
        </span>
        <span className={chosen.complete ? '' : 'pc-vwap'}>
          Selected #{chosen.id} · {shows(chosen, settings.kind)} / {amount(settings.target)}{' '}
          {unit[settings.kind]}
        </span>
        <div className="pc-actions">
          <button aria-label="Previous print bar" disabled={current === first} onClick={() => move(-1)}>
            <ChevronLeft size={14} />
          </button>
          <button aria-label="Next print bar" disabled={current === latest.id} onClick={() => move(1)}>
            <ChevronRight size={14} />
          </button>
          <button
            aria-label="Zoom in print bars"
            disabled={effectiveLevel === 0}
            onClick={() => scale(-1)}
          >
            <Plus size={14} />
          </button>
          <button
            aria-label="Zoom out print bars"
            disabled={effectiveLevel === lastLevel}
            onClick={() => scale(1)}
          >
            <Minus size={14} />
          </button>
          <button aria-pressed={cursor === null} onClick={follow}>
            Latest
          </button>
        </div>
      </div>
    </>
  )
}

export const PrintChart = memo(function PrintChart({
  capture,
  symbol,
  compactMode = false,
  unavailable = false,
  replay = false,
  local = false,
}: {
  capture: PrintCapture
  symbol: string
  compactMode?: boolean
  unavailable?: boolean
  replay?: boolean
  local?: boolean
}) {
  const data = useSyncExternalStore(capture.subscribe, capture.get)
  const { kind, target } = data.settings
  const renko = kind === 'renko'
  const usd = renko || kind === 'range'
  const help = useId()
  const [draft, set] = useState<{ settings: Aggregation; text: string } | null>(null)
  const value = draft?.settings === data.settings ? draft.text : String(target)
  const [calculator, openCalculator] = useState(false)
  const [style, draw] = useState<Style>('Candles')
  const [counter, setCounter] = useStored('print-counter', readCounter)
  const count = counter.mode === 'Off' ? null : tickCounter(data)
  const [editing, edit] = useState(false)
  const [standardVWAP, setStandardVWAP] = useState(true)
  const [brickVWAP, setBrickVWAP] = useState(false)
  const vwap = renko ? brickVWAP : standardVWAP
  const toggle = renko ? setBrickVWAP : setStandardVWAP
  const valid = /^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(value) && supported(kind, Number(value))
  const latest = data.bars.at(-1)
  function change(mode: PrintKind, n?: number) {
    if (n === undefined) capture.select(mode)
    else if (supported(mode, n)) capture.configure({ kind: mode, target: n })
    set(null)
  }
  return (
    <section className="pc-chart" aria-label="Print chart" data-kind={kind}>
      <div className="pc-toolbar" data-editing={editing}>
        <div className="pc-kinds" role="group" aria-label="Print aggregation">
          {printKinds.map((k) => (
            <button key={k} aria-pressed={kind === k} onClick={() => change(k)}>
              {labels[k]}
            </button>
          ))}
          <button
            className="pc-setup"
            data-long={amount(target).length > 7}
            aria-expanded={editing}
            aria-label="Print chart settings"
            title={amount(target) + ' ' + unit[kind] + ' · Print chart settings'}
            onClick={() => edit(!editing)}
          >
            <Settings2 size={15} />
            <span>
              {amount(target)} {unit[kind]}
            </span>
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (valid) change(kind, Number(value))
          }}
        >
          <input
            type="text"
            aria-label="Bar target"
            aria-describedby={help}
            inputMode={usd ? 'decimal' : 'numeric'}
            value={value}
            maxLength={14}
            aria-invalid={!valid}
            onChange={(e) => set({ settings: data.settings, text: e.target.value })}
          />
          <select
            aria-label="Target presets"
            value=""
            onChange={(e) => change(kind, Number(e.target.value))}
          >
            <option value="" disabled>
              {unit[kind]}
            </option>
            {presets[kind].map((n) => (
              <option value={n} key={n}>
                {amount(n)} {unit[kind]}
              </option>
            ))}
          </select>
          <button disabled={!valid || (!data.step && Number(value) === target)}>Apply</button>
        </form>
        <div className="pc-style">
          {usd && (
            <button className="pc-step-open" aria-haspopup="dialog" onClick={() => openCalculator(true)}>
              Price ticks &amp; ATR
            </button>
          )}
          <select
            aria-label="Print chart style"
            value={renko ? 'Candles' : style}
            disabled={renko}
            onChange={(e) => draw(e.target.value as Style)}
          >
            <option>Candles</option>
            <option>OHLC</option>
            <option>Line</option>
          </select>
          <label title="Volume-weighted average of executions included in this aggregation">
            <input type="checkbox" checked={vwap} onChange={(e) => toggle(e.target.checked)} />
            VWAP
          </label>
          {kind === 'ticks' && <CounterControls settings={counter} change={setCounter} />}
        </div>
      </div>
      {usd && calculator && (
        <PriceStepDialog
          key={kind + data.day}
          kind={kind}
          day={data.day}
          target={target}
          symbol={symbol}
          active={data.step}
          source={local ? 'local' : replay ? 'demo' : 'aries'}
          close={() => openCalculator(false)}
          apply={(step) => {
            if (!capture.applyStep(kind, step)) return false
            set(null)
            return true
          }}
        />
      )}
      {!valid && (
        <p role="alert" className="tw-note">
          {bounds[kind]}
        </p>
      )}
      {data.overflow ? (
        <p className="tw-error" role="alert">
          {renko
            ? 'Renko stopped. Price precision, share size or brick count exceeds the safe range. Use up to eight price decimals, a larger brick or a different capture.'
            : 'Size outside the reliable calculation range. Capture stopped. Choose another data set or restart the stream.'}
        </p>
      ) : data.denied || unavailable ? (
        <p className="tw-note">Time &amp; sales unavailable. Print chart cleared.</p>
      ) : latest ? (
        <>
          <div className="pc-summary">
            <strong>
              {symbol} · {amount(target)} {unit[kind]} per {renko ? 'brick' : 'bar'}
            </strong>
            {data.step && <span className="pc-vwap">{stepLabel(data.step)}</span>}
            <span>{data.day} ET</span>
            <span>{amount(data.used)} prints</span>
            <span>{amount(data.volume)} shares</span>
            <span>
              {amount(latest.id - (latest.complete ? 0 : 1))} closed
              {latest.complete ? '' : ' · 1 partial'}
            </span>
          </div>
          <Chart
            key={data.epoch}
            data={data}
            style={renko ? 'Candles' : style}
            vwap={vwap}
            symbol={symbol}
            compactMode={compactMode}
            counterLocation={counter.location}
            counter={
              count && (
                <TickCounter count={count} replay={replay} settings={counter} change={setCounter} />
              )
            }
          />
        </>
      ) : (
        <p className="tw-note">Waiting for executions. Quotes and daily volume never create bars.</p>
      )}
      <div className="pc-notes">
        <span id={help}>
          {renko
            ? 'USD per brick from the first print. Hollow up, filled down, dashed partial. Reversals need two brick sizes from the last close.'
            : kind === 'range'
              ? 'Closes when high minus low reaches the dollar target.'
              : kind === 'volume'
                ? 'Closes at or above the share target.'
                : 'One tick per execution.'}{' '}
          {renko ? 'Each print counts once. Jump levels can show price only.' : 'Whole trades only.'}
          {data.step && ' Applying a USD target replaces the calculated step.'}
        </span>
        {data.duplicates > 0 && (
          <span>
            {amount(data.duplicates)} {data.duplicates === 1 ? 'duplicate' : 'duplicates'} excluded
          </span>
        )}
        {data.late > 0 && <span>{amount(data.late)} late prints in receipt order</span>}
        {data.ignored > 0 && <span>{amount(data.ignored)} invalid or old prints skipped</span>}
        {latest && latest.id > barLimit && <span>Last {amount(barLimit)} bars retained</span>}
        {data.received > data.retained && (
          <span>Changing aggregation rebuilds from the last {amount(data.retained)} prints.</span>
        )}
      </div>
    </section>
  )
})
