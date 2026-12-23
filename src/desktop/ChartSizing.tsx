import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type RefObject,
} from 'react'
import type { Axis } from './chartLayout.ts'
import './chartSizing.css'

export function useBox(target: RefObject<HTMLDivElement | null>) {
  const [box, measure] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = target.current
    if (!el) return
    const update = () => {
      const width = el.clientWidth,
        height = el.clientHeight
      measure((old) => (old.width === width && old.height === height ? old : { width, height }))
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [target])
  return box
}

type GripProps = {
  label: string
  axis: Axis
  value: number
  min: number
  max: number
  range: number
  style?: CSSProperties
  className?: string
  reverse?: boolean
  reset?: number
  preview?: (v: number | null) => void
  commit: (v: number) => void
}
export function Grip({
  label,
  axis,
  value,
  min,
  max,
  range,
  style,
  className,
  reverse = false,
  reset = 50,
  preview,
  commit,
}: GripProps) {
  const drag = useRef<{
    id: number
    start: number
    value: number
    range: number
    min: number
    max: number
    last: number
  } | null>(null)
  const [active, set] = useState(false)
  const pos = (e: PointerEvent) => (axis === 'x' ? e.clientX : e.clientY)
  const sign = reverse ? -1 : 1
  const bound = (n: number) => Math.max(min, Math.min(max, Math.round(n)))
  function finish(ok: boolean) {
    const state = drag.current
    if (!state) return
    drag.current = null
    set(false)
    preview?.(null)
    if (ok && state.last !== state.value) commit(state.last)
  }
  return (
    <div
      role="separator"
      aria-orientation={axis === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={bound(value)}
      aria-valuetext={bound(value) + '%'}
      title={label + ' · Drag or use arrow keys · Double-click to reset'}
      tabIndex={0}
      style={style}
      className={'cs-grip cs-' + axis + (className ? ' ' + className : '')}
      data-active={active || undefined}
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button !== 0 || drag.current || range <= 0) return
        e.preventDefault()
        e.currentTarget.focus({ preventScroll: true })
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { id: e.pointerId, start: pos(e), value, range, min, max, last: value }
        set(true)
      }}
      onPointerMove={(e) => {
        const state = drag.current
        if (!state || state.id !== e.pointerId) return
        const delta = (sign * (pos(e) - state.start) * 100) / state.range
        const next = Math.max(state.min, Math.min(state.max, Math.round(state.value + delta)))
        if (next !== state.last) {
          state.last = next
          preview?.(next)
        }
      }}
      onPointerUp={(e) => {
        if (drag.current?.id === e.pointerId) finish(true)
      }}
      onPointerCancel={() => finish(false)}
      onLostPointerCapture={() => finish(false)}
      onDoubleClick={() => commit(bound(reset))}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && drag.current) {
          e.preventDefault()
          e.stopPropagation()
          finish(false)
          return
        }
        const step = sign * (e.shiftKey ? 10 : 2)
        const next =
          e.key === 'Home'
            ? min
            : e.key === 'End'
              ? max
              : e.key === 'Enter'
                ? reset
                : e.key === (axis === 'x' ? 'ArrowLeft' : 'ArrowUp')
                  ? value - step
                  : e.key === (axis === 'x' ? 'ArrowRight' : 'ArrowDown')
                    ? value + step
                    : null
        if (next === null) return
        e.preventDefault()
        e.stopPropagation()
        commit(bound(next))
      }}
    />
  )
}
