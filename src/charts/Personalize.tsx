import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link2, ArrowLeft, ChevronRight, Clock3, Library, Star, SlidersHorizontal } from 'lucide-react'
import { canAggregate, baseMinutes, readBucket } from './aggregation.ts'
import { intervals } from '../../shared/symbols.ts'
import { displayColors } from './appearance.ts'
import { maxCount, readSpan, spanBars, spanLabel, tradingDate, type WindowUnit } from './chartModes.ts'
import { type Controls } from './ChartControls.tsx'
import { ChartShelf } from './ChartShelf.tsx'
import {
  chartSetKey,
  readFrame,
  readStyle,
  readStudySet,
  readToolSet,
  stylePatch,
  studyPatch,
  type FrameSet,
  type StudySet,
} from './chartSets.ts'
import { styleNames } from './settings.ts'
import { isIntraday } from './studies.ts'
import { StudyEditor, SortRow, reorder } from './StudyEditor.tsx'
import { initialTools, maxTools, toolActions, toolList, type QuickTool } from './toolActions.ts'

const sections = {
  sync: { label: 'Synchronize charts', Icon: Link2 },
  styles: { label: 'Saved styles', Icon: Library },
  time: { label: 'Time frame & favorites', Icon: Clock3 },
  tools: { label: 'My Tools', Icon: Star },
  sets: { label: 'Study sets', Icon: Library },
  plots: { label: 'Moving averages & plots', Icon: SlidersHorizontal },
}
type Section = keyof typeof sections
type PageProps = { controls: Controls; close: () => void }

export function Personalize({
  controls: p,
  close,
  kind,
  children,
}: PageProps & { kind: 'style' | 'studies' | 'time' | 'tools'; children?: ReactNode }) {
  const [section, show] = useState<Section | null>(kind === 'time' || kind === 'tools' ? kind : null)
  const box = useRef<HTMLDivElement>(null)
  const last = useRef<Section | null>(null)
  useLayoutEffect(() => {
    const root = box.current
    if (!root) return
    if (section) {
      root.querySelector<HTMLButtonElement>('.ct-kit-heading button')?.focus({ preventScroll: true })
    } else if (last.current) {
      root
        .querySelector<HTMLButtonElement>('[data-config="' + last.current + '"]')
        ?.focus({ preventScroll: true })
    }
    if (section || last.current) root.closest('.ct-chart-pop')?.scrollTo(0, 0)
    last.current = section
  }, [section])
  const source = p.source ?? 'demo'
  const { prefs, change } = p
  if (!section) {
    const choices: Section[] = kind === 'style' ? ['time', 'styles', 'tools', 'sync'] : ['sets', 'plots']
    return (
      <div ref={box}>
        {choices.map((id) => {
          const { Icon, label } = sections[id]
          return (
            <button type="button" key={id} data-config={id} onClick={() => show(id)}>
              <Icon size={15} />
              {label}
              <ChevronRight size={14} />
            </button>
          )
        })}
        {children}
      </div>
    )
  }
  return (
    <div className="ct-kit" ref={box}>
      <div className="ct-kit-heading">
        <button
          type="button"
          aria-label={kind === 'time' || kind === 'tools' ? 'Close panel' : 'Back'}
          onClick={() => (kind === 'time' || kind === 'tools' ? close() : show(null))}
        >
          <ArrowLeft size={16} />
          {sections[section].label}
        </button>
        <button type="button" onClick={close}>
          Done
        </button>
      </div>
      {section === 'sync' && (
        <>
          {p.sync.available ? (
            <>
              <p className="ct-chart-fineprint">
                Apply to this symbol link group, including its open chart windows. Use just the time
                ranges available on each chart.
              </p>
              <label className="ct-checkbox">
                <input type="checkbox" checked={p.sync.cursor} onChange={p.sync.toggleCursor} />
                Synchronize crosshairs
              </label>
              <label className="ct-checkbox">
                <input type="checkbox" checked={p.sync.range} onChange={p.sync.toggleRange} />
                Synchronize time ranges
              </label>
              <button
                type="button"
                className="ct-primary"
                disabled={!p.sync.range || !p.bars.length}
                onClick={() => {
                  p.sync.publish()
                  close()
                }}
              >
                Match this time range
              </button>
              <p className="ct-chart-fineprint">
                The crosshair uses each chart’s own close. Pan or zoom to align overlapping bars. Pinned
                charts and replay stay independent.
              </p>
            </>
          ) : (
            <p className="ct-chart-fineprint">
              {p.replaying
                ? 'Exit replay to link this chart.'
                : 'Unpin this chart and choose a symbol link group to synchronize.'}
            </p>
          )}
        </>
      )}
      {section === 'plots' && (
        <StudyEditor prefs={prefs} colors={displayColors(p.classic, prefs.appearance)} change={change} />
      )}
      {section === 'sets' && (
        <>
          <p className="ct-chart-fineprint">
            Save this chart’s studies, periods and line styles. Load the set in any chart without
            changing the symbol or time frame.
          </p>
          <ChartShelf
            storageKey={chartSetKey(source, 'studies')}
            noun="study set"
            value={studyPatch(prefs)}
            read={readStudySet}
            apply={(set) => {
              change(set)
              close()
            }}
            describe={studySummary}
          />
        </>
      )}
      {section === 'styles' && <StyleSets controls={p} close={close} />}
      {section === 'time' && <TimeFrames controls={p} close={close} />}
      {section === 'tools' && <ToolSets controls={p} close={close} />}
    </div>
  )
}

