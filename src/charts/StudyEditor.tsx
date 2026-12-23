import { ArrowDown, ArrowUp, Copy, Eye, EyeOff, Plus, RotateCcw, Trash2 } from 'lucide-react'
import {
  builtInLines,
  methods,
  inputs,
  maxTracks,
  newTrack,
  patterns,
  stroke,
  trackLabel,
  type AverageTrack,
  type Stroke,
} from './studyLines.ts'
import type { Settings } from './settings.ts'
import { moveAxisTarget } from './studyAxis.ts'
import { studies, type Selection } from './indicators.ts'
import type { ChartColors } from './palette.ts'
import { type ReactNode } from 'react'

const names = { ema: 'EMA', sma: 'SMA', vwap: 'VWAP', macd: 'MACD', signal: 'MACD signal' }
export function Pen({
  value,
  label,
  update,
  reset,
}: {
  value: Stroke
  label: string
  update: (next: Stroke) => void
  reset?: () => void
}) {
  function patch(part: Partial<Stroke>) {
    update({ color: value.color, pattern: value.pattern, width: value.width, ...part })
  }
  return (
    <div className="ct-kit-row ct-pen">
      <input
        aria-label={label + ' color'}
        title="Line color"
        type="color"
        value={value.color}
        onChange={(e) => patch({ color: e.target.value })}
      />
      <select
        aria-label={label + ' width'}
        value={value.width}
        onChange={(e) => patch({ width: Number(e.target.value) as Stroke['width'] })}
      >
        {[1, 2, 3, 4].map((width) => (
          <option key={width} value={width}>
            {width} px
          </option>
        ))}
      </select>
      <select
        aria-label={label + ' pattern'}
        value={value.pattern}
        onChange={(e) => patch({ pattern: e.target.value as Stroke['pattern'] })}
      >
        {patterns.map((pattern) => (
          <option key={pattern}>{pattern}</option>
        ))}
      </select>
      <i
        aria-hidden="true"
        style={{ borderTop: value.width + 'px ' + value.pattern.toLowerCase() + ' ' + value.color }}
      />
      {reset && (
        <button
          type="button"
          title="Reset line style"
          aria-label={'Reset ' + label + ' style'}
          onClick={reset}
        >
          <RotateCcw size={13} />
        </button>
      )}
    </div>
  )
}

