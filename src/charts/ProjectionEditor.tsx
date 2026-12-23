import { useState } from 'react'
import { Eye, EyeOff, Plus, RotateCcw, Trash2 } from 'lucide-react'
import type { Bar } from '../../shared/model.ts'
import { Pen, replaceAt } from './StudyEditor.tsx'
import {
  curveText,
  defaultCurves,
  hasCurves,
  isProjection,
  maxCurves,
  maxTurns,
  readCurves,
  type Curve,
  type CurveKind,
} from './drawingOptions.ts'
import { preparePath, regressionCaption } from './drawingPaths.ts'
import type { Drawing } from './settings.ts'
import type { Stroke } from './studyLines.ts'

const curveDraft = (row: Curve) => ({
  value: String(row.value),
  time: row.time === undefined ? '' : String(row.time),
  hidden: !!row.hidden,
  stroke: row.stroke,
})
type Row = ReturnType<typeof curveDraft>
export const projectionDraft = (item: Drawing) => ({
  turns: String(item.turns ?? 2),
  counterclockwise: !!item.counterclockwise,
  growth: String(item.growth ?? 1.618),
  custom: item.growth !== undefined,
  extendLeft: !!item.extendLeft,
  caption: item.caption ?? ('' as const),
  length: null as string | null,
  curves: hasCurves(item.type) ? (item.curves ?? defaultCurves(item.type)).map(curveDraft) : [],
})
type Draft = ReturnType<typeof projectionDraft>
function curves(kind: CurveKind, rows: Row[]) {
  return readCurves(
    kind,
    rows.map(({ time, value, hidden, stroke }) => ({
      time: Number(time),
      value: value.trim() ? Number(value) : NaN,
      hidden,
      stroke,
    })),
  )
}
function interval(item: Drawing, bars: Bar[]) {
  if (item.type !== 'regressionLine') return null
  const first = bars.findIndex((b) => b.time === Math.min(item.from.time, item.to.time))
  const last = bars.findIndex((b) => b.time === Math.max(item.from.time, item.to.time))
  return first < 0 || last <= first
    ? null
    : { first, length: last - first + 1, max: bars.length - first }
}
export function applyProjection(item: Drawing, draft: Draft, bars: Bar[]): Drawing | null {
  if (item.type === 'price' || !isProjection(item.type)) return item
  const result = { ...item }
  if (item.type !== 'fibSpiral') result.caption = draft.caption || undefined
  if (hasCurves(item.type)) {
    const next = curves(item.type, draft.curves)
    if (!next) return null
    result.curves = next
  }
  if (item.type === 'regressionLine' || item.type === 'quadrant')
    result.extendLeft = draft.extendLeft || undefined
  if (item.type === 'regressionLine' && draft.length !== null) {
    const length = Number(draft.length)
    const span = interval(item, bars)
    if (!span || !Number.isSafeInteger(length) || length < 2 || length > span.max) return null
    const side = item.from.time < item.to.time ? 'to' : 'from'
    result[side] = { ...item[side], time: bars[span.first + length - 1].time }
  }
  if (item.type === 'fibSpiral') {
    const turns = Number(draft.turns),
      growth = Number(draft.growth)
    if (
      !Number.isInteger(turns) ||
      turns < 1 ||
      turns > maxTurns ||
      (draft.custom && !(growth >= 1.01 && growth <= 3))
    )
      return null
    result.turns = turns
    result.growth = draft.custom ? growth : undefined
    result.counterclockwise = draft.counterclockwise || undefined
  }
  return result
}
const tips = {
  quadrant: 'First anchor is 100%. The second is 0%. Add levels as fractions from 0 to 1.',
  fibArcs: 'Circles use the second anchor as their center. Enter 0.001 to 8 times the radius.',
  fibFans: 'Enter retracements from 0 to 1. Zero follows the trend. One is horizontal.',
  gannFans: 'Time : price. 1:1 follows the trend. Each unit must be an integer from 1 to 64.',
}
function CurveEditor({
  kind,
  rows,
  change,
  pen,
}: {
  kind: CurveKind
  rows: Row[]
  change: (rows: Row[]) => void
  pen: Stroke
}) {
  const [selected, set] = useState(0)
  const n = Math.min(rows.length - 1, selected)
  const row = rows[n]
  const patch = (fields: Partial<Row>) => change(replaceAt(rows, n, { ...row, ...fields }))
  const valid = curves(kind, rows)
  const gann = kind === 'gannFans'
  const Hide = row.hidden ? EyeOff : Eye
  function add() {
    const choices = gann
      ? Array.from({ length: 16 }, (_, i) => ({ time: i + 1, value: 1 }))
      : [0.236, 0.382, 0.5, 0.618, 0.786, 1, 0.125, 0.25, 0.375, 0.625, 0.75, 0.875, 0.9].map(
          (value) => ({ value }),
        )
    const next = choices.find((c) => curves(kind, [...rows, curveDraft(c)]))
    if (!next) return
    change([...rows, curveDraft(next)])
    set(rows.length)
  }
  return (
    <div className="ct-path-editor">
      <div className="ct-kit-row">
        <select aria-label="Selected curve" value={n} onChange={(e) => set(Number(e.target.value))}>
          {rows.map((r, i) => (
            <option key={i} value={i}>
              {i + 1} · {valid ? curveText(valid[i]) : gann ? r.time + ':' + r.value : r.value}
              {r.hidden ? ' · Hidden' : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          title={row.hidden ? 'Show curve' : 'Hide curve'}
          onClick={() => patch({ hidden: !row.hidden })}
        >
          <Hide size={15} />
        </button>
        <button
          type="button"
          title="Add curve"
          disabled={!valid || rows.length >= maxCurves}
          onClick={add}
        >
          <Plus size={15} />
        </button>
        <button
          type="button"
          title="Remove curve"
          disabled={rows.length === 1}
          onClick={() => {
            change(rows.filter((_, i) => i !== n))
            set(Math.max(0, n - 1))
          }}
        >
          <Trash2 size={15} />
        </button>
        <button
          type="button"
          title="Restore default curves"
          onClick={() => {
            change(defaultCurves(kind).map(curveDraft))
            set(0)
          }}
        >
          <RotateCcw size={15} />
        </button>
      </div>
      <div className="ct-kit-row">
        {gann && (
          <>
            <span>Time</span>
            <input
              type="number"
              min={1}
              max={64}
              step={1}
              aria-label="Time units"
              value={row.time}
              onChange={(e) => patch({ time: e.target.value })}
            />
          </>
        )}
        <span>{gann ? 'Price' : 'Coefficient'}</span>
        <input
          type="number"
          min={gann ? 1 : kind === 'fibArcs' ? 0.001 : 0}
          max={gann ? 64 : kind === 'fibArcs' ? 8 : 1}
          step={gann ? 1 : 'any'}
          aria-label={gann ? 'Price units' : 'Curve coefficient'}
          value={row.value}
          onChange={(e) => patch({ value: e.target.value })}
        />
      </div>
      <Pen
        label="Curve"
        value={row.stroke ?? pen}
        update={(stroke) => patch({ stroke })}
        reset={() => patch({ stroke: undefined })}
      />
      <p className="ct-chart-fineprint">{tips[kind]}</p>
      {!valid && (
        <p role="alert" className="ct-kit-error">
          Use unique values in range and keep at least one curve visible.
        </p>
      )}
    </div>
  )
}

export function ProjectionEditor({
  item,
  draft,
  bars,
  change,
  pen,
  preview,
}: {
  item: Drawing
  draft: Draft
  bars: Bar[]
  change: (value: Draft) => void
  pen: Stroke
  preview: Drawing | null
}) {
  const patch = (value: Partial<Draft>) => change({ ...draft, ...value })
  const span = interval(item, bars)
  const fit = preview?.type === 'regressionLine' && preparePath(preview, bars)?.fit
  return (
    <>
      {(item.type === 'quadrant' || item.type === 'regressionLine') && (
        <label className="ct-checkbox">
          <input
            type="checkbox"
            checked={draft.extendLeft}
            onChange={(e) => patch({ extendLeft: e.target.checked })}
          />
          Extend left
        </label>
      )}
      {item.type !== 'fibSpiral' && (
        <label className="ct-kit-row">
          Level labels
          <select
            aria-label="Level labels"
            value={draft.caption}
            onChange={(e) => patch({ caption: e.target.value as Draft['caption'] })}
          >
            <option value="">Automatic</option>
            <option value="left">Left</option>
            <option value="right">Right</option>
            <option value="off">Hide</option>
          </select>
        </label>
      )}
      {hasCurves(item.type) && (
        <CurveEditor
          kind={item.type}
          rows={draft.curves}
          change={(curves) => patch({ curves })}
          pen={pen}
        />
      )}
      {item.type === 'fibSpiral' && (
        <>
          <label className="ct-kit-row">
            Rotation
            <select
              value={draft.counterclockwise ? 'ccw' : 'cw'}
              onChange={(e) => patch({ counterclockwise: e.target.value === 'ccw' })}
            >
              <option value="cw">Clockwise</option>
              <option value="ccw">Counterclockwise</option>
            </select>
          </label>
          <label className="ct-kit-row">
            Turns
            <input
              type="number"
              min={1}
              max={maxTurns}
              step={1}
              value={draft.turns}
              onChange={(e) => patch({ turns: e.target.value })}
            />
          </label>
          <label className="ct-kit-row">
            Radius growth
            <select
              value={draft.custom ? 'custom' : 'sequence'}
              onChange={(e) => patch({ custom: e.target.value === 'custom' })}
            >
              <option value="sequence">Fibonacci sequence</option>
              <option value="custom">Fixed multiplier</option>
            </select>
          </label>
          {draft.custom && (
            <label className="ct-kit-row">
              Multiplier
              <input
                type="number"
                min={1.01}
                max={3}
                step="any"
                value={draft.growth}
                onChange={(e) => patch({ growth: e.target.value })}
              />
            </label>
          )}
          <p className="ct-chart-fineprint">
            Use 1–{maxTurns} turns. Each turn has four joined arcs.{' '}
            {draft.custom ? 'Enter 1.01 to 3 per arc.' : 'Radii follow 1, 1, 2, 3, 5…'}
          </p>
        </>
      )}
      {item.type === 'timeSeries' && (
        <p className="ct-chart-fineprint">
          Intervals run 1, 1, 2, 3, 5… bars from the first anchor. A dashed End marks an unfinished
          interval.
        </p>
      )}
      {span && (
        <>
          <label className="ct-kit-row">
            Length in bars
            <input
              type="number"
              min={2}
              max={span.max}
              step={1}
              value={draft.length ?? String(span.length)}
              onChange={(e) => patch({ length: e.target.value })}
            />
          </label>
          <p className="ct-chart-fineprint">
            Fit closes over 2–{span.max} bars. Length moves the right endpoint. Extensions retain the
            fit.
          </p>
          {fit && <p className="ct-path-summary">{regressionCaption(fit)}</p>}
        </>
      )}
      {!preview && !hasCurves(item.type) && (
        <p className="ct-kit-error" role="alert">
          Check the range before applying.
        </p>
      )}
    </>
  )
}