function studySummary(s: StudySet) {
  const summary = [
    ...(s.ema ? ['EMA ' + s.emaPeriod] : []),
    ...(s.sma ? ['SMA ' + s.smaPeriod] : []),
    ...(s.vwap ? ['VWAP'] : []),
    ...(s.volume ? ['Volume'] : []),
    ...(s.profile ? ['Profile'] : []),
    ...(s.macd ? ['MACD'] : []),
    ...(s.previousClose ? ['Prev'] : []),
    ...(s.tracks ?? []).map((t) => t.method.toUpperCase() + ' ' + t.period),
    ...s.indicators.map((i) => i.id.toUpperCase()),
  ]
  return summary.length
    ? summary.slice(0, 3).join(' · ') + (summary.length > 3 ? ' +' + (summary.length - 3) : '')
    : 'No studies'
}

function StyleSets({ controls: p, close }: PageProps) {
  const [include, setInclude] = useState(true)
  return (
    <>
      <p className="ct-chart-fineprint">
        Save the chart type, appearance and visible span. Your ticker, interval, drawing sets and manual
        price range stay separate.
      </p>
      <label className="ct-checkbox">
        <input type="checkbox" checked={include} onChange={(e) => setInclude(e.target.checked)} />
        Include studies and line styles
      </label>
      <ChartShelf
        storageKey={chartSetKey(p.source ?? 'demo', 'styles')}
        noun="style"
        value={{ chart: p.prefs, withStudies: include }}
        read={readStyle}
        apply={(v) => {
          p.change(stylePatch(v))
          p.onBounds(null)
          p.onZero(false)
          close()
        }}
        describe={({ chart, withStudies }) =>
          styleNames[chart.style] + ' · ' + chart.appearance.scale + (withStudies ? ' · studies' : '')
        }
      />
    </>
  )
}

const frames: FrameSet[] = [
  { interval: '1m', span: { unit: 'days', count: 1 } },
  { interval: '5m', span: { unit: 'days', count: 5 } },
  { interval: '15m', span: { unit: 'days', count: 10 } },
  { interval: '1h', span: { unit: 'months', count: 1 } },
  { interval: '1d', span: { unit: 'months', count: 3 } },
  { interval: '1d', span: { unit: 'years', count: 1 } },
  { interval: '1d', span: { unit: 'ytd', count: 1 } },
  { interval: '1w', span: { unit: 'years', count: 3 } },
]
const frameName = (item: FrameSet) =>
  spanLabel(item.span) +
  ' · ' +
  (item.bucket ? item.bucket.minutes + 'm from ' + item.interval : item.interval)

