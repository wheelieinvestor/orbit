import {
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from 'react'
import { ArrowLeft, ArrowRight, Minus, Plus, RotateCcw, Rewind } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import type { Bar, Interval } from '../../shared/model.ts'
import { intervals } from '../../shared/symbols.ts'
import { filledRange, hitBox, volumeSlice, type VolumeSlice } from './equivolume.ts'
import { formatTime, isIntraday, priceDigits } from './studies.ts'
import type { ChartColors } from './palette.ts'

interface EquivolumeProps {
  owner: Document
  close: () => void
  bars: Bar[]
  symbol: string
  interval: Interval
  custom?: number
  onInterval: (interval: Interval) => void
  session: string
  replay?: ReactNode
  startReplay: () => void
  colors: ChartColors
  classic?: boolean
  loading?: boolean
  error?: string | null
}

function geometry(slice: VolumeSlice, width: number, height: number) {
  const axisWidth = Math.max(
    54,
    Math.min(104, Math.max(7, slice.high.toFixed(priceDigits(slice.high)).length) * 7 + 10),
  )
  const plotWidth = Math.max(1, width - axisWidth)
  const frame = Math.max(0.0001, slice.high - slice.low, Math.abs(slice.high) * 0.0002)
  const top = slice.high + frame * 0.06,
    bottom = slice.low - frame * 0.06,
    base = height - 22
  const y = (value: number) => 7 + ((top - value) / (top - bottom)) * (base - 14)
  return { plotWidth, y, base }
}

function paint(
  canvas: HTMLCanvasElement,
  slice: VolumeSlice,
  colors: ChartColors,
  showClose: boolean,
  intraday: boolean,
  width: number,
  height: number,
) {
  const dpr = Math.min(3, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1)
  const ctx = canvas.getContext('2d')
  if (!ctx || !width || height < 44) return
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  ctx.scale(canvas.width / width, canvas.height / height)
  ctx.fillStyle = colors.background
  ctx.fillRect(0, 0, width, height)
  const { plotWidth, y, base } = geometry(slice, width, height)
  ctx.font = '11px "IBM Plex Mono",monospace'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'right'
  ctx.lineWidth = 1
  const steps = slice.high === slice.low ? 1 : Math.min(8, Math.max(1, Math.floor((base - 20) / 45)))
  for (let i = 0; i <= steps; i++) {
    const price = slice.high - ((slice.high - slice.low) * i) / steps
    const line = y(price)
    ctx.fillStyle = colors.grid
    ctx.fillRect(0, line, plotWidth, 1)
    ctx.fillStyle = colors.axis
    ctx.fillText(price.toFixed(priceDigits(slice.high)), width - 6, line, width - plotWidth - 8)
    if (slice.high === slice.low) break
  }
  let previous = -Infinity
  const days = new Set<string>()
  for (const box of slice.boxes) {
    if (box.end <= box.start) continue
    const x = box.start * plotWidth
    if (x - previous < 15) continue
    const date = formatTime(box.bar.time, intraday)
    const day = date.split('  ')[0]
    const firstOfDay = !days.has(day)
    days.add(day)
    const label = intraday && !firstOfDay ? date.split('  ')[1]?.replace(' ET', '') : day
    if (!label || x + ctx.measureText(label).width > plotWidth) continue
    ctx.fillStyle = colors.grid
    ctx.fillRect(x, 0, 1, base)
    ctx.fillStyle = colors.axis
    ctx.textAlign = 'left'
    ctx.fillText(label, x + 3, base + 12)
    previous = x + ctx.measureText(label).width
  }
  ctx.fillStyle = colors.border
  ctx.fillRect(plotWidth, 0, 1, height)
  ctx.fillRect(0, base, width, 1)
  for (const box of slice.boxes) {
    const { bar, direction } = box
    const left = box.start * plotWidth,
      right = box.end * plotWidth
    const w = right - left
    if (!(w > 0)) continue
    const ink = direction === 'flat' ? colors.axis : colors[direction]
    const high = y(bar.high),
      low = y(bar.low)
    const filled = filledRange(box, showClose)
    ctx.fillStyle = ctx.strokeStyle = ink
    if (filled) ctx.fillRect(left, y(filled.high), w, y(filled.low) - y(filled.high))
    // Draw the outline inside the volume interval. Never widen a thin print
    // to make it easier to hit. The selector can reach any bar by index.
    const line = Math.min(1, w)
    ctx.lineWidth = line
    if (low - high <= line) ctx.fillRect(left, high, w, Math.max(1, low - high))
    else ctx.strokeRect(left + line / 2, high + line / 2, w - line, low - high - line)
    if (showClose) ctx.fillRect(left, y(bar.close) - 0.5, w, 1)
  }
}

const shares = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
function EquivolumePlot({
  bars,
  colors,
  interval,
  showClose,
}: {
  bars: Bar[]
  colors: ChartColors
  interval: Interval
  showClose: boolean
}) {
  const intraday = isIntraday(interval)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [{ width, height }, resize] = useState({ width: 0, height: 0 })
  const [size, setSize] = useState<number | null>(null)
  const [back, setBack] = useState(0)
  const [selected, select] = useState<number | null>(null)
  const limit = size ?? (width < 500 ? 30 : 72)
  const slice = useMemo(() => volumeSlice(bars, limit, back)!, [bars, limit, back])
  const count = slice.boxes.length
  const chosen =
    selected === null
      ? slice.boxes[count - 1]
      : (slice.boxes[selected - slice.first] ?? slice.boxes[count - 1])
  const { bar, index, direction } = chosen
  const { plotWidth, y } = geometry(slice, width, height)
  const middle = (plotWidth * (chosen.start + chosen.end)) / 2
  const last = bars.length - 1
  const color = direction === 'flat' ? colors.axis : colors[direction]
  const stamp = formatTime(bar.time, intraday)
  useLayoutEffect(() => {
    const el = canvas.current!
    const { ResizeObserver } = el.ownerDocument.defaultView ?? window
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      resize({ width, height })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    paint(canvas.current!, slice, colors, showClose, intraday, width, height)
  }, [slice, colors, showClose, intraday, width, height])
  function pick(next: number) {
    const i = Math.min(last, Math.max(0, next))
    if (i < slice.first) setBack(bars.length - count - i)
    if (i > slice.last) setBack(last - i)
    select(i)
  }
  function zoom(next: number) {
    const n = Math.min(bars.length, Math.max(1, Math.round(next)))
    setSize(n)
    const relative = count > 1 ? (index - slice.first) / (count - 1) : 0.5
    const start = Math.min(bars.length - n, Math.max(0, index - Math.round(relative * (n - 1))))
    setBack(bars.length - n - start)
  }
  function pointer(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary) return
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left
    const hit = hitBox(slice, x / plotWidth)
    if (hit) select(hit.index)
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    switch (e.key) {
      case 'ArrowLeft':
        pick(index - 1)
        break
      case 'ArrowRight':
        pick(index + 1)
        break
      case 'Home':
        pick(0)
        break
      case 'End':
        pick(last)
        break
      case '+':
      case '=':
        zoom(count * 0.6)
        break
      case '-':
        zoom(Math.max(count + 1, count * 1.6))
        break
      default:
        return
    }
    e.preventDefault()
    e.stopPropagation()
  }
  const q = (value: number) => value.toFixed(priceDigits(bar.close))
  const status = slice.weighted
    ? 'Volume-weighted width'
    : slice.volume === null
      ? 'Equal width · missing volume'
      : 'Equal width · zero volume'
  return (
    <>
      <div className="eq-info">
        <time dateTime={new Date(bar.time * 1000).toISOString()}>{stamp}</time>
        <span>
          H <b>{q(bar.high)}</b>
        </span>
        <span>
          L <b>{q(bar.low)}</b>
        </span>
        <span>
          Close <b style={{ color }}>{q(bar.close)}</b>
        </span>
        <span>
          Volume <b>{bar.volume === null ? 'Unavailable' : shares.format(bar.volume)}</b>
        </span>
        {slice.weighted && (
          <span>
            Share <b>{((chosen.end - chosen.start) * 100).toFixed(2)}%</b>
          </span>
        )}
      </div>
      <div className="eq-stage" style={{ background: colors.background }}>
        <canvas
          ref={canvas}
          data-focus
          tabIndex={0}
          role="slider"
          aria-label="Equivolume bar"
          aria-valuemin={1}
          aria-valuemax={bars.length}
          aria-valuenow={index + 1}
          aria-valuetext={
            stamp +
            ' · high ' +
            q(bar.high) +
            ' · low ' +
            q(bar.low) +
            ' · close ' +
            q(bar.close) +
            ' · volume ' +
            (bar.volume === null ? 'unavailable' : shares.format(bar.volume))
          }
          onKeyDown={key}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            pointer(e)
          }}
          onPointerMove={pointer}
        />
        <i
          aria-hidden="true"
          className="eq-guide"
          style={{ left: middle, borderColor: colors.cursor }}
        />
        <i
          aria-hidden="true"
          className="eq-point"
          style={{ left: middle, top: y(bar.close), background: color }}
        />
      </div>
      <div className="eq-managed">
        <button
          type="button"
          aria-label="Previous box"
          onClick={() => pick(index - 1)}
          disabled={index === 0}
        >
          <ArrowLeft size={14} />
        </button>
        <input
          type="range"
          min={1}
          max={bars.length}
          value={index + 1}
          aria-label="Selected volume bar"
          onChange={(e) => pick(e.target.valueAsNumber - 1)}
        />
        <button
          type="button"
          aria-label="Next box"
          onClick={() => pick(index + 1)}
          disabled={index === last}
        >
          <ArrowRight size={14} />
        </button>
        <button
          type="button"
          aria-label="Show more boxes"
          disabled={count === bars.length}
          onClick={() => zoom(Math.max(count + 1, count * 1.6))}
        >
          <Minus size={15} />
        </button>
        <button
          type="button"
          aria-label="Show fewer boxes"
          disabled={count === 1}
          onClick={() => zoom(count * 0.6)}
        >
          <Plus size={15} />
        </button>
        <button
          type="button"
          aria-label="Show all boxes"
          disabled={count === bars.length}
          onClick={() => zoom(bars.length)}
        >
          All
        </button>
        <button
          type="button"
          aria-label="Latest bars"
          onClick={() => {
            setSize(null)
            setBack(0)
            select(null)
          }}
        >
          <RotateCcw size={14} />
        </button>
      </div>
      <div className="eq-caption">
        <span>{status}</span>
        <span>
          Bars {slice.first + 1}–{slice.last + 1} of {bars.length}
        </span>
        <span>Color follows the previous close</span>
      </div>
    </>
  )
}

