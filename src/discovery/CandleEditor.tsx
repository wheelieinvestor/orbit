import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Copy, Plus, Trash2, X } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { ephemeral } from '../lib/deviceStorage.ts'
import { directions } from './patterns.ts'
import type { PatternSeries } from './patternHistory.ts'
import {
  blankCandle,
  candleDirections,
  comparisons,
  customHits,
  definitionIssue,
  extrema,
  markerColors,
  markerTypes,
  maxCandles,
  maxRelations,
  points,
  ranges,
  rearrange,
  validName,
  type CandleDefinition,
  type CandleRelation,
  type CandleRule,
  type PricePoint,
} from './candleRules.ts'
import './candleEditor.css'

type Port = { index: number; point: PricePoint }
const ports = ['open', 'high', 'low', 'close'] as const
const parts = { body: 'Body', upper: 'Upper wick', lower: 'Lower wick' }
const colors = Object.keys(markerColors) as CandleDefinition['color'][]
const possible = (value: number) => (Number.isFinite(value) ? value : '')

function Choice<T extends string>({
  name,
  value,
  options,
  change,
}: {
  name: string
  value: T
  options: readonly T[]
  change: (v: T) => void
}) {
  return (
    <select aria-label={name} value={value} onChange={(e) => change(e.target.value as T)}>
      {options.map((v) => (
        <option key={v}>{v}</option>
      ))}
    </select>
  )
}

// Draw a feasible example from the three coupled limits. The illustration
// represents one candle at a time and never invents a price level or signal.
function Diagram({ rule }: { rule: CandleRule }) {
  const [min, max] = rule.body,
    [upMin, upMax] = rule.upper,
    [loMin, loMax] = rule.lower
  const maxBody = Math.min(max, rule.direction === 'Doji' ? 10 : 100, 100 - loMin - upMin)
  const minBody = Math.max(min, 100 - loMax - upMax)
  if (!(minBody <= maxBody))
    return (
      <span className="pe-invalid" aria-hidden="true">
        ?
      </span>
    )
  const body = (maxBody + minBody) / 2
  const y = 10 + (Math.max(upMin, 100 - body - loMax) + Math.min(upMax, 100 - body - loMin)) / 2
  const fill =
    rule.direction === 'Up' ? 'var(--up)' : rule.direction === 'Down' ? 'var(--down)' : 'var(--muted)'
  return (
    <svg viewBox="0 0 50 120" width="50" height="108" aria-hidden="true">
      <path d="M25 10 V110" stroke={fill} strokeWidth="2" />
      <rect x="10" y={y} width="30" height={Math.max(1, body)} fill={fill} />
    </svg>
  )
}

