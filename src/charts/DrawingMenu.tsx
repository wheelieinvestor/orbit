import { useLayoutEffect, useRef, useState } from 'react'
import {
  AlignJustify,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  ChartLine,
  Circle,
  ChartScatter,
  ChartNoAxesGantt,
  ChartNoAxesColumnIncreasing,
  Radius,
  Shell,
  Search,
  ScanLine,
  UnfoldHorizontal,
  Columns3,
  GitFork,
  Repeat2,
  MoveHorizontal,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Minus,
  MoveUpRight,
  RectangleHorizontal,
  Redo2,
  Ruler,
  SeparatorVertical,
  TextCursorInput,
  Trash2,
  TrendingUp,
  Undo2,
  Unlock,
  ChartSpline,
  Equal,
  type LucideIcon,
} from 'lucide-react'
import type { Controls } from './ChartControls.tsx'
import type { DrawingBook } from './useDrawings.ts'
import { DrawingAlertEditor, WatchList } from './DrawingAlertEditor.tsx'
import type { DrawingHit } from './drawingAlerts.ts'
import { maxDrawingSets } from './drawingSets.ts'
import {
  drawNames,
  drawingLabel,
  deviations,
  isPrice,
  MAX_DRAWINGS,
  minimumBars,
  onePoint,
  threePoint,
  timeDrawing,
  type Drawing,
  type DrawingKind,
  type Deviation,
} from './settings.ts'
import { priceDigits, formatTime, isIntraday } from './studies.ts'
import { Pen, replaceAt } from './StudyEditor.tsx'
import { displayColors } from './appearance.ts'
import type { Stroke } from './studyLines.ts'
import type { Handle } from './drawingMath.ts'
import { isProjection } from './drawingOptions.ts'
import { applyProjection, projectionDraft, ProjectionEditor } from './ProjectionEditor.tsx'
import { DrawingTransfer } from './DrawingTransfer.tsx'
import './drawingTools.css'

const drawTools: Record<DrawingKind, LucideIcon> = {
  quadrant: ChartNoAxesGantt,
  fibArcs: Radius,
  fibFans: UnfoldHorizontal,
  fibSpiral: Shell,
  timeSeries: ChartNoAxesColumnIncreasing,
  regressionLine: ChartScatter,
  gannFans: ScanLine,
  price: Minus,
  trend: TrendingUp,
  horizontal: ArrowRight,
  ray: ArrowUpRight,
  vertical: SeparatorVertical,
  channel: Equal,
  pitchfork: GitFork,
  cycles: Repeat2,
  timeRatios: Columns3,
  timeExtension: MoveHorizontal,
  regression: ChartLine,
  avwap: ChartSpline,
  fib: AlignJustify,
  extension: AlignJustify,
  zone: RectangleHorizontal,
  ellipse: Circle,
  ruler: Ruler,
  arrow: MoveUpRight,
  up: ArrowUp,
  down: ArrowDown,
  note: TextCursorInput,
}
const groups: [string, DrawingKind[]][] = [
  ['Lines & levels', ['price', 'trend', 'horizontal', 'ray', 'vertical', 'quadrant', 'ruler']],
  ['Channels & studies', ['channel', 'pitchfork', 'regressionLine', 'regression', 'gannFans', 'avwap']],
  [
    'Fibonacci & time',
    [
      'fib',
      'extension',
      'fibArcs',
      'fibFans',
      'fibSpiral',
      'timeSeries',
      'timeRatios',
      'timeExtension',
      'cycles',
    ],
  ],
  ['Shapes & notes', ['zone', 'ellipse', 'arrow', 'note', 'up', 'down']],
]

