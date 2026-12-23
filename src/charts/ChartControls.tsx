import {
  lazy,
  Suspense,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import type { DrawingHit, OpenDrawing } from './drawingAlerts.ts'
import { createPortal } from 'react-dom'
import { Panel } from '../components/Panel.tsx'
import {
  ChartArea,
  ChartSpline,
  ChartNoAxesColumn,
  ChartCandlestick,
  ChartLine,
  Rows3,
  CalendarDays,
  Check,
  ChevronDown,
  Download,
  LocateFixed,
  Rewind,
  Fullscreen,
  Shrink,
  Maximize2,
  Minimize2,
  PencilRuler,
  Pin,
  Scan,
  Clock3,
  Settings2,
  SlidersHorizontal,
} from 'lucide-react'
import { intervals, supportsExtended } from '../../shared/symbols.ts'
import type { ChartPaneProps } from './ChartPane.tsx'
import type { AnalysisMode } from './AdvancedChart.tsx'
import type { DataBoxMode } from './dataBox.ts'
import type { PriceBounds } from './chartModes.ts'
import { chartColors } from './palette.ts'
import { studyPatch } from './chartSets.ts'
import { QuickStrip } from './QuickStrip.tsx'
import { ComparisonEditor } from './Comparison.tsx'
import { MacdFields } from './MacdStudy.tsx'
import { StudyAxisPicker } from './StudyAxisPicker.tsx'
import { defaults, validPeriod, type Settings, type Drawing, type Style } from './settings.ts'
import { isIntraday } from './studies.ts'
import type { DrawingAlerts } from './useDrawingAlerts.ts'
import type { DrawingStart } from './drawingMath.ts'
import type { ChartSync } from './useChartSync.ts'
import type { DrawingBook } from './useDrawings.ts'

const editors = () => import('./ChartEditors.ts')
const Personalize = lazy(async () => ({ default: (await editors()).Personalize }))
const StyleOptions = lazy(async () => ({ default: (await editors()).StyleOptions }))
const StudyLibrary = lazy(async () => ({ default: (await editors()).StudyLibrary }))
const CompositeChart = lazy(() => import('../composite/CompositeChart.tsx'))
const DrawingMenu = lazy(() => import('./DrawingMenu.tsx').then((m) => ({ default: m.DrawingMenu })))

function Menu({
  classic,
  label,
  button,
  children,
  openDrawing,
  className = '',
}: {
  classic?: boolean
  label: string
  button: ReactNode
  children: (close: () => void, hit?: DrawingHit) => ReactNode
  openDrawing?: RefObject<OpenDrawing | null>
  className?: string
}) {
  const [target, setTarget] = useState<Document | null>(null)
  const [hit, setHit] = useState<DrawingHit>()
  const open = !!target
  const trigger = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    if (!open && hit) setHit(undefined)
  }, [hit, open])
  useLayoutEffect(() => {
    if (!openDrawing) return
    openDrawing.current = (selection) => {
      const el = trigger.current
      if (!el?.offsetWidth) return false
      setHit(selection)
      setTarget(el.ownerDocument)
      return true
    }
    return () => {
      openDrawing.current = null
    }
  }, [openDrawing])
  const close = () => {
    setTarget(null)
    trigger.current?.focus({ preventScroll: true })
  }

  useLayoutEffect(() => {
    if (!open) return
    const control = trigger.current!
    const panel = pop.current!
    const owner = control.ownerDocument
    const view = owner.defaultView!
    const viewport = view.visualViewport
    function reposition() {
      const r = control.getBoundingClientRect()
      if (!r.width) {
        setTarget(null)
        return
      }
      // A phone keyboard can cover much of the layout viewport when editing a study.
      const top = viewport?.offsetTop ?? 0
      const height = viewport?.height ?? view.innerHeight
      const below = top + height - r.bottom - 12
      const above = r.top - top - 12
      const topSide = below < panel.scrollHeight && above > below
      panel.style.maxHeight = Math.min(height - 12, Math.max(70, topSide ? above : below)) + 'px'
      panel.style.left =
        Math.max(6, Math.min(view.innerWidth - panel.offsetWidth - 6, r.right - panel.offsetWidth)) +
        'px'
      const y = topSide ? r.top - panel.offsetHeight - 4 : r.bottom + 4
      panel.style.top = Math.max(top + 6, Math.min(y, top + height - panel.offsetHeight - 6)) + 'px'
    }
    function keyboardResize() {
      reposition()
      const input = owner.activeElement
      if (input instanceof view.HTMLInputElement && panel.contains(input)) {
        input.scrollIntoView({ block: 'nearest' })
      }
    }
    function outside(e: Event) {
      if (e.target instanceof view.Node && !control.contains(e.target) && !panel.contains(e.target)) {
        // Commit an edited period before outside pointerdown unmounts its input.
        const active = owner.activeElement
        if (active instanceof view.HTMLInputElement && panel.contains(active)) active.blur()
        setTarget(null)
      }
    }
    const observer = new view.ResizeObserver(reposition)
    observer.observe(panel)
    observer.observe(control)
    reposition()
    // The first menu open can render a loading status. Hand off focus only
    // once, after its controls exist, and respect any focus the panel set.
    const ready = new view.MutationObserver(focusFirst)
    function focusFirst() {
      if (owner.activeElement !== panel && panel.contains(owner.activeElement)) return ready.disconnect()
      const focusable = panel.querySelectorAll<HTMLElement>('button:enabled,input:enabled')
      const first = Array.from(focusable).find((el) => el.offsetWidth)
      if (first) {
        ready.disconnect()
        first.focus({ preventScroll: true })
      } else if (owner.activeElement !== panel) {
        // Escape must still dismiss a pending or offline menu.
        panel.focus({ preventScroll: true })
      }
    }
    ready.observe(panel, { childList: true, subtree: true })
    focusFirst()
    view.addEventListener('resize', reposition)
    view.addEventListener('scroll', reposition, true)
    viewport?.addEventListener('resize', keyboardResize)
    viewport?.addEventListener('scroll', reposition)
    owner.addEventListener('pointerdown', outside, true)
    owner.addEventListener('focusin', outside, true)
    return () => {
      ready.disconnect()
      observer.disconnect()
      view.removeEventListener('resize', reposition)
      view.removeEventListener('scroll', reposition, true)
      viewport?.removeEventListener('resize', keyboardResize)
      viewport?.removeEventListener('scroll', reposition)
      owner.removeEventListener('pointerdown', outside, true)
      owner.removeEventListener('focusin', outside, true)
    }
  }, [open])

  return (
    <>
      <button
        ref={trigger}
        className={className}
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        onClick={(e) => {
          setHit(undefined)
          setTarget(open ? null : e.currentTarget.ownerDocument)
        }}
      >
        {button}
      </button>
      {open &&
        createPortal(
          <div
            className="ct-chart-pop"
            tabIndex={-1}
            data-classic={classic || undefined}
            role="dialog"
            aria-label={label}
            ref={pop}
            id={id}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                close()
              }
            }}
          >
            <Panel name={label}>{children(close, hit)}</Panel>
          </div>,
          target!.body,
        )}
    </>
  )
}