export function replaceAt<T>(rows: T[], index: number, item: T) {
  return rows.map((x, i) => (i === index ? item : x))
}
export function reorder<T>(values: T[], from: number, to: number) {
  if (from < 0 || to < 0 || from >= values.length || to >= values.length) return values
  const next = [...values]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

export function SortRow({
  label,
  index,
  length,
  move,
  children,
  hidden,
  toggle,
  remove,
}: {
  label: string
  index: number
  length: number
  move: (to: number) => void
  children?: ReactNode
  hidden?: boolean
  toggle?: () => void
  remove?: () => void
}) {
  return (
    <div className="ct-kit-row ct-sort">
      <b>{label}</b>
      {children}
      {toggle && (
        <button
          type="button"
          title={hidden ? 'Show' : 'Hide'}
          aria-label={(hidden ? 'Show ' : 'Hide ') + label}
          onClick={toggle}
        >
          {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      )}
      <button
        type="button"
        title="Move up"
        aria-label={'Move ' + label + ' up'}
        disabled={index === 0}
        onClick={() => move(index - 1)}
      >
        <ArrowUp size={14} />
      </button>
      <button
        type="button"
        title="Move down"
        aria-label={'Move ' + label + ' down'}
        disabled={index === length - 1}
        onClick={() => move(index + 1)}
      >
        <ArrowDown size={14} />
      </button>
      {remove && (
        <button type="button" title="Remove" aria-label={'Remove ' + label} onClick={remove}>
          <Trash2 size={14} />
        </button>
      )}
    </div>
  )
}

export function StudyEditor({
  prefs,
  colors,
  change,
}: {
  prefs: Settings
  colors: ChartColors
  change: (next: Partial<Settings>) => void
}) {
  const tracks = prefs.tracks ?? []
  const list = prefs.indicators
  const full = tracks.length === maxTracks
  const setTracks = (rows: AverageTrack[]) => change({ tracks: rows.length ? rows : undefined })
  const primary = builtInLines.filter((id) => prefs[id === 'signal' ? 'macd' : id])
  return (
    <>
      <div className="ct-chart-title">
        Additional averages · {tracks.length}/{maxTracks}
      </div>
      <button
        type="button"
        className="ct-primary"
        disabled={full}
        onClick={() => setTracks([...tracks, newTrack(tracks)])}
      >
        <Plus size={15} />
        Add moving average
      </button>
      {tracks.map((track, index) => {
        const name = 'Average ' + (index + 1)
        const patch = (change: Partial<AverageTrack>) =>
          setTracks(replaceAt(tracks, index, { ...track, ...change }))
        return (
          <div key={index} className="ct-editor-item">
            <SortRow
              label={trackLabel(track)}
              index={index}
              length={tracks.length}
              hidden={track.hidden}
              toggle={() => patch({ hidden: track.hidden ? undefined : true })}
              remove={() => {
                const next = tracks.filter((_, i) => i !== index)
                change({
                  tracks: next.length ? next : undefined,
                  leftStudy: moveAxisTarget(prefs, next),
                })
              }}
              move={(to) => {
                const next = reorder(tracks, index, to)
                change({ tracks: next, leftStudy: moveAxisTarget(prefs, next) })
              }}
            >
              <button
                type="button"
                title="Duplicate"
                disabled={full}
                aria-label={'Duplicate ' + name}
                onClick={() => setTracks([...tracks, { ...track, color: newTrack(tracks).color }])}
              >
                <Copy size={13} />
              </button>
            </SortRow>
            <div className="ct-kit-row ct-track">
              <select
                aria-label={name + ' method'}
                value={track.method}
                onChange={(e) => patch({ method: e.target.value as AverageTrack['method'] })}
              >
                {Object.entries(methods).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
              <input
                aria-label={name + ' period'}
                key={track.period}
                type="number"
                inputMode="numeric"
                defaultValue={track.period}
                min={1}
                max={500}
                step={1}
                onBlur={(e) => {
                  const input = e.currentTarget
                  if (
                    input.validity.valid &&
                    Number.isInteger(input.valueAsNumber) &&
                    input.valueAsNumber !== track.period
                  )
                    patch({ period: input.valueAsNumber })
                  else input.value = String(track.period)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />
              <select
                aria-label={name + ' input'}
                value={track.input}
                onChange={(e) => patch({ input: e.target.value as AverageTrack['input'] })}
              >
                {Object.entries(inputs).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <Pen label={name} value={track} update={patch} />
          </div>
        )
      })}
      <p className="ct-chart-fineprint">
        Use 1–500 bars. Each average has its own price input and length. Hide a line with the eye icon to
        keep its settings.
      </p>
      {primary.length > 0 && <div className="ct-chart-title">Built-in studies</div>}
      {primary.map((id) => {
        const color =
          id === 'macd' ? colors.macd.value : id === 'signal' ? colors.macd.signal : colors[id]
        const update = (value?: Stroke) => {
          const strokes = { ...prefs.strokes }
          if (value) strokes[id] = value
          else delete strokes[id]
          change({ strokes: Object.keys(strokes).length ? strokes : undefined })
        }
        return (
          <div className="ct-editor-item" key={id}>
            <b>{names[id]}</b>
            <Pen
              label={names[id]}
              value={prefs.strokes?.[id] ?? stroke(color)}
              update={update}
              reset={() => update()}
            />
          </div>
        )
      })}
      {list.length > 0 && (
        <>
          <div className="ct-chart-title">Library studies</div>
          <p className="ct-chart-fineprint">
            The color controls the main plot. Width and pattern apply to lines. Histogram bars follow
            chart spacing.
          </p>
        </>
      )}
      {list.map((item, index) => {
        const def = studies[item.id]
        const patch = (part: Partial<Selection>) =>
          change({ indicators: replaceAt(list, index, { ...item, ...part }) })
        return (
          <div className="ct-editor-item" key={item.id}>
            <SortRow
              label={def.name}
              index={index}
              length={list.length}
              hidden={item.hidden}
              toggle={() => patch({ hidden: item.hidden ? undefined : true })}
              move={(to) => change({ indicators: reorder(list, index, to) })}
              remove={() => change({ indicators: list.filter((_, i) => i !== index) })}
            />
            <Pen
              label={def.short}
              value={item.stroke ?? stroke(def.color)}
              update={(next) => patch({ stroke: next })}
              reset={() => patch({ stroke: undefined })}
            />
          </div>
        )
      })}
    </>
  )
}