function SetPicker({ book, symbol }: { book: DrawingBook; symbol: string }) {
  const [draft, setDraft] = useState('')
  const [error, setError] = useState(false)
  const [removing, confirm] = useState(false)
  const full = book.sets.length >= maxDrawingSets
  function save(mode: 'copy' | 'rename' | 'empty') {
    if (!book.save(draft, mode)) return setError(true)
    setDraft('')
    setError(false)
  }
  return (
    <>
      <p className="ct-chart-fineprint">
        Default stays on this pane. Select the same named set on other {symbol} charts to share edits.
      </p>
      <label className="ct-kit-row">
        Active set
        <select
          aria-label="Active drawing set"
          value={book.current?.id ?? ''}
          onChange={(e) => book.select(e.target.value)}
        >
          <option value="">Default</option>
          {book.sets.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <div className="ct-chart-title">
        Drawing sets · {book.sets.length}/{maxDrawingSets}
      </div>
      {removing && book.current ? (
        <>
          <p className="ct-kit-notice">
            Delete “{book.current.name}” from all {symbol} charts? This cannot be undone.
          </p>
          <div className="ct-kit-row ct-split">
            <button type="button" onClick={() => confirm(false)}>
              Cancel
            </button>
            <button type="button" onClick={book.remove}>
              Confirm delete
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="ct-kit-row">
            <input
              value={draft}
              placeholder="Set name"
              aria-label="Drawing set name"
              autoComplete="off"
              spellCheck={false}
              maxLength={32}
              onChange={(e) => {
                setDraft(e.target.value)
                setError(false)
              }}
            />
          </div>
          {error && (
            <p role="alert" className="ct-kit-error">
              Enter a unique name other than Default.
            </p>
          )}
          <div className="ct-kit-row ct-split">
            <button type="button" disabled={!draft || full} onClick={() => save('copy')}>
              Save a copy
            </button>
            <button type="button" disabled={!draft || full} onClick={() => save('empty')}>
              Create empty set
            </button>
          </div>
          {book.current && (
            <div className="ct-kit-row ct-split">
              <button type="button" disabled={!draft} onClick={() => save('rename')}>
                Rename set
              </button>
              <button type="button" onClick={() => confirm(true)}>
                Delete set
              </button>
            </div>
          )}
        </>
      )}
      <p className="ct-chart-fineprint">
        Selected sets update as you draw. Deleted sets return their panes to Default.
      </p>
      <DrawingTransfer book={book} symbol={symbol} />
    </>
  )
}

const amount = (n: number) => n.toFixed(priceDigits(n))
function summary(item: Drawing, intraday: boolean) {
  if (item.label) return item.label
  if (item.type === 'price') return amount(item.price)
  if (onePoint(item.type)) return formatTime(item.from.time, intraday)
  if (item.type === 'regression') return deviations[item.mode ?? 'residual']
  if (item.type === 'regressionLine') return 'Fitted closes'
  if (item.type === 'fibSpiral')
    return (item.turns ?? 2) + ' turns · ' + (item.counterclockwise ? 'Counterclockwise' : 'Clockwise')
  if (item.type === 'cycles') return item.cycleLines ? 'Vertical lines' : 'Arcs'
  if (timeDrawing(item.type)) return item.elapsed ? 'Elapsed time' : 'Bar count'
  return amount(item.from.price) + ' → ' + amount(item.to.price)
}
function Manage({ p, edit }: { p: Controls; edit: (index: number) => void }) {
  const { book, drawings, visible, interval } = p
  const [clearing, setClearing] = useState(false)
  const toggle = (index: number, field: 'hidden' | 'locked') => {
    const item = drawings[index]
    book.update(replaceAt(drawings, index, { ...item, [field]: item[field] ? undefined : true }))
  }
  const hidden = drawings.every((x) => x.hidden)
  if (!drawings.length)
    return <p className="ct-chart-fineprint">Choose a drawing tool to get started.</p>
  return (
    <>
      <div className="ct-kit-row ct-split">
        <button
          type="button"
          onClick={() => book.update(drawings.map((x) => ({ ...x, hidden: hidden ? undefined : true })))}
        >
          {hidden ? 'Show all' : 'Hide all'}
        </button>
        <button
          type="button"
          disabled={drawings.every((x) => x.locked)}
          onClick={() => setClearing(true)}
        >
          Clear unlocked
        </button>
      </div>
      {clearing && (
        <div className="ct-kit-row ct-split">
          <button type="button" onClick={() => setClearing(false)}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              book.update(drawings.filter((x) => x.locked))
              setClearing(false)
            }}
          >
            Confirm clear
          </button>
        </div>
      )}
      {drawings.map((item, index) => {
        const name = drawNames[item.type]
        const label = name + ' ' + (index + 1)
        const Hide = item.hidden ? EyeOff : Eye
        const Padlock = item.locked ? Lock : Unlock
        const status = item.hidden ? 'Hidden' : !visible.includes(item) ? 'Off chart' : null
        return (
          <div key={index} className="ct-shelf-item">
            <button
              type="button"
              className="ct-shelf-pick"
              aria-label={'Edit ' + label}
              onClick={() => edit(index)}
            >
              <b>
                {name} {status && '· ' + status}
              </b>
              <small>{summary(item, isIntraday(interval))}</small>
            </button>
            <div className="ct-kit-row">
              <button
                type="button"
                title={item.hidden ? 'Show' : 'Hide'}
                aria-label={(item.hidden ? 'Show ' : 'Hide ') + label}
                onClick={() => toggle(index, 'hidden')}
              >
                <Hide size={14} />
              </button>
              <button
                type="button"
                title={item.locked ? 'Unlock' : 'Lock'}
                aria-label={(item.locked ? 'Unlock ' : 'Lock ') + label}
                onClick={() => toggle(index, 'locked')}
              >
                <Padlock size={14} />
              </button>
              <button
                type="button"
                title="Duplicate"
                aria-label={'Duplicate ' + label}
                disabled={drawings.length >= MAX_DRAWINGS}
                onClick={() =>
                  book.update([...drawings, { ...item, locked: undefined, drawingId: undefined }])
                }
              >
                <Copy size={14} />
              </button>
              <button
                type="button"
                title="Remove"
                aria-label={'Remove ' + label}
                disabled={item.locked}
                onClick={() => book.update(drawings.filter((_, i) => i !== index))}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>
        )
      })}
      <p className="ct-chart-fineprint">
        Choose a drawing to change its label, style or anchors. Off-chart drawings need all original
        anchor bars.
      </p>
      <WatchList controls={p} />
    </>
  )
}

