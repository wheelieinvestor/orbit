import { useChartTrading } from '../broker/ChartTrading.tsx'
import { Panel } from '../components/Panel.tsx'
import type { UTCTimestamp } from 'lightweight-charts'
import { readDataBox, type DataBoxConfig } from './dataBox.ts'
import './equivolume.css'
import './picture.css'
import type { AnalysisMode } from './AdvancedChart.tsx'
import './analysis.css'
import type { Picture } from './picture.ts'
import { FormulaValues, useChartFormula } from '../strategy/ChartFormula.tsx'
import { barClock } from './chartSync.ts'
import { useChartSync } from './useChartSync.ts'
import { aggregateComplete } from './aggregation.ts'
import { useDrawings } from './useDrawings.ts'
import { useDrawingAlerts } from './useDrawingAlerts.ts'
import { closestDrawing, type OpenDrawing } from './drawingAlerts.ts'
import { DrawingAlertStatus } from './DrawingAlertStatus.tsx'
import { placeDrawing, replaceHandle, placementHint, type Placement } from './drawingMath.ts'
import { useFullChart } from './useFullChart.ts'
import { useBars } from '../lib/data.ts'
import { ComparisonReadout } from './Comparison.tsx'
import { compareCloses, compareSymbol } from './comparison.ts'
import { deviceStorage } from '../lib/deviceStorage.ts'
import {
  lazy,
  Suspense,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AlertCircle, LocateFixed, Minus, Plus, X } from 'lucide-react'
import type { Bar, Interval, Quote, Session, Source } from '../../shared/model.ts'
import { supportsExtended } from '../../shared/symbols.ts'
import { ChartControls } from './ChartControls.tsx'
import { StudyValues } from './StudyValues.tsx'
import { calculate, lower, studies } from './indicators.ts'
import { MacdLegend } from './MacdStudy.tsx'
import { axisState, axisTarget } from './studyAxis.ts'
import { createPlot } from './plot.ts'
import { type PriceBounds, relativeLabel, spanLabel, spanBars } from './chartModes.ts'
import { averageTrack, trackLabel } from './studyLines.ts'
import { displayColors } from './appearance.ts'
import { MAX_DRAWINGS, readSettings, visibleDrawings, type Anchor, type Settings } from './settings.ts'
import {
  formatTime,
  isIntraday,
  macd,
  movingAverage,
  prepareBars,
  priceDigits,
  sessionStarts,
  sessionVWAP,
} from './studies.ts'
import { replayBars, replayReducer } from './replay.ts'
import './chart.css'
const AdvancedChart = lazy(() => import('./AdvancedChart.tsx'))
const ReplayBar = lazy(() => import('./ReplayBar.tsx').then((m) => ({ default: m.ReplayBar })))
const Equivolume = lazy(() => import('./Equivolume.tsx').then((m) => ({ default: m.Equivolume })))
const ChartPicture = lazy(() => import('./ChartPicture.tsx').then((m) => ({ default: m.ChartPicture })))
const DataBox = lazy(() => import('./DataBox.tsx'))
const ChartDescriber = lazy(() => import('./ChartDescriber.tsx'))
const ChartNavigator = lazy(() => import('./ChartNavigator.tsx'))
const ChartEvents = lazy(() => import('./ChartEvents.tsx'))

export interface ChartPaneProps {
  owner?: Document
  source?: Source
  paneId: string
  symbol: string
  bars: Bar[]
  barsAsOf?: number
  snapshot?: boolean
  interval: Interval
  onIntervalChange: (interval: Interval) => void
  session: Session
  onSessionChange: (session: Session) => void
  quote: Quote | null
  loading?: boolean
  onRetry?: () => void
  retrying?: boolean
  error?: string | null
  compact?: boolean
  classic?: boolean
  linkControl?: ReactNode
  syncGroup?: string | number
  pinned?: boolean
  onTogglePin?: () => void
  expanded?: boolean
  onToggleExpand?: () => void
  onDrawingAlert?: (input: { symbol: string; price: number; direction: 'above' | 'below' }) => void
}

const volumeFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
const readLocal = (key: string): unknown => {
  try {
    return JSON.parse(deviceStorage().getItem(key) || 'null')
  } catch {
    return null
  }
}
type Tool = Placement & { scope: string; revision: string }

