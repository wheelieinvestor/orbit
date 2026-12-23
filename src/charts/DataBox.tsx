import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { GripHorizontal, X } from 'lucide-react'
import type { Bar } from '../../shared/model.ts'
import type { Averages } from './plot.ts'
import type { Settings } from './settings.ts'
import { formatTime } from './studies.ts'
import { dataRows, type DataBoxConfig } from './dataBox.ts'

const clamp = (n: number) => Math.max(0, Math.min(1, n))
function locate(node: HTMLElement, x: number, y: number) {
  node.style.left = x * 100 + '%'
  node.style.top = y * 100 + '%'
  node.style.transform = 'translate(' + -100 * x + '%, ' + -100 * y + '%)'
}

export default function DataBox({
  box,
  save,
  symbol,
  bars,
  index,
  intraday,
  values,
  prefs,
  zero,
  replay,
}: {
  box: DataBoxConfig
  save: (next: DataBoxConfig) => void
  symbol: string
  bars: Bar[]
  index: number
  intraday: boolean
  values: Averages
  prefs: Settings
  zero: number | null
  replay: boolean
}) {
  const root = useRef<HTMLElement>(null)
  const drag = useRef<{ id: number; dx: number; dy: number; x: number; y: number } | null>(null)
  const fixed = box.mode === 'Fixed'
  const current = bars[index]
  useLayoutEffect(() => {
    const node = root.current
    const list = node?.querySelector('dl')
    if (!node || !list || fixed) return
    const { ResizeObserver } = node.ownerDocument.defaultView ?? window
    const observer = new ResizeObserver(() => {
      node.toggleAttribute('data-clipped', node.scrollHeight > node.clientHeight + 1)
    })
    observer.observe(node)
    observer.observe(list)
    return () => {
      observer.disconnect()
      node.removeAttribute('data-clipped')
    }
  }, [fixed])
  useLayoutEffect(() => {
    const node = root.current
    const stage = node?.parentElement
    if (!node || !stage) return
    locate(node, box.x, box.y)
    if (fixed) return
    const follow = (e: globalThis.PointerEvent) => {
      if (!e.isPrimary) return
      const rect = stage.getBoundingClientRect()
      const x = e.clientX - rect.left,
        y = e.clientY - rect.top
      const w = node.offsetWidth,
        h = node.offsetHeight
      const ratioX = clamp((x + w + 14 < rect.width ? x + 14 : x - w - 14) / Math.max(1, rect.width - w))
      const ratioY = clamp(
        (y + 12 + h < rect.height ? y + 12 : y - h - 12) / Math.max(1, rect.height - h),
      )
      locate(node, ratioX, ratioY)
    }
    stage.addEventListener('pointermove', follow, true)
    stage.addEventListener('pointerdown', follow, true)
    return () => {
      stage.removeEventListener('pointermove', follow, true)
      stage.removeEventListener('pointerdown', follow, true)
    }
  }, [box, fixed])
  function grab(e: PointerEvent<HTMLButtonElement>) {
    if (e.button !== 0 || !e.isPrimary) return
    const node = root.current!
    const rect = node.getBoundingClientRect()
    drag.current = {
      id: e.pointerId,
      dx: e.clientX - rect.left,
      dy: e.clientY - rect.top,
      x: box.x,
      y: box.y,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const node = root.current!
    const stage = node.parentElement!.getBoundingClientRect()
    d.x = clamp((e.clientX - stage.left - d.dx) / Math.max(1, stage.width - node.offsetWidth))
    d.y = clamp((e.clientY - stage.top - d.dy) / Math.max(1, stage.height - node.offsetHeight))
    locate(node, d.x, d.y)
  }
  function drop(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    save({ ...box, x: d.x, y: d.y })
  }
  function nudge(e: KeyboardEvent<HTMLButtonElement>) {
    const step = e.shiftKey ? 0.25 : 0.05
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
    if (!dx && !dy) return
    e.preventDefault()
    e.stopPropagation()
    save({ ...box, x: clamp(box.x + dx), y: clamp(box.y + dy) })
  }
  return (
    <aside className="ct-data-box" aria-label="Data Box" data-mode={box.mode} ref={root}>
      <header>
        {fixed && (
          <button
            type="button"
            aria-label="Move Data Box"
            title="Drag or use arrow keys to move"
            onPointerDown={grab}
            onPointerMove={move}
            onLostPointerCapture={drop}
            onKeyDown={nudge}
          >
            <GripHorizontal size={15} />
          </button>
        )}
        <b>{symbol}</b>
        <span>{replay ? 'Replay' : 'Data Box'}</span>
        {fixed && (
          <button
            type="button"
            aria-label="Close Data Box"
            onClick={() => save({ ...box, mode: 'Off' })}
          >
            <X size={14} />
          </button>
        )}
      </header>
      <time dateTime={new Date(current.time * 1000).toISOString()}>
        {formatTime(current.time, intraday)}
      </time>
      <dl>
        {dataRows(bars, index, prefs, values, zero, intraday).map(([key, value], i) => (
          <div key={key + i}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </aside>
  )
}