interface MenuProps {
  controls: Controls
  close: () => void
}
function Edit({ controls: p, close, index, back }: MenuProps & { index: number; back: () => void }) {
  const { drawings, book, onDraw, onDrawingAlert, symbol, classic, prefs } = p
  const item = drawings[index]
  const price =
    item.type === 'price' ? item.price : item.type === 'horizontal' ? item.from.price : undefined
  const [level, setLevel] = useState(price?.toString() ?? '')
  const [text, setText] = useState(item.label ?? '')
  const [brush, setBrush] = useState<Stroke | undefined>(item.stroke)
  const [mode, setMode] = useState<Deviation>(item.mode ?? 'residual')
  const [factor, setFactor] = useState(String(item.factor ?? 1))
  const [extend, setExtend] = useState(!!item.extend)
  const [lines, setLines] = useState(!!item.cycleLines)
  const [elapsed, setElapsed] = useState(!!item.elapsed)
  const [extra, setExtra] = useState(() => projectionDraft(item))
  const [channel, setChannel] = useState(false)
  const preview = applyProjection(item, extra, p.bars)
  const first = item.type === 'cycles' ? p.bars.findIndex((b) => b.time === item.from.time) : -1
  const second = item.type === 'cycles' ? p.bars.findIndex((b) => b.time === item.to.time) : -1
  const [period, setPeriod] = useState<string | null>(null)
  const cycleLength = period ?? String(Math.abs(second - first))
  const limit = first < second ? p.bars.length - 1 - first : first
  const normalized = drawingLabel(text)
  const name = drawNames[item.type]
  const colors = displayColors(classic, prefs.appearance)
  const pen: Stroke = {
    color: item.type === 'up' ? colors.up : item.type === 'down' ? colors.down : colors.drawing,
    width: 1,
    pattern: item.type === 'price' || item.type === 'vertical' ? 'Dashed' : 'Solid',
  }
  const ready =
    !!preview &&
    (period === null ||
      (first >= 0 &&
        second >= 0 &&
        Number.isSafeInteger(Number(period)) &&
        Number(period) > 0 &&
        Number(period) <= limit)) &&
    !!(normalized || (!text && item.type !== 'note')) &&
    (price === undefined || isPrice(Number(level))) &&
    (item.type !== 'regression' || (Number(factor) >= 0.1 && Number(factor) <= 10))
  function move(handle: Handle) {
    onDraw(item.type, { edit: { index, handle } })
    close()
  }
  function apply() {
    if (!ready || !preview || item.locked) return
    const patch: Drawing = { ...preview, stroke: brush, label: normalized }
    patch.extend = extend || undefined
    if (patch.type === 'price') patch.price = Number(level)
    if (patch.type === 'horizontal') patch.from = patch.to = { ...patch.from, price: Number(level) }
    if (patch.type === 'regression') Object.assign(patch, { mode, factor: Number(factor) })
    if (patch.type === 'regressionLine' && channel) {
      // A type change is not a line-watch transfer. Retain the selected bars
      // and style only. readDrawings strips the obsolete line options.
      Object.assign(patch, { type: 'regression', drawingId: undefined })
    }
    if (patch.type === 'cycles') {
      patch.cycleLines = lines || undefined
      if (period) {
        const bar = p.bars[first + Math.sign(second - first) * Number(period)]
        if (!bar) return
        patch.to = { ...patch.to, time: bar.time }
      }
    }
    if (patch.type === 'timeRatios' || patch.type === 'timeExtension')
      patch.elapsed = elapsed || undefined
    book.update(replaceAt(drawings, index, patch))
    back()
  }
  function alert(direction: 'above' | 'below') {
    if (price === undefined || !onDrawingAlert) return
    close()
    onDrawingAlert({ symbol, price, direction })
  }
  return (
    <>
      <div className="ct-chart-title">{name}</div>
      {item.locked ? (
        <p className="ct-chart-fineprint">Unlock this drawing to change it.</p>
      ) : (
        <>
          <label className="ct-kit-row">
            {item.type === 'note' ? 'Text' : 'Label'}
            <input
              aria-label="Drawing label"
              placeholder="Label"
              autoComplete="off"
              spellCheck={false}
              maxLength={64}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          {price !== undefined && (
            <label className="ct-kit-row">
              Price{' '}
              <input
                type="number"
                inputMode="decimal"
                step="any"
                value={level}
                aria-label="Drawing price"
                onChange={(e) => setLevel(e.target.value)}
              />
            </label>
          )}
          <Pen
            label="Drawing"
            value={brush ?? pen}
            update={setBrush}
            reset={() => setBrush(undefined)}
          />
          {['trend', 'channel', 'regression', 'quadrant', 'regressionLine'].includes(item.type) && (
            <label className="ct-checkbox">
              <input type="checkbox" checked={extend} onChange={(e) => setExtend(e.target.checked)} />
              Extend right
            </label>
          )}
          {isProjection(item.type) && (
            <ProjectionEditor
              item={item}
              draft={extra}
              bars={p.bars}
              change={setExtra}
              pen={brush ?? pen}
              preview={preview}
            />
          )}
          {item.type === 'regression' && (
            <>
              <label className="ct-kit-row">
                Band method
                <select
                  aria-label="Band method"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as Deviation)}
                >
                  {Object.entries(deviations).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ct-kit-row">
                Width multiplier{' '}
                <input
                  aria-label="Width multiplier"
                  type="number"
                  min={0.1}
                  max={10}
                  step={0.1}
                  inputMode="decimal"
                  value={factor}
                  onChange={(e) => setFactor(e.target.value)}
                />
              </label>
              <p className="ct-chart-fineprint">
                Fitted to closes across both endpoints. Set width from 0.1 to 10 times the selected
                deviation.
              </p>
            </>
          )}
          {item.type === 'avwap' && (
            <p className="ct-chart-fineprint">
              Volume-weighted typical price from your anchor. Zero volume leaves a gap. Missing volume
              stops the line.
            </p>
          )}
          {item.type === 'pitchfork' && (
            <p className="ct-chart-fineprint">
              The median runs from the first pivot through the midpoint of the next two. Move pivots in
              time order.
            </p>
          )}
          {item.type === 'cycles' && (
            <>
              <label className="ct-kit-row">
                Draw as
                <select
                  aria-label="Cycle style"
                  value={lines ? 'lines' : 'arcs'}
                  onChange={(e) => setLines(e.target.value === 'lines')}
                >
                  <option value="arcs">Arcs</option>
                  <option value="lines">Vertical lines</option>
                </select>
              </label>
              {first >= 0 && second >= 0 && (
                <>
                  <label className="ct-kit-row">
                    Period (bars)
                    <input
                      type="number"
                      aria-label="Cycle period in bars"
                      min={1}
                      max={limit}
                      step={1}
                      value={cycleLength}
                      onChange={(e) => setPeriod(e.target.value)}
                    />
                  </label>
                  <p className="ct-chart-fineprint">
                    Choose 1 to {limit} bars. The second anchor moves to that candle.
                  </p>
                </>
              )}
            </>
          )}
          {(item.type === 'timeRatios' || item.type === 'timeExtension') && (
            <>
              <label className="ct-kit-row">
                Calculate by
                <select
                  aria-label="Fibonacci time basis"
                  value={elapsed ? 'time' : 'bars'}
                  onChange={(e) => setElapsed(e.target.value === 'time')}
                >
                  <option value="bars">Bar count</option>
                  <option value="time">Elapsed time</option>
                </select>
              </label>
              <p className="ct-chart-fineprint">
                {item.type === 'timeExtension'
                  ? 'Project the first interval from the third anchor. '
                  : 'Measure from the first anchor. '}
                {elapsed
                  ? 'Targets use the next available candle in that direction.'
                  : 'Bar distances skip gaps and can extend into the right margin.'}
              </p>
            </>
          )}
          {item.type === 'regressionLine' && (
            <>
              <label className="ct-checkbox">
                <input
                  type="checkbox"
                  checked={channel}
                  onChange={(e) => setChannel(e.target.checked)}
                />
                Redraw as regression channel
              </label>
              {channel && (
                <p className="ct-chart-fineprint">
                  Adds residual bands and clears left extension and label placement. Undo restores the
                  line.
                </p>
              )}
            </>
          )}
          <button type="button" className="ct-primary" disabled={!ready} onClick={apply}>
            Apply changes
          </button>
          <div className="ct-chart-title">Reposition on chart</div>
          <div className="ct-kit-row ct-split">
            {item.type === 'price' || onePoint(item.type) ? (
              <button type="button" onClick={() => move('from')}>
                Move anchor
              </button>
            ) : (
              <>
                <button type="button" onClick={() => move('from')}>
                  Move first
                </button>
                <button type="button" onClick={() => move('to')}>
                  Move second
                </button>
                {threePoint(item.type) && (
                  <button type="button" onClick={() => move('third')}>
                    {item.type === 'channel' ? 'Set width' : 'Move third'}
                  </button>
                )}
              </>
            )}
          </div>
        </>
      )}
      <DrawingAlertEditor
        controls={p}
        index={index}
        close={close}
        changed={
          (price !== undefined && price !== Number(level)) ||
          extend !== !!item.extend ||
          (item.type === 'regression' &&
            (mode !== (item.mode ?? 'residual') || Number(factor) !== (item.factor ?? 1)))
        }
      />
      {price !== undefined && onDrawingAlert && (
        <>
          <div className="ct-chart-title">Review a price alert · {amount(price)}</div>
          <div className="ct-kit-row ct-split">
            <button type="button" disabled={price !== Number(level)} onClick={() => alert('above')}>
              Alert above
            </button>
            <button type="button" disabled={price !== Number(level)} onClick={() => alert('below')}>
              Alert below
            </button>
          </div>
        </>
      )}
    </>
  )
}