export function ChartPane(props: ChartPaneProps) {
  return <Chart key={props.source + '|' + props.paneId} {...props} />
}

function Chart(props: ChartPaneProps) {
  const { symbol, interval, paneId, loading, error, compact = false } = props
  const intraday = isIntraday(interval)
  const session = supportsExtended(symbol, interval) ? props.session : 'regular'
  const prefsKey = 'current:charts:v1:' + paneId
  const drawingKey = prefsKey + ':marks:' + symbol
  const boxKey = prefsKey + ':box'
  const [box, setBox] = useState(() => readDataBox(readLocal(boxKey)))
  const [prefs, setPrefs] = useState(() => readSettings(readLocal(prefsKey)))
  const bucket = prefs.bucket?.base === interval ? prefs.bucket : undefined
  const scope = [symbol, interval, session, bucket?.minutes ?? 0].join('|')
  const [state, send] = useReducer(replayReducer, null)
  const { root, full, show } = useFullChart()
  const [volumeWindow, setVolumeWindow] = useState<Document | null>(null)
  const [describer, describe] = useState<Document | null>(null)
  const [events, calendar] = useState<{ symbol: string; owner: Document; open: boolean } | null>(null)
  const [analysis, setAnalysis] = useState<{ mode: AnalysisMode; owner: Document } | null>(null)
  const [picture, preview] = useState<Picture | null>(null)
  const canReplay =
    !!volumeWindow || !!analysis || full || !!state || !props.onToggleExpand || !!props.expanded
  const replay = canReplay && state?.scope === scope ? state : null
  const replaying = !!replay
  useLayoutEffect(() => {
    if (events && (replaying || events.symbol !== symbol || props.snapshot)) calendar(null)
  }, [events, symbol, replaying, props.snapshot])
  const trading = useChartTrading(symbol, props.quote, props.owner ?? document, replaying, () => {
    if (full) show(false)
  })
  const sourceKey = replay ? scope + '|replay' : scope
  useLayoutEffect(() => {
    if (state && !replay) send({ type: 'close' })
  }, [state, replay])
  const appearance = prefs.appearance
  const [manual, setManual] = useState<{ key: string; bounds: PriceBounds } | null>(null)
  const [zeroBar, setZeroBar] = useState<{ key: string; time: number } | null>(null)
  const [picking, setPicking] = useState(false)
  const bounds = manual?.key === sourceKey && appearance.scale === 'linear' ? manual.bounds : null
  const fitLevels = appearance.fitLevels && !bounds ? trading.lines : undefined
  const colors = useMemo(() => displayColors(props.classic, appearance), [props.classic, appearance])
  const book = useDrawings(props.source ?? 'demo', drawingKey, symbol, replaying)
  const drawings = book.marks
  const [savingFailed, setSavingFailed] = useState(false)
  const [pending, setPending] = useState<Tool | null>(null)
  const tool = pending?.scope === sourceKey && pending.revision === book.revision ? pending : null
  const [hover, setHover] = useState<number | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const plot = useRef<ReturnType<typeof createPlot> | null>(null)
  const openDrawing = useRef<OpenDrawing | null>(null)
  const onPoint = useRef<(point: Anchor) => void>(() => {})

  const feed = replay ? null : props.bars
  const bars = useMemo(() => {
    if (replay) return replayBars(replay)
    const prepared = prepareBars(feed ?? [])
    return bucket ? aggregateComplete(prepared, bucket, session, props.barsAsOf) : prepared
  }, [replay, feed, bucket, session, props.barsAsOf])
  const [comparison, setComparison] = useState('')
  const [frozen, setFrozen] = useState<Bar[]>([])
  const issue = comparison ? compareSymbol(comparison, symbol, interval, session).error : undefined
  const benchmark = useBars(
    props.source ?? 'demo',
    comparison || symbol,
    interval,
    session,
    !!props.source && !props.snapshot && !!comparison && !issue && !replaying && !!bars.length && !error,
  )
  const series = useMemo(() => {
    if (replaying) return frozen
    if (benchmark.error || !benchmark.data) return
    return bucket
      ? aggregateComplete(prepareBars(benchmark.data.data), bucket, session, benchmark.data.at)
      : benchmark.data.data
  }, [replaying, frozen, benchmark.error, benchmark.data, bucket, session])
  const byTime = useMemo(() => new Map(bars.map((bar) => [bar.time, bar])), [bars])
  const baseline = zeroBar?.key === sourceKey ? byTime.get(zeroBar.time) : undefined
  const refClose = (baseline ?? bars[0])?.close
  const zero = appearance.scale === 'percent' && refClose > 0 ? refClose : null
  const anchorTime = zero !== null ? (baseline ?? bars[0])?.time : undefined
  const matched = useMemo(
    () => compareCloses(bars, !issue && comparison && series ? series : [], anchorTime),
    [bars, issue, comparison, series, anchorTime],
  )
  const span = prefs.span ? spanBars(bars, prefs.span, intraday) : null
  const visible = useMemo(() => visibleDrawings(drawings, new Set(byTime.keys())), [drawings, byTime])
  const drawingAlerts = useDrawingAlerts({
    host,
    owner: props.owner ?? document,
    source: props.source,
    scope: sourceKey + '|' + (book.current?.id ?? ''),
    blocked: props.snapshot
      ? 'Open a standard chart to use drawing alerts.'
      : replaying || analysis || volumeWindow
        ? 'Return to a standard chart outside replay.'
        : prefs.style === 'heikin' || appearance.scale !== 'linear'
          ? 'Use a linear chart with unmodified prices.'
          : bucket
            ? 'Use a standard interval for fresh intrabar trades.'
            : '',
    failed: !!error || !!loading,
    book,
    symbol,
    bars,
    barsAsOf: props.barsAsOf,
    quote: props.quote,
    session,
    clock: barClock(interval, bucket),
  })
  const { formula, control: formulaControl } = useChartFormula(
    props.source ?? 'demo',
    paneId,
    bars,
    bucket?.minutes ?? interval,
  )
  const averages = useMemo(() => {
    const breakAfter = new Set<number>()
    const starts =
      intraday && prefs.indicators.some((item) => !item.hidden && studies[item.id].session)
        ? sessionStarts(bars)
        : undefined
    return {
      breakAfter,
      formula,
      indicators: prefs.indicators
        .filter((item) => !item.hidden)
        .map((item) => calculate(bars, item, starts)),
      tracks: (prefs.tracks ?? [])
        .filter((track) => !track.hidden)
        .map((track) => averageTrack(bars, track)),
      macd: prefs.macd ? macd(bars, prefs.macdFast, prefs.macdSlow, prefs.macdSignal) : null,
      ema: prefs.ema ? movingAverage(bars, prefs.emaPeriod, 'ema') : new Map<number, number>(),
      sma: prefs.sma ? movingAverage(bars, prefs.smaPeriod, 'sma') : new Map<number, number>(),
      vwap: prefs.vwap && intraday ? sessionVWAP(bars, breakAfter) : new Map<number, number>(),
    }
  }, [bars, prefs, intraday, formula])
  const studyAxis = useMemo(() => axisState(prefs, averages), [prefs, averages])
  const leftStudy = studyAxis && !studyAxis.paused ? studyAxis.id : undefined
  const previousClose =
    !replay && prefs.previousClose && props.quote?.symbol === symbol
      ? (props.quote.previousClose ?? undefined)
      : undefined
  const current = (hover !== null ? byTime.get(hover) : undefined) ?? bars.at(-1)
  const precision = priceDigits(current?.close ?? 100)
  const activeColor = current && current.close >= current.open ? colors.up : colors.down

  function save(key: string, value: unknown) {
    try {
      deviceStorage().setItem(key, JSON.stringify(value))
    } catch {
      setSavingFailed(true)
    }
  }
  function updateBox(next: DataBoxConfig) {
    setBox(next)
    save(boxKey, next)
  }

  function change(patch: Partial<Settings>) {
    const updated = { ...prefs, ...patch }
    if (updated.leftStudy && !axisTarget(updated)) delete updated.leftStudy
    if (patch.appearance && patch.appearance.scale !== appearance.scale) {
      setManual(null)
      setZeroBar(null)
      setPicking(false)
    }
    setPrefs(updated)
    save(prefsKey, updated)
  }

  useLayoutEffect(() => {
    onPoint.current = (point) => {
      if (picking) {
        if ((byTime.get(point.time)?.close ?? 0) > 0) {
          setZeroBar({ key: sourceKey, time: point.time })
          setPicking(false)
        }
        return
      }
      if (!tool || !byTime.has(point.time)) return
      if (tool.edit) {
        const { index, handle } = tool.edit
        const item = drawings[index]
        if (!item || item.type !== tool.type) return
        const next = replaceHandle(item, handle, point)
        if (next) {
          book.update(drawings.map((m, i) => (i === index ? next : m)))
          setPending(null)
        }
        return
      }
      if (drawings.length >= MAX_DRAWINGS) return
      const result = placeDrawing(tool, point, byTime)
      if ('mark' in result) {
        book.update([...drawings, result.mark])
        setPending(null)
      } else setPending({ ...result.next, scope: sourceKey, revision: book.revision })
    }
  })

  useLayoutEffect(() => {
    const instance = createPlot(host.current!, setHover, (point) => onPoint.current(point))
    plot.current = instance
    return () => {
      plot.current = null
      instance.dispose()
    }
  }, [])

  const sync = useChartSync({
    plot,
    host,
    source: props.source ?? 'demo',
    group: props.syncGroup,
    pinned: props.pinned,
    symbol,
    bars,
    clock: barClock(interval, bucket),
    replaying,
  })
  function zoom(factor: number) {
    plot.current?.zoom(factor)
    sync.publish()
  }
  function fit() {
    plot.current?.fit()
    sync.publish()
  }
  function reset() {
    plot.current?.reset()
    sync.publishCursor(null)
    sync.publish()
  }
  function moveCursor(by: number) {
    const view = plot.current
    if (!view || !current) return
    const target = Math.min(bars.length - 1, Math.max(0, bars.indexOf(current) + by))
    const bar = bars[target]
    if (view.inspectBar(bar, target)) sync.publish()
    sync.publishCursor(bar.time)
  }

  useLayoutEffect(() => {
    setPending(null)
    setHover(null)
    setPicking(false)
    setManual(null)
    setZeroBar(null)
  }, [sourceKey])
  useLayoutEffect(() => {
    plot.current?.update(
      {
        bars,
        bounds,
        zero,
        averages,
        prefs,
        sourceKey,
        intraday,
        weekly: interval === '1w',
        compact,
        replaying,
        colors,
        matched,
      },
      fitLevels,
    )
  }, [
    bars,
    bounds,
    zero,
    averages,
    prefs,
    sourceKey,
    intraday,
    interval,
    compact,
    replaying,
    colors,
    matched,
    fitLevels,
  ])
  useLayoutEffect(() => {
    plot.current?.draw(
      visible,
      tool?.start ?? null,
      previousClose,
      bars,
      tool?.second,
      trading.lines,
      zero,
    )
  }, [visible, tool, previousClose, sourceKey, prefs.style, colors, bars, trading.lines, zero])

  useLayoutEffect(() => {
    if (!tool && !picking) return
    const cancel = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPending(null)
        setPicking(false)
      }
    }
    const view = host.current?.ownerDocument.defaultView
    view?.addEventListener('keydown', cancel)
    return () => view?.removeEventListener('keydown', cancel)
  }, [tool, picking])

  function toggleReplay() {
    if (replay) send({ type: 'close' })
    else if (bars.length >= 2 && !error) {
      setFrozen(comparison && series && !issue ? series.map((bar) => ({ ...bar })) : [])
      send({ type: 'start', scope, bars })
    }
  }
  const playback = replay ? (
    <Suspense fallback={<div role="status">Loading replay…</div>}>
      <ReplayBar replay={replay} intraday={intraday} send={send} />
    </Suspense>
  ) : null

  return (
    <section
      ref={root}
      data-screen={full || undefined}
      role={full ? 'dialog' : undefined}
      aria-modal={full || undefined}
      className={'ct-chart' + (compact ? ' ct-chart-compact' : '')}
      data-classic={props.classic || undefined}
      aria-label={symbol + ' ' + (bucket ? bucket.minutes + 'm' : interval) + ' chart'}
      onKeyDown={(e) => {
        if (volumeWindow || picture || analysis || describer) return
        if (
          full &&
          e.key === 'Escape' &&
          !e.defaultPrevented &&
          !e.currentTarget.ownerDocument.querySelector('.flyout,.ct-chart-pop,dialog[open]')
        ) {
          e.preventDefault()
          e.stopPropagation()
          if (picking || tool) {
            setPending(null)
            setPicking(false)
          } else show(false)
          return
        }
        if (replay && e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          send({ type: 'close' })
        }
      }}
    >
      {picture && (
        <Suspense fallback={null}>
          <ChartPicture picture={picture} close={() => preview(null)} />
        </Suspense>
      )}
      <ChartControls
        onDescribe={describe}
        onEvents={(owner) => calendar({ owner, symbol, open: true })}
        dataBox={box.mode}
        onBox={(mode) => updateBox({ ...box, mode })}
        onPicture={(owner) => {
          const range = plot.current?.chart.timeScale().getVisibleLogicalRange()
          preview({
            owner,
            symbol,
            comparison: matched.size ? comparison : '',
            interval: bucket ? bucket.minutes + 'm' : interval,
            session,
            source: props.source ?? 'demo',
            range: range ? { from: Number(range.from), to: Number(range.to) } : null,
            drawings: visible,
            previousClose,
            snapshot: {
              bars,
              bounds,
              zero,
              averages,
              prefs,
              sourceKey,
              intraday,
              weekly: interval === '1w',
              compact: false,
              replaying,
              colors,
              matched,
            },
          })
        }}
        orderControl={trading.enabled ? trading.settingsControl : null}
        formulaControl={formulaControl}
        onAnalysis={(owner, mode) => {
          setPending(null)
          setPicking(false)
          setAnalysis({ owner, mode })
        }}
        onEquivolume={(owner) => {
          setPending(null)
          setPicking(false)
          setVolumeWindow(owner)
        }}
        {...props}
        full={full}
        onFull={() => show(!full)}
        bars={bars}
        quote={replay ? null : props.quote}
        replaying={replaying}
        comparison={comparison}
        onCompare={setComparison}
        onReplay={canReplay ? toggleReplay : undefined}
        session={session}
        prefs={prefs}
        change={change}
        sync={sync}
        onZoom={zoom}
        bounds={bounds}
        onBounds={(next) => setManual(next ? { key: sourceKey, bounds: next } : null)}
        customZero={!!baseline}
        onZero={(pick) => {
          setPending(null)
          if (!pick) setZeroBar(null)
          setPicking(pick)
        }}
        book={book}
        drawingAlerts={drawingAlerts}
        openDrawing={openDrawing}
        drawings={drawings}
        visible={visible}
        drawing={!!tool}
        onDraw={(type, options) => {
          setPicking(false)
          setPending({ type, scope: sourceKey, revision: book.revision, ...options })
        }}
        onFit={fit}
        onReset={reset}
      />
      <DrawingAlertStatus alerts={drawingAlerts} />
      {describer && (
        <Suspense fallback={null}>
          <ChartDescriber
            owner={describer}
            symbol={symbol}
            interval={bucket ? bucket.minutes + 'm' : interval}
            intraday={intraday}
            bars={bars}
            active={prefs.indicators}
            apply={(indicators) => change({ indicators })}
            close={() => describe(null)}
            replay={replaying}
            error={error}
            classic={props.classic}
          />
        </Suspense>
      )}
      {analysis ? (
        <Suspense fallback={<div role="status">Loading chart view…</div>}>
          <AdvancedChart
            {...analysis}
            close={() => setAnalysis(null)}
            bars={bars}
            symbol={symbol}
            interval={interval}
            clock={barClock(interval, bucket)}
            onInterval={(next) => {
              if (prefs.bucket) change({ bucket: undefined })
              props.onIntervalChange(next)
            }}
            session={session}
            replay={playback}
            startReplay={toggleReplay}
            classic={props.classic}
            loading={props.loading}
            error={error}
          />
        </Suspense>
      ) : volumeWindow ? (
        <Suspense fallback={<div role="status">Loading Equivolume…</div>}>
          <Equivolume
            owner={volumeWindow}
            close={() => setVolumeWindow(null)}
            bars={bars}
            symbol={symbol}
            interval={interval}
            custom={bucket?.minutes}
            onInterval={(next) => {
              if (prefs.bucket) change({ bucket: undefined })
              props.onIntervalChange(next)
            }}
            session={session}
            replay={playback}
            startReplay={toggleReplay}
            colors={colors}
            classic={props.classic}
            loading={loading}
            error={error}
          />
        </Suspense>
      ) : (
        playback
      )}
      {comparison && (
        <ComparisonReadout
          symbol={symbol}
          selection={comparison}
          points={matched}
          anchorTime={anchorTime}
          time={current?.time}
          intraday={intraday}
          error={
            issue ??
            (replaying
              ? !frozen.length
                ? 'Unavailable at replay start'
                : undefined
              : benchmark.error
                ? 'Comparison unavailable'
                : benchmark.isLoading
                  ? 'Loading comparison…'
                  : undefined)
          }
          clear={() => setComparison('')}
        />
      )}
      {(picking ||
        tool ||
        studyAxis ||
        appearance.ohlc ||
        savingFailed ||
        book.failed ||
        bucket ||
        prefs.style === 'heikin' ||
        appearance.inverted ||
        bounds ||
        appearance.scale === 'percent' ||
        prefs.span) && (
        <div className="ct-chart-stats" title={current ? formatTime(current.time, intraday) : undefined}>
          {(tool || picking) && (
            <button
              type="button"
              className="ct-chart-prompt"
              onClick={() => {
                setPending(null)
                setPicking(false)
              }}
              title="Cancel selection (Esc)"
            >
              {tool ? placementHint(tool) : 'Choose a bar for 0%'}
              <X size={14} />
            </button>
          )}
          {studyAxis && (
            <button
              type="button"
              className="ct-clear-axis"
              onClick={() => change({ appearance: { ...appearance, leftAxis: undefined } })}
              aria-label={'Disable left axis for ' + studyAxis.label}
              title={
                studyAxis.label +
                ' · ' +
                (studyAxis.paused || 'Independent linear scale') +
                ' · Disable left axis'
              }
            >
              Left · {studyAxis.short}
              {studyAxis.paused ? ' · ' + studyAxis.paused : ''} <X size={11} />
            </button>
          )}
          {appearance.inverted && (
            <button
              type="button"
              className="ct-clear-axis"
              onClick={() => change({ appearance: { ...appearance, inverted: false } })}
              aria-label="Restore upright price scale"
              title="Higher prices are below lower prices. Restore upright scale."
            >
              Inverted <X size={11} />
            </button>
          )}
          {bucket && (
            <span
              className="ct-mode-note"
              title={'Complete ' + bucket.minutes + ' minute bars from loaded ' + bucket.base + ' data'}
            >
              {bucket.minutes}m · {bars.length} complete
            </span>
          )}
          {prefs.style === 'heikin' && (
            <span
              className="ct-mode-note"
              title="Heikin Ashi is a calculated display. OHLC, volume and studies use actual bars."
            >
              HA · raw OHLC
            </span>
          )}
          {bounds && (
            <button
              type="button"
              className="ct-clear-axis"
              onClick={() => setManual(null)}
              aria-label="Reset manual price range"
              title={bounds.from + ' – ' + bounds.to + ' · Return to automatic scaling'}
            >
              Fixed <X size={11} />
            </button>
          )}
          {appearance.scale === 'percent' && (
            <span
              className="ct-mode-note"
              title={
                zero !== null
                  ? '0% at the ' + (baseline ? 'selected' : 'first loaded') + ' close of ' + zero
                  : 'No positive reference close'
              }
            >
              {zero !== null ? '0% = ' + zero.toFixed(priceDigits(zero)) : '% unavailable'}
            </span>
          )}
          {prefs.span && (
            <span title={'Home span · ' + spanLabel(prefs.span) + ' · ' + span?.count + ' loaded bars'}>
              {spanLabel(prefs.span)}
              {span?.partial ? ' · partial' : ''}
            </span>
          )}
          {current && appearance.ohlc && (
            <>
              <time dateTime={new Date(current.time * 1000).toISOString()}>
                {formatTime(current.time, intraday)}
              </time>
              {(['open', 'high', 'low', 'close'] as const).map((field) => (
                <span className="ct-chart-ohlc" key={field}>
                  {field[0].toUpperCase()}
                  <b style={{ color: activeColor }} title={current[field].toFixed(precision)}>
                    {zero !== null
                      ? relativeLabel(current[field], zero)
                      : current[field].toFixed(precision)}
                  </b>
                </span>
              ))}
              <span className="ct-chart-vol">
                Vol<b>{current.volume == null ? '—' : volumeFormat.format(current.volume)}</b>
              </span>
            </>
          )}
          {(savingFailed || book.failed) && (
            <span
              className="ct-chart-warning"
              role="status"
              title="Chart settings and drawings are only saved for this session"
            >
              <AlertCircle size={12} />
              Unsaved
            </span>
          )}
        </div>
      )}
      {appearance.legend && current && formula && (
        <FormulaValues group={formula} index={bars.indexOf(current)} />
      )}
      {appearance.legend && current && averages.indicators.length > 0 && (
        <StudyValues items={averages.indicators} index={bars.indexOf(current)} />
      )}
      {trading.menu}
      {trading.positions}
      <div
        className="ct-chart-stage"
        data-left-study={leftStudy}
        data-placing={!!tool || picking || undefined}
      >
        <div
          ref={host}
          className="ct-chart-plot"
          onContextMenuCapture={(e) => {
            if (tool || picking || error || !bars.length || volumeWindow || analysis || replay) return
            const view = plot.current
            const { clientX, clientY, currentTarget } = e
            const value = view?.priceAt(clientX, clientY)
            if (!view) return
            const paper =
              trading.enabled && value
                ? () => trading.open(value, clientX, clientY, currentTarget.ownerDocument)
                : undefined
            if (!e.shiftKey && visible.length && openDrawing.current) {
              const rect = currentTarget.getBoundingClientRect()
              const x = clientX - rect.left - view.leftWidth()
              if (x < 0 || x >= view.chart.paneSize().width) return
              const scale = view.chart.timeScale()
              const origin = scale.timeToCoordinate(bars[0].time as UTCTimestamp)
              const spacing = scale.options().barSpacing
              if (origin !== null) {
                const size = view.chart.paneSize()
                const hit = closestDrawing(
                  drawings,
                  bars,
                  (x - origin) / spacing,
                  spacing,
                  clientY - rect.top,
                  (price) => view.getActiveSeries().priceToCoordinate(price),
                  view.cycleHeight(size.height),
                  {
                    origin,
                    width: size.width,
                    height: size.height,
                    editOnly: !!drawingAlerts.blocked || !value,
                  },
                )
                if (hit && openDrawing.current({ ...hit, revision: book.revision, paper })) {
                  e.preventDefault()
                  e.stopPropagation()
                  return
                }
              }
            }
            if (paper?.()) {
              e.preventDefault()
              e.stopPropagation()
            }
          }}
          tabIndex={0}
          role="group"
          aria-label={
            symbol +
            ' chart. Plus and minus to zoom, Home for recent bars, F to fit all bars. B cycles Data Box. Left and right arrows inspect bars or step replay.'
          }
          onKeyDown={(e) => {
            if (e.altKey || e.metaKey || e.ctrlKey) return
            if (replay && e.key === ' ') send({ type: 'toggle' })
            else if (replay && (e.key === 'ArrowLeft' || e.key === 'ArrowRight'))
              send({
                type: 'step',
                by: e.key === 'ArrowLeft' ? (e.shiftKey ? -10 : -1) : e.shiftKey ? 10 : 1,
              })
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
              moveCursor((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1))
            else if (e.key.toLowerCase() === 'b')
              updateBox({
                ...box,
                mode: box.mode === 'Off' ? 'Fixed' : box.mode === 'Fixed' ? 'Floating' : 'Off',
              })
            else if (e.key === '+' || e.key === '=') zoom(0.75)
            else if (e.key === '-') zoom(1.35)
            else if (e.key === 'Home') reset()
            else if (e.key.toLowerCase() === 'f') fit()
            else return
            e.preventDefault()
            e.stopPropagation()
          }}
        />
        {current && !tool && !picking && box.mode !== 'Off' && (
          <Suspense fallback={null}>
            <DataBox
              box={box}
              save={updateBox}
              symbol={symbol}
              bars={bars}
              index={bars.indexOf(current)}
              intraday={intraday}
              prefs={prefs}
              values={averages}
              zero={zero}
              replay={replaying}
            />
          </Suspense>
        )}
        {appearance.legend && current && (
          <div className="ct-chart-legend">
            {(['ema', 'sma', 'vwap'] as const).map((id) => {
              if (!prefs[id] || (id === 'vwap' && (!intraday || !averages.vwap.size))) return null
              const value = averages[id].get(current.time)
              const name =
                id === 'vwap'
                  ? 'VWAP'
                  : id.toUpperCase() + ' ' + prefs[id === 'sma' ? 'smaPeriod' : 'emaPeriod']
              return (
                <span key={id} style={{ color: prefs.strokes?.[id]?.color ?? colors[id] }}>
                  <i />
                  {name} <b>{value == null ? '—' : value.toFixed(precision)}</b>
                </span>
              )
            })}
            {averages.tracks.map((track, i) => {
              const value = track.values[bars.indexOf(current)]
              return (
                <span key={i} style={{ color: track.color }}>
                  <i />
                  {trackLabel(track)} <b>{Number.isFinite(value) ? value.toFixed(precision) : '—'}</b>
                </span>
              )
            })}
          </div>
        )}
        {appearance.legend &&
          current &&
          averages.indicators
            .filter((s) => lower(s.id) && s.id !== leftStudy)
            .map((item, i) => (
              <div
                key={item.id}
                className="ct-indicator-title"
                style={{
                  top: 'var(--ct-pane-' + i + ',110%)',
                  color: item.stroke?.color ?? studies[item.id].color,
                }}
              >
                {studies[item.id].short} {item.period || ''}
              </div>
            ))}
        {appearance.legend && current && averages.macd && (
          <MacdLegend
            colors={{
              ...colors.macd,
              value: prefs.strokes?.macd?.color ?? colors.macd.value,
              signal: prefs.strokes?.signal?.color ?? colors.macd.signal,
            }}
            prefs={prefs}
            point={averages.macd.get(current.time)}
            precision={priceDigits(bars.at(-1)!.close) + 1}
          />
        )}
        {!current ? (
          <div className="ct-chart-empty" role="status">
            <span>
              {error ||
                (loading
                  ? 'Loading ' + symbol + '…'
                  : bucket
                    ? 'No complete ' + bucket.minutes + 'm bars. Try a shorter interval.'
                    : 'No bars available for this interval')}
            </span>
            {error && props.onRetry && (
              <button
                type="button"
                className="ct-chart-retry"
                aria-label={'Retry ' + symbol + ' ' + interval + ' chart'}
                disabled={props.retrying}
                onClick={props.onRetry}
              >
                {props.retrying ? 'Retrying…' : 'Retry chart'}
              </button>
            )}
          </div>
        ) : (
          <>
            {!replay && error && (
              <div className="ct-chart-alert" role="status" title={error}>
                Refresh failed · Showing previous bars
              </div>
            )}
            <div className="ct-chart-zoom">
              <button
                type="button"
                title="Zoom out (−)"
                aria-label="Zoom out"
                onClick={() => zoom(1.35)}
              >
                <Minus size={14} />
              </button>
              <button type="button" title="Zoom in (+)" aria-label="Zoom in" onClick={() => zoom(0.75)}>
                <Plus size={14} />
              </button>
              <button
                type="button"
                title="Show recent bars (Home)"
                aria-label="Show recent bars"
                onClick={reset}
              >
                <LocateFixed size={14} />
              </button>
            </div>
          </>
        )}
      </div>
      {events &&
        events.symbol === symbol &&
        !replaying &&
        props.source &&
        !props.snapshot &&
        bars.length > 0 && (
          <Panel name="Chart events" owner={events.owner} scope={symbol} close={() => calendar(null)}>
            <ChartEvents
              symbol={symbol}
              owner={events.owner}
              source={props.source}
              plot={plot}
              interval={interval}
              bars={bars}
              asOf={props.barsAsOf}
              open={events.open}
              axis={appearance.priceAxis}
              sync={sync.publish}
              toggle={(open) => calendar({ ...events, open })}
              remove={() => calendar(null)}
            />
          </Panel>
        )}
      {appearance.navigator && bars.length > 0 && !analysis && !volumeWindow && (
        <Suspense fallback={null}>
          <ChartNavigator
            key={sourceKey}
            plot={plot}
            bars={bars}
            intraday={intraday}
            expansion={appearance.expansion}
            colors={colors}
            onChange={sync.publish}
            onZoom={zoom}
            onFit={fit}
            onClose={() => change({ appearance: { ...appearance, navigator: false } })}
          />
        </Suspense>
      )}
    </section>
  )
}