const styles = {
  candles: { Icon: ChartCandlestick, name: 'Candlesticks' },
  candleTrend: { Icon: ChartCandlestick, name: 'Candle Trend' },
  heikin: { Icon: ChartCandlestick, name: 'Heikin Ashi' },
  bars: { Icon: ChartNoAxesColumn, name: 'OHLC bars' },
  line: { Icon: ChartLine, name: 'Line' },
  area: { Icon: ChartArea, name: 'Area' },
}
const studies = {
  volume: 'Volume',
  profile: 'Visible volume profile',
  ema: 'Exponential MA',
  sma: 'Simple MA',
  vwap: 'Session VWAP',
  previousClose: 'Previous close',
  macd: 'MACD',
}
const intervalLabels = {
  '1m': '1 minute',
  '5m': '5 minutes',
  '15m': '15 minutes',
  '1h': '1 hour',
  '1d': 'Daily',
  '1w': 'Weekly',
}

export interface Controls extends ChartPaneProps {
  formulaControl?: ReactNode
  orderControl?: ReactNode
  onEquivolume: (owner: Document) => void
  onAnalysis: (owner: Document, mode: AnalysisMode) => void
  onDescribe: (owner: Document) => void
  onEvents: (owner: Document) => void
  dataBox: DataBoxMode
  onBox: (mode: DataBoxMode) => void
  onPicture: (owner: Document) => void
  sync: ChartSync
  full: boolean
  onFull: () => void
  comparison: string
  onCompare: (s: string) => void
  prefs: Settings
  change: (patch: Partial<Settings>) => void
  drawings: Drawing[]
  visible: Drawing[]
  onDraw: (type: Drawing['type'], options?: Omit<DrawingStart, 'type'>) => void
  book: DrawingBook
  drawingAlerts: DrawingAlerts
  openDrawing: RefObject<OpenDrawing | null>
  onFit: () => void
  onZoom: (factor: number) => void
  bounds: PriceBounds | null
  onBounds: (bounds: PriceBounds | null) => void
  customZero: boolean
  onZero: (pick: boolean) => void
  onReset: () => void
  drawing: boolean
  replaying: boolean
  onReplay?: () => void
}

