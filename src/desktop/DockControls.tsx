import { useRef, useEffect } from 'react'
import { Ellipsis, Home, List, Zap, BriefcaseBusiness, type LucideIcon } from 'lucide-react'
import { clampWidth } from './docks.ts'
import type { Shortcut } from './destinations.ts'
import './arrange.css'
import './quickAccess.css'

const mobileIcons = { Overview: Home, Watchlist: List, 'Quick Trade': Zap, Positions: BriefcaseBusiness }
export function DockButton({
  label,
  Icon,
  current,
  run,
  edit,
  shortKey,
}: {
  label: Shortcut | 'More'
  Icon?: LucideIcon
  current: boolean
  run: () => void
  edit?: () => void
  shortKey?: string
}) {
  const timer = useRef<number | undefined>(undefined)
  const held = useRef(false)
  function cancel() {
    window.clearTimeout(timer.current)
  }
  useEffect(() => cancel, [])
  const Glyph = Icon ?? (label === 'More' ? Ellipsis : mobileIcons[label as keyof typeof mobileIcons])
  return (
    <button
      type="button"
      aria-label={label}
      title={label + (shortKey ? ' · Alt+' + shortKey : '')}
      aria-keyshortcuts={shortKey ? 'Alt+' + shortKey : undefined}
      aria-current={current ? 'page' : undefined}
      data-tab={label}
      onPointerDown={(e) => {
        cancel()
        held.current = false
        if (edit && e.isPrimary && e.button === 0)
          timer.current = window.setTimeout(() => {
            held.current = true
            edit()
          }, 570)
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onContextMenu={(e) => {
        if (edit) {
          e.preventDefault()
          cancel()
          held.current = true
          edit()
        }
      }}
      onClick={(e) => {
        if (!held.current || e.detail === 0) run()
        held.current = false
      }}
    >
      <Glyph size={edit ? 19 : 15} />
      {label === 'MarketWatch' && edit ? (
        <span>
          Market<span className="ws-watch-tail">Watch</span>
        </span>
      ) : (
        label
      )}
    </button>
  )
}

export function SideGrip({
  name,
  side,
  current,
  min,
  max,
  resize,
  reset,
  style,
}: {
  name: string
  side: 'left' | 'right'
  current: number
  min: number
  max: number
  resize: (value: number) => void
  reset: () => void
  style: 'rail' | 'ticket'
}) {
  const left = side === 'left'
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={name}
      aria-valuenow={Math.round(current)}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={Math.round(current) + ' pixels'}
      aria-orientation="vertical"
      className={style === 'rail' ? 'rail-resize dock-grip' : 'ticket-resize dock-grip'}
      title={name + ' · Drag or use the arrow keys. Double-click to reset.'}
      onPointerDown={(e) => {
        if (e.button === 0) {
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
        }
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
        const r = e.currentTarget.parentElement!.getBoundingClientRect()
        resize(clampWidth(left ? e.clientX - r.left : r.right - e.clientX, min, max))
      }}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Enter'].includes(e.key)) {
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Enter') reset()
          else
            resize(
              e.key === 'Home'
                ? min
                : e.key === 'End'
                  ? max
                  : clampWidth(
                      current + ((e.key === 'ArrowRight') === left ? 1 : -1) * (e.shiftKey ? 40 : 10),
                      min,
                      max,
                    ),
            )
        }
      }}
    />
  )
}