export default function CandleEditor({
  initial,
  reserved,
  close,
  save,
  sample,
}: {
  initial: CandleDefinition
  reserved: string[]
  close: () => void
  save: (draft: CandleDefinition) => void
  sample?: PatternSeries
}) {
  const [def, set] = useState(initial)
  const [index, select] = useState(0)
  const [link, begin] = useState<Port | null>(null)
  const drag = useRef<Port | null>(null)
  const { candles, relations } = def
  const rule = candles[index]
  const patch = (delta: Partial<CandleDefinition>) => set({ ...def, ...delta })
  const change = (delta: Partial<CandleRule>) =>
    patch({ candles: candles.map((c, i) => (i === index ? { ...c, ...delta } : c)) })
  const edit = (n: number, delta: Partial<CandleRelation>) =>
    patch({ relations: relations.map((r, i) => (i === n ? { ...r, ...delta } : r)) })
  const move = (to: number | null) => {
    begin(null)
    set(rearrange(def, index, to))
    select(to ?? Math.min(index, candles.length - 2))
  }
  const append = (c: CandleRule) => {
    if (candles.length >= maxCandles) return
    patch({ candles: [...candles, c] })
    select(candles.length)
  }
  const compare = (from: Port, to: Port) => {
    begin(null)
    if (relations.length >= maxRelations || (from.index === to.index && from.point === to.point)) return
    patch({
      relations: [
        ...relations,
        { left: from.index, from: from.point, op: '>', right: to.index, to: to.point, tolerance: 0.5 },
      ],
    })
  }
  const invalid = definitionIssue(def)
  const name = def.name.trim()
  const error =
    invalid ||
    (def.name && !validName(def.name)
      ? 'Use a name with up to 36 visible characters.'
      : reserved.some((n) => n.toLowerCase() === name.toLowerCase())
        ? 'This name is already in the library.'
        : '')
  const named = validName(def.name)
  const last = candles.length - 1
  const count = sample && !invalid ? customHits(def, sample.bars, sample.bars.length).length : undefined
  const number = (i: number, caption: string, value: number, update: (n: number) => void) => (
    <input
      type="number"
      min="0"
      max="100"
      step="any"
      aria-label={caption + ' ' + (i + 1)}
      value={possible(value)}
      onChange={(e) => update(e.target.valueAsNumber)}
    />
  )
  const reference = (i: number, side: 'left' | 'right') => (
    <select
      aria-label={'Rule ' + (i + 1) + ' ' + side + ' candle'}
      value={relations[i][side]}
      onChange={(e) => edit(i, { [side]: Number(e.target.value) })}
    >
      {candles.map((_, n) => (
        <option value={n} key={n}>
          #{n + 1}
        </option>
      ))}
    </select>
  )
  return (
    <Dialog wide title="Candlestick pattern editor" close={close}>
      <div className="pe-editor">
        <div className="pe-header">
          <label>
            Pattern name
            <input
              data-focus
              aria-label="Pattern name"
              placeholder="Name the formation"
              value={def.name}
              maxLength={36}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            Signal
            <Choice
              name="Signal direction"
              options={directions}
              value={def.direction}
              change={(direction) => patch({ direction })}
            />
          </label>
          <label>
            Marker
            <Choice
              name="Marker shape"
              options={markerTypes}
              value={def.marker}
              change={(marker) => patch({ marker })}
            />
          </label>
          <label>
            Color
            <Choice
              name="Marker color"
              options={colors}
              value={def.color}
              change={(color) => patch({ color })}
            />
          </label>
        </div>
        <div className="pe-split">
          <div className="pe-diagram">
            <div className="pe-toolbar">
              <strong>
                Formation · {candles.length}/{maxCandles}
              </strong>
              <button disabled={candles.length === maxCandles} onClick={() => append(blankCandle())}>
                <Plus size={13} />
                Add candle
              </button>
            </div>
            <div className="pe-candles">
              {candles.map((c, i) => (
                <div key={i} className="pe-candle">
                  <button
                    aria-label={'Select candle ' + (i + 1)}
                    aria-pressed={i === index}
                    onClick={() => select(i)}
                  >
                    <span>
                      #{i + 1} · {c.direction}
                    </span>
                    <Diagram rule={c} />
                  </button>
                  <div className="pe-ports">
                    {ports.map((point) => {
                      const port = { point, index: i }
                      return (
                        <button
                          key={point}
                          aria-label={'Candle ' + (i + 1) + ' ' + point}
                          title={'#' + (i + 1) + ' ' + point}
                          aria-pressed={link?.index === i && link.point === point}
                          disabled={relations.length >= maxRelations}
                          draggable
                          onDragStart={(e) => {
                            drag.current = port
                            e.dataTransfer.effectAllowed = 'link'
                            e.dataTransfer.setData('text/plain', point)
                          }}
                          onDragOver={(e) => {
                            if (drag.current) e.preventDefault()
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            if (drag.current) compare(drag.current, port)
                            drag.current = null
                          }}
                          onDragEnd={() => {
                            drag.current = null
                          }}
                          onClick={() => (link ? compare(link, port) : begin(port))}
                        >
                          {point.charAt(0).toUpperCase()}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
            <div className="pe-help" role="status">
              {link ? (
                <>
                  <b>
                    #{link.index + 1} {link.point}
                  </b>{' '}
                  · Pick a second price. <button onClick={() => begin(null)}>Cancel link</button>
                </>
              ) : (
                'Illustrative shapes, oldest first. Select or drag between O, H, L and C to compare prices.'
              )}
            </div>
          </div>
          <div className="pe-inspector">
            <div className="pe-toolbar">
              <strong>Candle {index + 1}</strong>
              <button
                aria-label="Move earlier"
                title="Move earlier"
                disabled={!index}
                onClick={() => move(index - 1)}
              >
                <ArrowLeft size={14} />
              </button>
              <button
                aria-label="Move later"
                title="Move later"
                disabled={index === last}
                onClick={() => move(index + 1)}
              >
                <ArrowRight size={14} />
              </button>
              <button
                aria-label="Duplicate candle"
                title="Duplicate at end"
                disabled={candles.length === maxCandles}
                onClick={() => append(rule)}
              >
                <Copy size={14} />
              </button>
              <button
                aria-label="Remove candle"
                title="Remove candle and its comparisons"
                disabled={!last}
                onClick={() => move(null)}
              >
                <Trash2 size={14} />
              </button>
            </div>
            <div className="pe-values">
              <label>
                Direction
                <Choice
                  name="Candle direction"
                  value={rule.direction}
                  options={candleDirections}
                  change={(direction) => change({ direction })}
                />
              </label>
              <label>
                In formation
                <Choice
                  name="Candle extreme"
                  value={rule.extreme}
                  options={extrema}
                  change={(extreme) => change({ extreme })}
                />
              </label>
            </div>
            <div className="pe-ranges">
              <b>% of range</b>
              <b>Min</b>
              <b>Max</b>
              {ranges.map((k) => (
                <div key={k}>
                  <span>{parts[k]}</span>
                  {number(index, parts[k] + ' minimum for candle', rule[k][0], (v) =>
                    change({ [k]: [v, rule[k][1]] }),
                  )}
                  {number(index, parts[k] + ' maximum for candle', rule[k][1], (v) =>
                    change({ [k]: [rule[k][0], v] }),
                  )}
                </div>
              ))}
            </div>
            <p>Doji body ≤ 10%. Flat bars are excluded.</p>
          </div>
        </div>
        <div className="pe-toolbar">
          <strong>
            Comparisons · {relations.length}/{maxRelations}
          </strong>
          <button
            disabled={relations.length >= maxRelations}
            onClick={() =>
              compare(
                { index: last, point: 'close' },
                { index: Math.max(0, last - 1), point: last ? 'high' : 'open' },
              )
            }
          >
            <Plus size={13} />
            Add comparison
          </button>
        </div>
        {relations.length === 0 ? (
          <p>Every shape and comparison must match.</p>
        ) : (
          <div className="pe-rules">
            {relations.map((r, i) => (
              <div className="pe-rule" key={i}>
                <div>
                  {reference(i, 'left')}
                  <Choice
                    name={'Rule ' + (i + 1) + ' left value'}
                    value={r.from}
                    options={points}
                    change={(from) => edit(i, { from })}
                  />
                </div>
                <Choice
                  name={'Rule ' + (i + 1) + ' comparison'}
                  value={r.op}
                  options={comparisons}
                  change={(op) =>
                    edit(i, { op, tolerance: possible(r.tolerance) === '' ? 0.5 : r.tolerance })
                  }
                />
                <div>
                  {reference(i, 'right')}
                  <Choice
                    name={'Rule ' + (i + 1) + ' right value'}
                    value={r.to}
                    options={points}
                    change={(to) => edit(i, { to })}
                  />
                </div>
                {r.op === 'Near' && (
                  <label>
                    ±{' '}
                    {number(i, 'Tolerance for rule', r.tolerance, (tolerance) => edit(i, { tolerance }))}
                    % of right value
                  </label>
                )}
                <button
                  aria-label={'Remove rule ' + (i + 1)}
                  title="Remove comparison"
                  onClick={() => patch({ relations: relations.filter((_, n) => n !== i) })}
                >
                  <X size={14} />
                </button>
              </div>
            ))}
            <p>
              All rules must match. Midpoint is the body center. Body, range and wick lengths use price
              units.
            </p>
          </div>
        )}
        {error && (
          <p className="pe-error" role="alert">
            {error}
          </p>
        )}
        <div className="pe-actions">
          <div>
            {sample && count !== undefined && (
              <strong>
                {sample.symbol} · {count} {count === 1 ? 'hit' : 'hits'} in {sample.bars.length} loaded
                bars
              </strong>
            )}
            <span>
              {ephemeral ? 'Stored for this session' : 'Saved on this device'} · Selects only this
              pattern
            </span>
          </div>
          <button onClick={close}>Cancel</button>
          <button
            disabled={!named || !!error}
            className="pe-save"
            onClick={() => save({ ...def, name })}
          >
            Save &amp; select
          </button>
        </div>
      </div>
    </Dialog>
  )
}