function TimeFrames({ controls: p, close }: PageProps) {
  const { span } = p.prefs
  const [unit, setUnit] = useState<WindowUnit | 'auto'>(span?.unit ?? 'auto')
  const [count, setCount] = useState(String(span?.count ?? 100))
  const [interval, setInterval] = useState(p.interval)
  const current = p.prefs.bucket?.base === p.interval ? p.prefs.bucket : undefined
  const [combine, setCombine] = useState(!!current)
  const [minutes, setMinutes] = useState(
    String(current?.minutes ?? (p.interval === '1m' ? 3 : p.interval === '5m' ? 10 : 30)),
  )
  const custom = combine && canAggregate(interval)
  const bucket = custom ? readBucket({ base: interval, minutes: Number(minutes) }) : undefined
  const multiple = canAggregate(interval) ? baseMinutes[interval] : 1
  const numeric = unit !== 'ytd' && unit !== 'all' && unit !== 'auto'
  const nextSpan = readSpan({ unit, count: numeric ? Number(count) : 1 })
  const invalid = (unit !== 'auto' && !nextSpan) || (custom && !bucket)
  const draft: FrameSet = { interval, span: nextSpan, bucket }
  function apply(item: FrameSet) {
    if (item.interval !== p.interval) p.onIntervalChange(item.interval)
    p.change({ span: item.span, bucket: item.bucket })
    if (
      item.interval === p.interval &&
      item.bucket?.minutes === current?.minutes &&
      item.span?.unit === span?.unit &&
      item.span?.count === span?.count
    )
      p.onReset()
    close()
  }
  const intraday = isIntraday(p.interval)
  const summary =
    nextSpan && interval === p.interval && current?.minutes === bucket?.minutes && p.bars.length
      ? spanBars(p.bars, nextSpan, intraday)
      : null
  return (
    <>
      <div className="ct-chart-title">Time frame</div>
      <label className="ct-checkbox">
        <input
          type="checkbox"
          checked={p.prefs.appearance.navigator}
          onChange={(event) =>
            p.change({ appearance: { ...p.prefs.appearance, navigator: event.target.checked } })
          }
        />
        Chart Navigator
      </label>
      <div className="ct-frame-grid">
        {frames.map((item) => (
          <button
            type="button"
            key={frameName(item)}
            aria-pressed={
              !current &&
              item.interval === p.interval &&
              item.span?.count === span?.count &&
              item.span?.unit === span?.unit
            }
            onClick={() => apply(item)}
          >
            {frameName(item)}
          </button>
        ))}
      </div>
      <div className="ct-chart-title">Custom span</div>
      <div className="ct-kit-row ct-time-input">
        {numeric && (
          <input
            type="number"
            step="1"
            inputMode="numeric"
            aria-label="Span length"
            value={count}
            onChange={(e) => setCount(e.target.value)}
            min={1}
            max={maxCount[unit]}
          />
        )}
        <select
          aria-label="Visible span"
          value={unit}
          onChange={(e) => {
            const next = e.target.value as typeof unit
            if (next !== 'auto' && Number(count) > maxCount[next]) setCount('1')
            setUnit(next)
          }}
        >
          <option value="auto">Auto fit</option>
          <option value="bars">Bars</option>
          <option value="days">Days</option>
          <option value="weeks">Weeks</option>
          <option value="months">Months</option>
          <option value="years">Years</option>
          <option value="ytd">Year to date</option>
          <option value="all">All loaded bars</option>
        </select>
        <select
          aria-label="Bar interval"
          value={interval}
          onChange={(e) => setInterval(e.target.value as typeof interval)}
        >
          {intervals.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {canAggregate(interval) && (
        <>
          <label className="ct-checkbox">
            <input type="checkbox" checked={combine} onChange={(e) => setCombine(e.target.checked)} />
            Combine into custom bars
          </label>
          {custom && (
            <>
              <label className="ct-kit-row ct-time-input">
                Minutes per bar
                <input
                  type="number"
                  min={multiple * 2}
                  max={240}
                  step={multiple}
                  aria-label="Minutes per bar"
                  inputMode="numeric"
                  value={minutes}
                  onChange={(e) => setMinutes(e.target.value)}
                />
              </label>
              <p className="ct-chart-fineprint">
                Combines complete {interval} bars from the start of each session segment. Gaps and
                partial bars are skipped.
              </p>
            </>
          )}
        </>
      )}
      {custom && !bucket ? (
        <p className="ct-kit-error" role="alert">
          Use a multiple of {multiple} between {multiple * 2} and 240 minutes.
        </p>
      ) : invalid && numeric ? (
        <p role="alert" className="ct-kit-error">
          Enter a whole number between 1 and {maxCount[unit]}.
        </p>
      ) : (
        summary && (
          <p className="ct-kit-notice">
            {summary.count} of {p.bars.length} loaded bars ·{' '}
            {tradingDate(p.bars[p.bars.length - summary.count].time, intraday)} –{' '}
            {tradingDate(p.bars.at(-1)!.time, intraday)}
            {summary.partial ? ' · Partial history' : ''}
          </p>
        )
      )}
      <button type="button" className="ct-primary" disabled={invalid} onClick={() => apply(draft)}>
        Apply time frame
      </button>
      <p className="ct-chart-fineprint">
        The span uses available bars up to the latest chart date. Calendar periods include weekends.
        Changing the bar interval ends replay. Home restores the selected span.
      </p>
      {!invalid && (
        <ChartShelf
          storageKey={chartSetKey(p.source ?? 'demo', 'frames')}
          noun="favorite"
          value={draft}
          read={readFrame}
          describe={frameName}
          apply={apply}
        />
      )}
    </>
  )
}

function ToolSets({ controls: p, close }: PageProps) {
  const [draft, update] = useState<QuickTool[]>(p.prefs.tools ?? initialTools)
  const apply = (tools?: QuickTool[]) => {
    p.change({ tools })
    close()
  }
  return (
    <>
      <p className="ct-chart-fineprint">
        Pin up to {maxTools} actions to a toolbar on this chart. Save a set to reuse the same buttons in
        another pane.
      </p>
      <div className="ct-kit-row ct-split">
        <button
          type="button"
          className="ct-primary"
          disabled={!draft.length}
          onClick={() => apply(draft)}
        >
          Show toolbar
        </button>
        {p.prefs.tools && (
          <button type="button" onClick={() => apply()}>
            Hide toolbar
          </button>
        )}
      </div>
      <div className="ct-chart-title">
        Order · {draft.length}/{maxTools}
      </div>
      {draft.map((tool, i) => (
        <SortRow
          key={tool}
          index={i}
          length={draft.length}
          label={toolActions[tool]}
          move={(to) => update(reorder(draft, i, to))}
          remove={() => update(draft.filter((v) => v !== tool))}
        />
      ))}
      <div className="ct-chart-title">Add actions</div>
      <div className="ct-frame-grid">
        {toolList
          .filter((tool) => !draft.includes(tool))
          .map((tool) => (
            <button
              type="button"
              key={tool}
              disabled={draft.length >= maxTools}
              onClick={() => update([...draft, tool])}
            >
              + {toolActions[tool]}
            </button>
          ))}
      </div>
      <button type="button" onClick={() => update(initialTools)}>
        Restore default buttons
      </button>
      <ChartShelf
        storageKey={chartSetKey(p.source ?? 'demo', 'tools')}
        noun="tool set"
        value={draft}
        read={readToolSet}
        apply={apply}
        describe={(tools) => tools.map((id) => toolActions[id]).join(', ')}
      />
    </>
  )
}