type Panel = 'tools' | 'sets' | 'manage' | 'edit' | 'note' | 'price' | 'alert'
export function DrawingMenu({ controls: p, close, selection }: MenuProps & { selection?: DrawingHit }) {
  const { symbol, drawings, book, bars, onDraw } = p
  const [panel, setPanel] = useState<Panel>(selection ? 'alert' : 'tools')
  const [target, setTarget] = useState({
    index: selection?.index ?? 0,
    revision: selection?.revision ?? '',
  })
  const [draft, setDraft] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const [query, search] = useState('')
  const words = query.toLowerCase().trim().split(/\s+/)
  const matches = (label: string) => words.every((term) => label.toLowerCase().includes(term))
  const results = groups.map(([name, keys]) => ({
    name,
    keys: keys.filter((key) => matches(drawNames[key])),
  }))
  const typed = matches('Enter price level')
  const mode =
    (panel === 'edit' || panel === 'alert') && target.revision !== book.revision ? 'manage' : panel
  const active = book.current?.name ?? 'Default'
  const canDraw = drawings.length < MAX_DRAWINGS && bars.length > 0
  const hasVolume = bars.some((b) => b.volume !== null && b.volume > 0)
  useLayoutEffect(() => {
    root.current
      ?.querySelector<HTMLButtonElement>('.ct-kit-heading button')
      ?.focus({ preventScroll: true })
  }, [])
  useLayoutEffect(() => {
    const parent = root.current?.parentElement
    if (parent) parent.scrollTop = 0
  }, [mode])
  function begin(type: DrawingKind) {
    if (type === 'note') {
      setDraft('')
      setPanel('note')
      return
    }
    onDraw(type)
    close()
  }
  const back = () => setPanel(mode === 'edit' || mode === 'alert' ? 'manage' : 'tools')
  return (
    <div className="ct-kit ct-drawings" ref={root}>
      <div className="ct-kit-heading">
        {mode === 'tools' ? (
          <b>
            {symbol} drawings · {drawings.length}/{MAX_DRAWINGS}
          </b>
        ) : (
          <button type="button" onClick={back}>
            <ArrowLeft size={14} />
            {mode === 'edit' || mode === 'alert' ? 'Manage drawings' : 'Drawing tools'}
          </button>
        )}
        <button type="button" onClick={close}>
          Done
        </button>
      </div>
      {book.failed && (
        <p className="ct-kit-error" role="alert">
          Edits are temporary on this pane. Storage unavailable.
        </p>
      )}
      {mode === 'alert' && selection && (
        <>
          <div className="ct-chart-title">
            {symbol} · {drawNames[drawings[target.index].type]} {target.index + 1}
          </div>
          {!selection.connector && (
            <DrawingAlertEditor
              controls={p}
              index={target.index}
              close={close}
              changed={false}
              initialLine={selection.line}
            />
          )}
          <button type="button" onClick={() => setPanel('edit')}>
            Edit drawing
          </button>
          {selection.paper && (
            <button
              type="button"
              onClick={() => {
                close()
                selection.paper?.()
              }}
            >
              Paper levels and orders at cursor
            </button>
          )}
        </>
      )}
      {mode === 'tools' && (
        <>
          <div className="ct-kit-row ct-split">
            <button
              type="button"
              aria-label="Drawing sets"
              title={active}
              onClick={() => setPanel('sets')}
            >
              Set · {active}
            </button>
            <button type="button" onClick={() => setPanel('manage')}>
              Manage drawings
            </button>
          </div>
          <div className="ct-kit-row ct-split">
            <button
              type="button"
              aria-label="Undo last drawing"
              disabled={!book.canUndo}
              onClick={() => book.update('undo')}
            >
              <Undo2 size={14} />
              Undo
            </button>
            <button
              type="button"
              aria-label="Redo drawing"
              disabled={!book.canRedo}
              onClick={() => book.update('redo')}
            >
              <Redo2 size={14} />
              Redo
            </button>
          </div>
          <label className="ct-kit-row ct-tool-filter">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              aria-label="Find a drawing"
              placeholder="Find a drawing"
              autoComplete="off"
              maxLength={64}
              value={query}
              onChange={(event) => search(event.target.value)}
            />
          </label>
          {results.map(({ name, keys }, index) =>
            !keys.length && (index !== 0 || !typed) ? null : (
              <section key={name} aria-label={name}>
                <div className="ct-path-group">{name}</div>
                <div className="ct-frame-grid">
                  {keys.map((type) => {
                    const Icon = drawTools[type]
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => begin(type)}
                        disabled={
                          !canDraw || bars.length < minimumBars(type) || (type === 'avwap' && !hasVolume)
                        }
                        title={type === 'avwap' && !hasVolume ? 'Requires volume' : drawNames[type]}
                      >
                        <Icon size={14} />
                        {drawNames[type]}
                      </button>
                    )
                  })}
                  {index === 0 && typed && (
                    <button
                      type="button"
                      disabled={!canDraw}
                      onClick={() => {
                        setDraft('')
                        setPanel('price')
                      }}
                    >
                      Enter price level
                    </button>
                  )}
                </div>
              </section>
            ),
          )}
          {!typed && !results.some(({ keys }) => keys.length) && (
            <p role="status" className="ct-chart-fineprint">
              No matching tools. Try “fib” or “line”.
            </p>
          )}
          {!canDraw && (
            <p className="ct-chart-fineprint">
              {bars.length ? 'Remove a drawing or switch sets to add another.' : 'Waiting for bars.'}
            </p>
          )}
        </>
      )}
      {mode === 'manage' && (
        <Manage
          p={p}
          edit={(index) => {
            setTarget({ index, revision: book.revision })
            setPanel('edit')
          }}
        />
      )}
      {mode === 'sets' && <SetPicker key={book.current?.id ?? ''} book={book} symbol={symbol} />}
      {mode === 'edit' && <Edit controls={p} index={target.index} back={back} close={close} />}
      {mode === 'note' && (
        <>
          <p className="ct-chart-fineprint">
            Enter a note, then choose a point on the chart. Use up to 64 characters.
          </p>
          <div className="ct-kit-row">
            <input
              aria-label="Note text"
              placeholder="Text note"
              autoComplete="off"
              spellCheck={false}
              maxLength={64}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
          <button
            type="button"
            className="ct-primary"
            disabled={!canDraw || !drawingLabel(draft)}
            onClick={() => {
              onDraw('note', { label: drawingLabel(draft) })
              close()
            }}
          >
            Place note
          </button>
        </>
      )}
      {mode === 'price' && (
        <>
          <label className="ct-kit-row">
            Price
            <input
              aria-label="Level price"
              type="number"
              step="any"
              inputMode="decimal"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="ct-primary"
            disabled={!canDraw || !isPrice(Number(draft))}
            onClick={() => {
              book.update([...drawings, { type: 'price', price: Number(draft) }])
              close()
            }}
          >
            Add level
          </button>
        </>
      )}
    </div>
  )
}