export function Equivolume({
  owner,
  close,
  bars,
  interval,
  custom,
  onInterval,
  symbol,
  session,
  replay,
  startReplay,
  colors,
  classic,
  loading,
  error,
}: EquivolumeProps) {
  const [showClose, setShow] = useState(true)
  return (
    <Dialog owner={owner} title={symbol + ' · Equivolume'} close={close} wide>
      <div
        className="ct-equiv"
        data-classic={classic || undefined}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <div className="eq-options">
          <select
            aria-label="Equivolume interval"
            value={custom ? 'custom' : interval}
            onChange={(e) => onInterval(e.target.value as Interval)}
          >
            {custom && <option value="custom">{custom}m</option>}
            {intervals.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
          <span>{session === 'regular' ? 'RTH' : 'EXT'}</span>
          <label>
            <input type="checkbox" checked={showClose} onChange={(e) => setShow(e.target.checked)} />
            Show close
          </label>
          {!replay && (
            <button type="button" disabled={!!error || bars.length < 2} onClick={startReplay}>
              <Rewind size={13} />
              Replay
            </button>
          )}
        </div>
        {replay}
        {!bars.length ? (
          <p role="status">{error ?? (loading ? 'Loading…' : 'No complete bars in this interval.')}</p>
        ) : (
          <>
            {error && !replay && <p role="status">Update unavailable · showing previous bars</p>}
            <EquivolumePlot
              key={[symbol, session, interval, custom, !!replay].join('|')}
              bars={bars}
              colors={colors}
              interval={interval}
              showClose={showClose}
            />
          </>
        )}
      </div>
    </Dialog>
  )
}