export function ChartControls(props: Controls) {
  const [composite, showComposite] = useState<Document | null>(null)
  const colors = chartColors(props.classic)
  const {
    symbol,
    interval,
    onIntervalChange,
    session,
    onSessionChange,
    pinned,
    onTogglePin,
    expanded,
    onToggleExpand,
    prefs,
    change,
    onFit,
    drawing,
    replaying,
    onReplay,
    quote,
    bars,
  } = props
  const compareEditor = (close: () => void) => (
    <ComparisonEditor
      symbol={symbol}
      selection={props.comparison}
      interval={interval}
      session={session}
      replaying={replaying}
      onSelect={(s) => {
        props.onCompare(s)
        close()
      }}
    />
  )
  const StyleIcon = styles[prefs.style].Icon
  const describe = (close: () => void) => (
    <button
      type="button"
      disabled={!bars.length}
      onClick={(e) => {
        const owner = e.currentTarget.ownerDocument
        close()
        props.onDescribe(owner)
      }}
    >
      <ChartLine size={15} /> Chart Describer
    </button>
  )
  const canExtend = supportsExtended(symbol, interval)
  const extended = canExtend && session === 'extended'
  const sessionTitle = !canExtend
    ? 'Regular hours only for this chart'
    : extended
      ? 'Extended hours on · Show regular hours only'
      : 'Regular hours · Include extended hours'
  const sessionLabel = extended ? 'EXT' : 'RTH'
  const toggleSession = () => onSessionChange(extended ? 'regular' : 'extended')
  const pinLabel = pinned ? 'Unpin ' + symbol : 'Pin ' + symbol
  const screenLabel = props.full ? 'Exit full screen' : 'Full screen'
  const ScreenIcon = props.full ? Shrink : Fullscreen
  const expandLabel = expanded ? 'Restore chart' : 'Expand chart'
  const hasVolume = bars.some((b) => b.volume !== null && b.volume > 0)
  const custom = prefs.bucket?.base === interval ? prefs.bucket : undefined
  const intervalButtons = (close?: () => void) =>
    intervals.map((item) => (
      <button
        type="button"
        key={item}
        aria-pressed={item === interval && !custom}
        title={intervalLabels[item]}
        onClick={() => {
          if (prefs.bucket) change({ bucket: undefined })
          onIntervalChange(item)
          close?.()
        }}
      >
        {close ? intervalLabels[item] : item}
        {close && item === interval && !custom && <Check size={14} />}
      </button>
    ))
  return (
    <>
      {composite && props.source && !props.snapshot && !replaying && (
        <Suspense fallback={<div role="status">Opening composite chart…</div>}>
          <CompositeChart
            owner={composite}
            source={props.source}
            symbol={symbol}
            interval={interval}
            session={session}
            classic={props.classic}
            close={() => showComposite(null)}
          />
        </Suspense>
      )}
      <div className="ct-chart-tools">
        <strong title={symbol}>{symbol}</strong>
        {props.linkControl && <span className="ct-chart-link">{props.linkControl}</span>}
        {onTogglePin && (
          <button
            type="button"
            title={pinLabel}
            aria-label={pinLabel}
            aria-pressed={!!pinned}
            onClick={onTogglePin}
          >
            <Pin size={13} fill={pinned ? 'currentColor' : 'none'} />
          </button>
        )}
        <span className="ct-chart-divider" />
        <div className="ct-chart-intervals" role="group" aria-label="Chart interval">
          {intervalButtons()}
        </div>
        <Menu
          classic={props.classic}
          label={'Chart interval · ' + (custom ? custom.minutes + ' minutes' : intervalLabels[interval])}
          className="ct-chart-interval"
          button={
            <>
              <span>
                {custom ? custom.minutes + 'm' : interval}
                <small className="ct-chart-hours">{sessionLabel}</small>
              </span>
              <ChevronDown size={11} />
            </>
          }
        >
          {(close) => (
            <>
              {intervalButtons(close)}
              <button
                className="ct-chart-touch"
                type="button"
                aria-pressed={extended}
                disabled={!canExtend}
                onClick={() => {
                  toggleSession()
                  close()
                }}
              >
                {canExtend ? 'Extended hours' : 'Regular hours only'}
                {extended && <Check size={14} />}
              </button>
            </>
          )}
        </Menu>
        <button
          type="button"
          className="ct-chart-session"
          title={sessionTitle}
          aria-label={sessionTitle}
          disabled={!canExtend}
          aria-pressed={extended}
          onClick={toggleSession}
        >
          {sessionLabel}
        </button>
        <Menu
          classic={props.classic}
          label="Choose time frame"
          className="ct-frame-trigger"
          button={<Clock3 size={14} />}
        >
          {(close) => <Personalize controls={props} kind="time" close={close} />}
        </Menu>
        <span className="ct-chart-spacer" />
        {props.source && !props.snapshot && (
          <Menu
            label="Compare symbol"
            classic={props.classic}
            className={'ct-compare-trigger' + (props.comparison ? ' ct-chart-drawing' : '')}
            button={
              <>
                <ChartSpline size={15} />
                Compare
              </>
            }
          >
            {compareEditor}
          </Menu>
        )}
        <Menu
          classic={props.classic}
          label="Chart style"
          button={
            <>
              <StyleIcon size={16} />
              <ChevronDown className="ct-chart-wide" size={11} />
            </>
          }
        >
          {(close) => (
            <>
              <StyleOptions
                value={prefs.appearance}
                settings={prefs}
                classic={props.classic}
                bounds={props.bounds}
                apply={(appearance, bounds, leftStudy) => {
                  change({ appearance, leftStudy })
                  props.onBounds(bounds)
                }}
                close={close}
              >
                <Personalize controls={props} kind="style" close={close}>
                  {describe(close)}
                  <div className="ct-chart-title">Data Box · B</div>
                  <div className="ct-box-switch" role="group" aria-label="Data Box mode">
                    {(['Off', 'Fixed', 'Floating'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        aria-label={mode + ' Data Box'}
                        aria-pressed={props.dataBox === mode}
                        onClick={() => {
                          props.onBox(mode)
                          close()
                        }}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="ct-screen-menu"
                    onClick={() => {
                      close()
                      props.onFull()
                    }}
                  >
                    <ScreenIcon size={15} />
                    {screenLabel}
                  </button>
                  {prefs.appearance.scale === 'percent' && (
                    <>
                      <button
                        type="button"
                        disabled={!bars.length}
                        onClick={() => {
                          props.onZero(true)
                          close()
                        }}
                      >
                        Set bar as 0%
                      </button>
                      {props.customZero && (
                        <button
                          type="button"
                          onClick={() => {
                            props.onZero(false)
                            close()
                          }}
                        >
                          Reset 0% to first bar
                        </button>
                      )}
                    </>
                  )}
                  <div className="ct-chart-title">Chart style</div>
                  {(Object.keys(styles) as Style[]).map((id) => {
                    const { Icon, name } = styles[id]
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={id === prefs.style}
                        onClick={() => {
                          change({ style: id })
                          close()
                        }}
                      >
                        <Icon size={16} />
                        {name}
                        {id === prefs.style && <Check size={14} />}
                      </button>
                    )
                  })}
                  <button
                    type="button"
                    aria-label="Equivolume"
                    disabled={!bars.length}
                    onClick={(e) => {
                      const owner = e.currentTarget.ownerDocument
                      close()
                      props.onEquivolume(owner)
                    }}
                  >
                    <ChartNoAxesColumn size={16} /> Equivolume <span>Open view</span>
                  </button>
                  {props.source && !props.snapshot && (
                    <button
                      type="button"
                      aria-label="Composite Symbols"
                      disabled={replaying}
                      title={
                        replaying ? 'Exit replay to open a composite chart' : 'Chart a spread or basket'
                      }
                      onClick={(e) => {
                        const owner = e.currentTarget.ownerDocument
                        close()
                        showComposite(owner)
                      }}
                    >
                      <ChartSpline size={16} />
                      Composite Symbols
                    </button>
                  )}
                  {props.source && props.source !== 'public' && !props.snapshot && (
                    <button
                      type="button"
                      disabled={replaying || !bars.length}
                      aria-haspopup="dialog"
                      title={
                        replaying
                          ? 'Exit replay to inspect the calendar'
                          : 'Mark earnings, dividends, splits and calls'
                      }
                      onClick={(e) => {
                        const owner = e.currentTarget.ownerDocument
                        close()
                        props.onEvents(owner)
                      }}
                    >
                      <CalendarDays size={16} /> Chart events
                    </button>
                  )}
                  {(['Monkey Bars', 'Monkey Bars Expanded', 'Seasonality'] as const).map((mode) => (
                    <button
                      type="button"
                      key={mode}
                      aria-label={mode}
                      disabled={!bars.length}
                      onClick={(e) => {
                        const owner = e.currentTarget.ownerDocument
                        close()
                        props.onAnalysis(owner, mode)
                      }}
                    >
                      {mode === 'Seasonality' ? <CalendarDays size={16} /> : <Rows3 size={16} />}
                      {mode}
                    </button>
                  ))}
                  <button
                    className="ct-chart-touch"
                    type="button"
                    disabled={!bars.length}
                    onClick={() => {
                      props.onReset()
                      close()
                    }}
                  >
                    <LocateFixed size={15} />
                    Show recent bars
                  </button>
                  <button
                    type="button"
                    disabled={!bars.length}
                    onClick={() => {
                      onFit()
                      close()
                    }}
                  >
                    <Scan size={15} />
                    Fit all bars
                  </button>
                  {prefs.style === 'heikin' && (
                    <p className="ct-chart-fineprint">
                      Heikin Ashi candles and the price guide show calculated prices. The OHLC strip uses
                      original bars.
                    </p>
                  )}
                  {prefs.style === 'candleTrend' && (
                    <p className="ct-chart-fineprint">
                      Borders compare the last two closes. Filled bodies closed below their open.
                    </p>
                  )}
                  {props.source && !props.snapshot && compareEditor(close)}
                  <button
                    type="button"
                    aria-label="Export chart image"
                    disabled={!bars.length || !!props.error}
                    onClick={(e) => {
                      const owner = e.currentTarget.ownerDocument
                      close()
                      props.onPicture(owner)
                    }}
                  >
                    <Download size={15} />
                    Export chart image <span>PNG</span>
                  </button>
                  <div className="ct-chart-fineprint">
                    <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">
                      TradingView Lightweight Charts™
                    </a>
                    <br />
                    Copyright (с) 2025 TradingView, Inc.
                  </div>
                </Personalize>
              </StyleOptions>
            </>
          )}
        </Menu>
        <Menu
          classic={props.classic}
          label="Studies"
          button={
            <>
              <SlidersHorizontal size={15} />
              <span className="ct-chart-wide">Studies</span>
            </>
          }
        >
          {(close) => (
            <>
              <div className="ct-chart-title ct-studies-title">
                Studies
                <button type="button" className="ct-chart-touch" onClick={close}>
                  Done
                </button>
              </div>
              <Personalize controls={props} kind="studies" close={close}>
                {describe(close)}
                {(Object.keys(studies) as Array<keyof typeof studies>).map((id) => {
                  const periodKey =
                    id === 'sma'
                      ? 'smaPeriod'
                      : id === 'ema'
                        ? 'emaPeriod'
                        : id === 'profile'
                          ? 'profileRows'
                          : null
                  const disabled =
                    id === 'vwap'
                      ? !isIntraday(interval) || !hasVolume
                      : id === 'volume' || id === 'profile'
                        ? !hasVolume
                        : id === 'previousClose'
                          ? quote?.previousClose == null
                          : false
                  return (
                    <div className="ct-chart-study" key={id}>
                      <label>
                        <input
                          type="checkbox"
                          checked={!disabled && prefs[id]}
                          disabled={disabled}
                          onChange={(e) => change({ [id]: e.target.checked })}
                        />
                        <i
                          style={{
                            background:
                              id === 'previousClose'
                                ? colors.previousClose
                                : id === 'profile'
                                  ? colors.blue
                                  : id === 'macd'
                                    ? (prefs.strokes?.macd?.color ?? colors.macd.value)
                                    : id === 'volume'
                                      ? colors.volume
                                      : (prefs.strokes?.[id]?.color ?? colors[id]),
                          }}
                        />
                        {studies[id]}
                      </label>
                      {periodKey && (
                        <input
                          type="number"
                          inputMode="numeric"
                          min={id === 'profile' ? 8 : 1}
                          max={id === 'profile' ? 100 : 500}
                          step="1"
                          key={prefs[periodKey]}
                          defaultValue={prefs[periodKey]}
                          aria-label={
                            id === 'profile' ? 'Volume profile rows' : id.toUpperCase() + ' period'
                          }
                          onBlur={(e) => {
                            const n = e.currentTarget.valueAsNumber
                            if (validPeriod(n) && e.currentTarget.validity.valid)
                              change({ [periodKey]: n })
                            else e.currentTarget.value = String(prefs[periodKey])
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') e.currentTarget.blur()
                          }}
                        />
                      )}
                    </div>
                  )
                })}
                {prefs.profile && (
                  <p className="ct-chart-fineprint">
                    Profile estimates visible volume across 8–100 price rows. Gold marks the busiest row
                    (POC). Blue shows the 70% value area.
                  </p>
                )}
                {prefs.macd && <MacdFields prefs={prefs} change={change} />}
                <StudyAxisPicker
                  settings={prefs}
                  value={prefs.appearance.leftAxis ? prefs.leftStudy : undefined}
                  priced={prefs.appearance.priceAxis}
                  select={(leftStudy) =>
                    change({
                      leftStudy,
                      appearance: { ...prefs.appearance, leftAxis: leftStudy ? true : undefined },
                    })
                  }
                />
                {props.formulaControl}
                <StudyLibrary
                  intraday={isIntraday(interval)}
                  selected={prefs.indicators}
                  hasVolume={hasVolume}
                  update={(indicators) => change({ indicators })}
                />
                <p className="ct-chart-fineprint">
                  {prefs.macd &&
                    'MACD uses exponential averages. The signal and histogram need ' +
                      (prefs.macdSlow + prefs.macdSignal - 1) +
                      ' bars. '}
                  Moving averages use 1–500 closing prices. VWAP uses the loaded intraday bars and resets
                  each trading date in New York. A partial day starts at the first loaded bar.
                </p>
                <button type="button" onClick={() => change(studyPatch(defaults))}>
                  Reset studies
                </button>
              </Personalize>
            </>
          )}
        </Menu>
        {!replaying && (
          <Menu
            classic={props.classic}
            label="Drawings"
            openDrawing={props.openDrawing}
            className={drawing ? 'ct-chart-drawing' : ''}
            button={
              <>
                <PencilRuler size={15} />
                <span className="ct-chart-wide">Draw</span>
              </>
            }
          >
            {(close, selection) => (
              <Suspense fallback={<div role="status">Loading drawings…</div>}>
                <DrawingMenu key={props.symbol} controls={props} close={close} selection={selection} />
              </Suspense>
            )}
          </Menu>
        )}
        {props.orderControl}
        {onReplay && (
          <button
            type="button"
            className="ct-chart-replay"
            aria-label="Bar replay"
            aria-pressed={replaying}
            disabled={!replaying && (bars.length < 2 || !!props.error)}
            title={
              replaying
                ? 'Exit chart replay'
                : bars.length < 2
                  ? 'At least two historical bars are required'
                  : 'Replay historical bars in this chart only'
            }
            onClick={onReplay}
          >
            <Rewind size={15} />
            <span className="ct-chart-wide">Replay</span>
          </button>
        )}
        <button
          type="button"
          className="ct-chart-fit"
          title="Fit all bars"
          aria-label="Fit all bars"
          onClick={onFit}
          disabled={!bars.length}
        >
          <Scan size={15} />
        </button>
        <button
          type="button"
          aria-label={screenLabel}
          title={screenLabel}
          className="ct-screen-trigger"
          onClick={props.onFull}
        >
          <ScreenIcon size={15} />
        </button>
        {!props.full && onToggleExpand && (
          <button type="button" onClick={onToggleExpand} aria-label={expandLabel} title={expandLabel}>
            {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        )}
      </div>
      {!!prefs.tools?.length && (
        <QuickStrip
          controls={props}
          edit={
            <Menu classic={props.classic} label="Edit My Tools" button={<Settings2 size={14} />}>
              {(close) => <Personalize controls={props} kind="tools" close={close} />}
            </Menu>
          }
        />
      )}
    </>
  )
}
