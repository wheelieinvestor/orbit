import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import type { Bar } from '../../shared/model.ts'
import { formatTime } from './studies.ts'
import type { createPlot } from './plot.ts'
import type { ChartColors } from './palette.ts'
import { overviewPoints, overviewWindow, selectWindow, type LogicalWindow } from './navigator.ts'
import './navigator.css'

interface Props {
  plot: RefObject<ReturnType<typeof createPlot> | null>
  bars: Bar[]
  intraday: boolean
  expansion: number
  colors: ChartColors
  onChange: () => void
  onZoom: (factor: number) => void
  onFit: () => void
  onClose: () => void
}

interface Drag {
  id: number
  at: number
  offset: number
  count: number
  mode: 'pan' | 'range'
  initial: LogicalWindow
}

function position(e: PointerEvent<HTMLDivElement>, count: number) {
  const rect = e.currentTarget.getBoundingClientRect()
  return Math.max(0, Math.min(count, ((e.clientX - rect.left) / Math.max(1, rect.width)) * count))
}

export default function ChartNavigator({
  plot,
  bars,
  intraday,
  expansion,
  colors,
  onChange,
  onZoom,
  onFit,
  onClose,
}: Props) {
  const [range, update] = useState<LogicalWindow | null>(null)
  const moving = useRef<Drag | null>(null)
  const count = bars.length
  const points = useMemo(() => overviewPoints(bars), [bars])
  useLayoutEffect(() => {
    // A saved navigator may mount before its parent creates the chart.
    let dispose: (() => void) | undefined
    const attach = () => {
      const view = plot.current
      if (!view) return
      const scale = view.chart.timeScale()
      const receive = (next: LogicalWindow | null) => {
        if (plot.current === view) update(next)
      }
      receive(scale.getVisibleLogicalRange())
      scale.subscribeVisibleLogicalRangeChange(receive)
      dispose = () => {
        if (plot.current === view) scale.unsubscribeVisibleLogicalRangeChange(receive)
      }
    }
    let frame = 0
    if (plot.current) attach()
    else frame = requestAnimationFrame(attach)
    return () => {
      cancelAnimationFrame(frame)
      dispose?.()
    }
  }, [plot])
  const slice = overviewWindow(range, count, expansion)
  const start = slice?.first ?? 0,
    end = slice?.last ?? count - 1
  const text =
    formatTime(bars[start].time, intraday) +
    ' – ' +
    formatTime(bars[end].time, intraday) +
    ' · ' +
    (end - start + 1) +
    ' of ' +
    count +
    ' bars'
  const apply = (next: LogicalWindow | null) => {
    if (!next || !plot.current) return
    plot.current.chart.timeScale().setVisibleLogicalRange(next)
    onChange()
  }
  const shift = (by: number) => {
    if (range && slice && !slice.full) apply(slice.seek(range.from + by))
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button || !slice || !range || count < 3) return
    e.currentTarget.focus({ preventScroll: true })
    e.currentTarget.setPointerCapture(e.pointerId)
    const x = position(e, count)
    const grip = Math.min(
      0.25 * (slice.right - slice.left),
      (9 * count) / Math.max(1, e.currentTarget.clientWidth),
    )
    let at = x
    const inside = x >= slice.left && x <= slice.right
    const resize =
      !e.shiftKey && !slice.full && inside && (x < slice.left + grip || x > slice.right - grip)
    if (resize) at = x < slice.left + grip ? slice.right : slice.left
    const mode = e.shiftKey || slice.full || resize ? 'range' : 'pan'
    const offset = inside ? x - range.from : (slice.width + 1) / 2
    moving.current = { at, offset, id: e.pointerId, mode, initial: range, count }
    if (mode === 'pan' && !inside) apply(slice.seek(x - offset))
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const drag = moving.current
    if (!drag || drag.id !== e.pointerId || count !== drag.count) return
    const x = position(e, count)
    if (drag.mode === 'range') {
      if (Math.abs(x - drag.at) >= 2) apply(selectWindow(drag.at, x, count))
    } else {
      const initial = overviewWindow(drag.initial, count, expansion)
      if (initial) apply(initial.seek(x - drag.offset))
    }
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    if (moving.current?.id === e.pointerId) moving.current = null
  }
  const instruction = slice?.full ? 'Drag to zoom' : 'Drag to pan or resize · Shift-drag a new range'
  return (
    <div
      role="group"
      aria-label="Chart Navigator"
      className="ct-nav"
      style={{ background: colors.background }}
    >
      <button
        type="button"
        aria-label="Move one bar earlier"
        title="Earlier bar (←)"
        disabled={!range || !slice || slice.full || range.from <= -0.49999}
        onClick={() => shift(-1)}
      >
        <ChevronLeft size={15} />
      </button>
      <div
        tabIndex={0}
        role="slider"
        aria-label="Visible chart range"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={start + 1}
        aria-valuetext={text}
        title={text + '\n' + instruction + ' · +/− zoom · F fits all'}
        className="ct-nav-track"
        aria-busy={!slice}
        data-full={slice?.full}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        onKeyDown={(e) => {
          if (!slice || e.altKey || e.ctrlKey || e.metaKey) return
          if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') shift(-1)
          else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') shift(1)
          else if (e.key === 'Home') shift(-Infinity)
          else if (e.key === 'End') shift(Infinity)
          else if (e.key === 'PageDown') shift(Math.max(1, end - start))
          else if (e.key === 'PageUp') shift(-Math.max(1, end - start))
          else if (e.key === '+' || e.key === '=') onZoom(0.75)
          else if (e.key === '-') onZoom(1.35)
          else if (e.key.toLowerCase() === 'f') onFit()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <svg viewBox="0 0 1000 36" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={'0,36 ' + points + ' 1000,36'} fill={colors.blue} opacity={0.14} />
          <polyline points={points} stroke={colors.blue} fill="none" vectorEffect="non-scaling-stroke" />
        </svg>
        {slice && !slice.full && (
          <div
            className="ct-nav-thumb"
            style={{
              left: (100 * slice.left) / count + '%',
              right: 100 * (1 - slice.right / count) + '%',
            }}
          >
            <i />
            <i />
          </div>
        )}
      </div>
      <button
        type="button"
        aria-label="Move one bar later"
        title="Later bar (→)"
        disabled={!range || !slice || slice.full || range.from >= slice.end - 1e-5}
        onClick={() => shift(1)}
      >
        <ChevronRight size={15} />
      </button>
      <div className="ct-nav-window" title={text} aria-hidden="true">
        <span>
          {start + 1}–{end + 1} / {count}
        </span>
        <small>{slice?.full ? 'Drag to zoom' : 'Visible bars'}</small>
      </div>
      <button
        type="button"
        aria-label="Close Chart Navigator"
        title="Close Chart Navigator"
        onClick={onClose}
      >
        <X size={14} />
      </button>
    </div>
  )
}
