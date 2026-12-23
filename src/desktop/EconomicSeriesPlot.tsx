import { useMemo, useRef, useState } from 'react'
import { useBox } from './ChartSizing.tsx'
import type { LocalStudy } from './economicStudy.ts'

const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 })
export function observation(n: number | null | undefined) {
  if (n == null) return '—'
  if (n !== 0 && (Math.abs(n) < 1e-8 || Math.abs(n) >= 1e12)) return n.toExponential(5)
  return format.format(Object.is(n, -0) ? 0 : n)
}
const palettes = {
  'Blue and gold': ['var(--blue)', 'var(--gold)'],
  'Green and red': ['var(--up)', 'var(--down)'],
  'White and blue': ['var(--text)', 'var(--blue)'],
}
const backgrounds = { Classic: 'var(--ed-row)', Black: '#090909', Navy: '#071526' }
const text = (n: number) =>
  Math.abs(n) >= 1e6 || (n !== 0 && Math.abs(n) < 0.0001)
    ? n.toExponential(2)
    : String(+n.toPrecision(5))

function geometry(study: LocalStudy, width: number, style: string) {
  const { rows, b, together } = study
  const split = !!b && !together
  const height = split ? 314 : 225
  const dates = rows.map((r) => Date.parse(r.key))
  const left = 76,
    right = width - 10
  const x = (i: number) =>
    rows.length === 1
      ? (left + right) / 2
      : left + ((dates[i] - dates[0]) / (dates.at(-1)! - dates[0])) * (right - left)
  const keys = b ? (['primary', 'secondary'] as const) : (['primary'] as const)
  function axis(index: number) {
    let lo = Infinity,
      hi = -Infinity
    for (const row of rows) {
      for (const key of split ? [keys[index]] : keys) {
        const v = row[key]?.result
        if (v != null) {
          lo = Math.min(lo, v)
          hi = Math.max(hi, v)
        }
      }
    }
    const top = 14 + index * 146,
      bottom = split ? top + 118 : height - 28
    const y = (n: number) =>
      lo === hi ? (top + bottom) / 2 : top + ((hi - n) / (hi - lo)) * (bottom - top)
    const ticks = !Number.isFinite(lo) ? [] : lo === hi ? [lo] : [hi, lo + (hi - lo) / 2, lo]
    return { top, bottom, y, ticks }
  }
  const axes = split ? [axis(0), axis(1)] : [axis(0)]
  const lines = keys.map((key, j) => {
    const axis = axes[split ? j : 0]
    const path: string[] = []
    const dots: string[] = []
    let last = false
    rows.forEach((r, i) => {
      const n = r[key]?.result
      if (n == null) {
        last = false
        return
      }
      const px = x(i).toFixed(2),
        py = axis.y(n).toFixed(2)
      const start = !last || r.gap
      const end = rows[i + 1]?.gap || rows[i + 1]?.[key]?.result == null
      if (style === 'Dots' || (start && end)) dots.push('M' + px + ' ' + py + 'h0.01')
      else
        path.push(
          start ? 'M' + px + ' ' + py : style === 'Steps' ? 'H' + px + 'V' + py : 'L' + px + ' ' + py,
        )
      last = true
    })
    return { key, axis, path: path.join(' '), dots: dots.join(' ') }
  })
  const xs = dates.map((_, i) => x(i))
  return { height, axes, lines, xs, left, right }
}

export function EconomicSeriesPlot({
  study,
  pinned,
  pin,
}: {
  study: LocalStudy
  pinned: number
  pin: (index: number) => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const box = useBox(host)
  const width = Math.max(238, box.width)
  const [style, choose] = useState('Line')
  const [palette, color] = useState<keyof typeof palettes>('Blue and gold')
  const [background, paint] = useState<keyof typeof backgrounds>('Classic')
  const [grid, showGrid] = useState(true)
  const [cursor, showCursor] = useState(true)
  const [hover, inspect] = useState<{ study: LocalStudy; index: number } | null>(null)
  const { height, left, right, xs, lines, axes } = useMemo(
    () => geometry(study, width, style),
    [study, width, style],
  )
  const focus = hover?.study === study ? hover.index : pinned
  const { rows, a, b, unitA, unitB } = study
  const row = rows[focus]
  const av = observation(row.primary?.result) + ' ' + unitA
  const bv = observation(row.secondary?.result) + ' ' + unitB
  const description = row.label + ' · ' + a.id + ' ' + av + (b ? ' · ' + b.id + ' ' + bv : '')
  function nearest(target: SVGSVGElement, px: number) {
    const rect = target.getBoundingClientRect()
    const distance = ((px - rect.left) * width) / rect.width
    let lo = 0,
      hi = xs.length - 1
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (xs[mid] < distance) lo = mid + 1
      else hi = mid
    }
    return lo > 0 && distance - xs[lo - 1] < xs[lo] - distance ? lo - 1 : lo
  }
  const colors = palettes[palette]
  return (
    <div className="ed-plot el-plot">
      <div className="ed-legend">
        <b>{row.label}</b>
        <span>
          {a.id} <b style={{ color: colors[0] }}>{av}</b>
        </span>
        {b && (
          <span>
            {b.id} <b style={{ color: colors[1] }}>{bv}</b>
          </span>
        )}
        <small>{axes.length === 2 ? 'Separate scales · A above B' : b ? 'Shared scale' : ''}</small>
      </div>
      <div ref={host}>
        <svg
          role="slider"
          tabIndex={0}
          aria-label="Inspect local observations"
          aria-valuemin={1}
          aria-valuemax={rows.length}
          aria-valuenow={focus + 1}
          aria-valuetext={description}
          viewBox={'0 0 ' + width + ' ' + height}
          height={height}
          style={{ background: backgrounds[background] }}
          onPointerMove={(e) => {
            if (e.pointerType !== 'touch') inspect({ study, index: nearest(e.currentTarget, e.clientX) })
          }}
          onPointerLeave={() => inspect(null)}
          onClick={(e) => {
            inspect(null)
            pin(nearest(e.currentTarget, e.clientX))
          }}
          onKeyDown={(e) => {
            if (e.altKey || e.ctrlKey || e.metaKey) return
            const keys: Record<string, number> = {
              Home: 0,
              End: rows.length - 1,
              ArrowLeft: pinned - 1,
              ArrowRight: pinned + 1,
              ArrowUp: pinned + 1,
              ArrowDown: pinned - 1,
              PageUp: pinned + 20,
              PageDown: pinned - 20,
            }
            if (!Object.hasOwn(keys, e.key)) return
            e.preventDefault()
            e.stopPropagation()
            inspect(null)
            pin(Math.max(0, Math.min(rows.length - 1, keys[e.key])))
          }}
        >
          {axes.map((axis, i) => (
            <g key={i}>
              {axis.ticks.map((n, j) => (
                <g key={j}>
                  {grid && (
                    <line x1={left} x2={right} y1={axis.y(n)} y2={axis.y(n)} className="ed-grid" />
                  )}
                  <text
                    x={left - 7}
                    y={axis.y(n) + 4}
                    textAnchor="end"
                    style={{ color: axes.length === 2 ? colors[i] : undefined }}
                  >
                    {text(n)}
                  </text>
                </g>
              ))}
              {!axis.ticks.length && (
                <text x={10} y={(axis.top + axis.bottom) / 2}>
                  No values in view
                </text>
              )}
            </g>
          ))}
          {cursor && <line x1={xs[focus]} x2={xs[focus]} y1={8} y2={height - 22} className="ed-guide" />}
          {lines.map(({ key, axis, path, dots }, i) => {
            const n = row[key]?.result
            return (
              <g key={key} fill="none" stroke={colors[i]}>
                <path d={path} strokeWidth={1.65} strokeDasharray={i ? '5 2' : undefined} />
                <path d={dots} strokeWidth={3.8} strokeLinecap="round" />
                {n != null && (
                  <circle
                    cx={xs[focus]}
                    cy={axis.y(n)}
                    r={i ? 5 : 3}
                    fill={i ? 'none' : colors[i]}
                    strokeWidth="1.5"
                  />
                )}
              </g>
            )
          })}
          <text x={6} y={height - 6}>
            {rows[0].label}
          </text>
          {rows.length > 1 && (
            <text x={width - 6} y={height - 6} textAnchor="end">
              {rows.at(-1)!.label}
            </text>
          )}
        </svg>
      </div>
      <details>
        <summary>Chart settings</summary>
        <div className="ed-tools">
          <label>
            Style
            <select aria-label="Style" value={style} onChange={(e) => choose(e.target.value)}>
              {['Line', 'Steps', 'Dots'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Colors
            <select
              aria-label="Colors"
              value={palette}
              onChange={(e) => color(e.target.value as keyof typeof palettes)}
            >
              {Object.keys(palettes).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            Background
            <select
              aria-label="Background"
              value={background}
              onChange={(e) => paint(e.target.value as keyof typeof backgrounds)}
            >
              {Object.keys(backgrounds).map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            <input type="checkbox" checked={grid} onChange={(e) => showGrid(e.target.checked)} />
            Grid
          </label>
          <label>
            <input type="checkbox" checked={cursor} onChange={(e) => showCursor(e.target.checked)} />
            Cursor
          </label>
        </div>
      </details>
    </div>
  )
}
