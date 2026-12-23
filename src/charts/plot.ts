import type { FormulaGroup } from '../strategy/formulas.ts'
import {
  AreaSeries,
  BarSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TrackingModeExitMode,
  createChart,
  type AutoscaleInfoProvider,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { Bar } from '../../shared/model.ts'
import { heikinAshi, trendPaint, spanBars, relativeLabel, type PriceBounds } from './chartModes.ts'
import type { averageTrack } from './studyLines.ts'
import { defaultAppearance, priceMargins, rightEdge, type Appearance } from './appearance.ts'
import { extremes, fitRange, includeRange, priceBubbles } from './priceAxis.ts'
import type { Anchor, Drawing, Settings } from './settings.ts'
import { compareColor, type ComparisonPoint } from './comparison.ts'
import { studyBackdrop } from './volumeProfile.ts'
import { annotationLayer } from './annotations.ts'
import { indicatorPlot } from './indicatorPlot.ts'
import type { IndicatorData } from './indicators.ts'
import { createMacdPlot } from './macdPlot.ts'
import { axisState, type AxisId } from './studyAxis.ts'
import { chartColors, type ChartColors } from './palette.ts'
import { formatTime, intradayTick, priceDigits, sessionStarts, type MacdPoint } from './studies.ts'

const cursorModes = {
  free: CrosshairMode.Normal,
  close: CrosshairMode.Magnet,
  ohlc: CrosshairMode.MagnetOHLC,
  hidden: CrosshairMode.Hidden,
  horizontal: CrosshairMode.Normal,
  vertical: CrosshairMode.Normal,
}

function surface(colors: ChartColors, display: Appearance, left = false) {
  const crosshairLine = {
    color: colors.cursor,
    labelBackgroundColor: colors.cursorLabel,
    style: LineStyle.Dashed,
  }
  return {
    layout: {
      attributionLogo: true,
      panes: { separatorColor: colors.divider, separatorHoverColor: colors.blue + '55' },
      background: { type: ColorType.Solid as const, color: colors.background },
      textColor: colors.axis,
      fontFamily: '"Inter Variable", Inter, system-ui, sans-serif',
      fontSize: 11,
    },
    rightPriceScale: { borderColor: colors.border, minimumWidth: 61, visible: display.priceAxis },
    leftPriceScale: { borderColor: colors.border, minimumWidth: 48, visible: left },
    grid: {
      vertLines: { color: colors.grid, visible: display.verticalGrid },
      horzLines: { color: colors.grid, visible: display.horizontalGrid },
    },
    crosshair: {
      mode: cursorModes[display.crosshair],
      vertLine: {
        ...crosshairLine,
        visible: display.crosshair !== 'horizontal',
        labelVisible: display.crosshair !== 'horizontal',
      },
      horzLine: {
        ...crosshairLine,
        visible: display.crosshair !== 'vertical',
        labelVisible: display.crosshair !== 'vertical',
      },
    },
  }
}
const candles = (c: ChartColors) => ({
  upColor: c.up,
  downColor: c.down,
  wickUpColor: c.up,
  wickDownColor: c.down,
})
const candleBodies = (c: ChartColors, hollow: boolean) => ({
  ...candles(c),
  upColor: hollow ? 'transparent' : c.up,
  borderVisible: hollow,
  borderUpColor: c.up,
  borderDownColor: c.down,
})
const area = (c: ChartColors) => ({ lineColor: c.blue, topColor: c.areaTop, bottomColor: c.areaBottom })

const asTime = (time: number) => time as UTCTimestamp
export type Averages = Record<'sma' | 'ema' | 'vwap', Map<number, number>> & {
  indicators: IndicatorData[]
  formula?: FormulaGroup | null
  tracks: ReturnType<typeof averageTrack>[]
  breakAfter: Set<number>
  macd: Map<number, MacdPoint> | null
}
interface Snapshot {
  /** Weighted composite charts can resolve smaller ticks than their source stocks. */
  precision?: 4 | 6 | 8
  matched: Map<number, ComparisonPoint>
  colors: ChartColors
  bars: Bar[]
  averages: Averages
  prefs: Settings
  sourceKey: string
  bounds: PriceBounds | null
  zero: number | null
  intraday: boolean
  weekly?: boolean
  compact: boolean
  replaying: boolean
}

export function createPlot(
  el: HTMLElement,
  onHover: (time: number | null) => void,
  onPoint: (point: Anchor) => void,
) {
  let intraday = false
  let starts = new Set<number>()
  let colors = chartColors()
  let display = defaultAppearance
  const view = el.ownerDocument.defaultView ?? window
  const detached = view !== window
  const chart = createChart(el, {
    ...surface(colors, display),
    autoSize: !detached,
    localization: {
      locale: 'en-US',
      timeFormatter: (time: Time) => formatTime(Number(time), intraday),
    },
    timeScale: {
      rightOffset: display.expansion,
      minBarSpacing: 0.15,
      secondsVisible: false,
      borderColor: colors.border,
      tickMarkFormatter: (time: Time) =>
        intraday ? intradayTick(Number(time), starts.has(Number(time))) : null,
    },
    handleScroll: { vertTouchDrag: false },
    // Release the long-press crosshair before a swipe to the next stacked chart.
    trackingMode: { exitMode: TrackingModeExitMode.OnTouchEnd },
  })

  // In a portaled chart the library creates its observer in the opener.
  // A popup can resize without a layout pass in that window. Subscribe in
  // the chart's own document and paint in the same frame.
  const observer = detached
    ? new view.ResizeObserver(([entry]) => {
        if (!entry) return
        const { width, height } = entry.contentRect
        if (width > 0 && height > 0) chart.resize(width, height, true)
      })
    : null
  observer?.observe(el)

  const volume = chart.addSeries(HistogramSeries, {
    priceScaleId: 'volume',
    priceFormat: { type: 'volume' },
    lastValueVisible: false,
    priceLineVisible: false,
  })
  const volumeTop = 0.81
  volume.priceScale().applyOptions({ scaleMargins: { top: volumeTop, bottom: 0 } })
  let showVolume = false
  const cycleHeight = (height: number) => (showVolume ? height * volumeTop : height)

  const priceOptions = {
    priceScaleId: 'right',
    priceLineStyle: LineStyle.Dashed,
    priceLineWidth: 1,
  } as const
  const prices = {
    bars: chart.addSeries(BarSeries, { ...priceOptions, ...candles(colors), visible: false }),
    candles: chart.addSeries(CandlestickSeries, {
      ...priceOptions,
      ...candleBodies(colors, display.hollow),
    }),
    line: chart.addSeries(LineSeries, {
      ...priceOptions,
      color: colors.blue,
      lineWidth: 2,
      visible: false,
    }),
    area: chart.addSeries(AreaSeries, {
      ...priceOptions,
      ...area(colors),
      lineWidth: 2,
      visible: false,
    }),
  }
  const fitStudy: AutoscaleInfoProvider = (get) => (display.fitStudies ? get() : null)
  const makeStudy = (color: string) =>
    chart.addSeries(LineSeries, {
      priceScaleId: 'right',
      color,
      lineWidth: 1,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: fitStudy,
    })
  const studies = {
    ema: makeStudy(colors.ema),
    sma: makeStudy(colors.sma),
    vwap: makeStudy(colors.vwap),
  }

  const comparison = makeStudy(compareColor)
  comparison.applyOptions({ lineWidth: 2, autoscaleInfoProvider: null })
  const tracks: ISeriesApi<'Line'>[] = []
  let active: keyof typeof prices = 'candles'
  let style: Settings['style'] = 'candles'
  let requestedBars: number | undefined
  let requestedSpan: Settings['span']
  let bounds: PriceBounds | null = null
  let key = ''
  let reveal = 0
  let count = 0
  let lower: ReturnType<typeof createMacdPlot> | null = null
  let leftStudy: AxisId | undefined
  let cloudIndex = -1
  const leftScale = chart.priceScale('left', 0)
  const leftWidth = () => leftScale.width()
  const chartRoot = el.closest<HTMLElement>('.ct-chart')
  let disposed = false
  function updateGutter() {
    // Size subscribers run before the renderer commits its new axis widths.
    // Read the committed width after that layout pass, before the next paint.
    if (!chartRoot) return
    queueMicrotask(() => {
      if (!disposed) chartRoot.style.setProperty('--ct-left-width', leftWidth() + 'px')
    })
  }
  const extra = indicatorPlot(chart, el, () => display.fitStudies)
  const backdrop = studyBackdrop(
    chart,
    (price) => prices[active].priceToCoordinate(price),
    (price) =>
      leftStudy === 'ichimoku'
        ? extra.priceToY(cloudIndex, price)
        : prices[active].priceToCoordinate(price),
  )
  const bubbles = priceBubbles(chart, (price) => prices[active].priceToCoordinate(price), cycleHeight)
  const marks = annotationLayer(chart, (price) => prices[active].priceToCoordinate(price), cycleHeight)
  let levels: IPriceLine[] = []

  // The chart library replays the old pixel on pan and resize. Those synthetic
  // moves can point at a different bar, even after a keyboard jump has landed.
  // Keep the selected timestamp until an actual gesture takes over.
  let focus: Bar | undefined
  let cursorFrame = 0
  let keyboardIndex: number | undefined
  let keepVisible = false
  function releaseCursor() {
    focus = undefined
    keyboardIndex = undefined
    keepVisible = false
    view.cancelAnimationFrame(cursorFrame)
    cursorFrame = 0
  }
  function showIndex(target: number) {
    const scale = chart.timeScale()
    const r = scale.getVisibleLogicalRange()
    if (!r || (target >= r.from && target <= r.to)) return false
    const dx = target < r.from ? target - r.from - 0.5 : target - r.to + 0.5
    scale.setVisibleLogicalRange({ from: r.from + dx, to: r.to + dx })
    return true
  }
  function resized() {
    // Series and time coordinates are relative to the drawable pane.
    // The chart host includes both y-axis gutters.
    updateGutter()
    keepVisible = keyboardIndex !== undefined
    positionCursor()
  }
  function positionCursor() {
    if (!focus || cursorFrame) return
    cursorFrame = view.requestAnimationFrame(() => {
      cursorFrame = 0
      if (!focus) return
      // A narrower canvas can move the leftmost selected bar off-screen.
      // Never move a linked peer's range just to follow a remote crosshair.
      if (keepVisible && keyboardIndex !== undefined) {
        keepVisible = false
        if (showIndex(keyboardIndex)) return positionCursor()
      }
      const scale = chart.timeScale()
      const x = scale.timeToCoordinate(asTime(focus.time))
      if (x === null || x < 0 || x > scale.width()) chart.clearCrosshairPosition()
      else chart.setCrosshairPosition(focus.close, asTime(focus.time), prices[active])
    })
  }
  function inspectBar(point: Bar | undefined, target?: number) {
    releaseCursor()
    focus = point
    let shifted = false
    if (point) {
      keyboardIndex = target
      shifted = target !== undefined && showIndex(target)
      positionCursor()
    } else chart.clearCrosshairPosition()
    onHover(point?.time ?? null)
    return shifted
  }
  chart.timeScale().subscribeVisibleLogicalRangeChange(positionCursor)
  chart.timeScale().subscribeSizeChange(resized)
  chart.subscribeCrosshairMove((e) => {
    if (focus) {
      // Reflow can move a canvas under a stationary pointer. The resulting
      // mouseenter carries a sourceEvent even though the user never moved.
      if (e.sourceEvent) positionCursor()
      return
    }
    onHover(typeof e.time === 'number' ? e.time : null)
  })
  // The library groups fast taps as a double click, even on different bars.
  // Resolve independent pointer releases so a quick second trend point survives.
  const listeners = new AbortController()
  const options = { capture: true, signal: listeners.signal }
  for (const name of ['pointerdown', 'pointermove', 'wheel', 'touchmove'])
    el.addEventListener(name, releaseCursor, options)
  el.addEventListener('mouseleave', positionCursor, options)
  let down: PointerEvent | null = null
  el.addEventListener(
    'pointerdown',
    (e) => {
      down =
        e.isPrimary &&
        e.button === 0 &&
        e.target instanceof el.ownerDocument.defaultView!.HTMLCanvasElement
          ? e
          : null
    },
    options,
  )
  el.addEventListener(
    'pointercancel',
    () => {
      down = null
    },
    options,
  )
  el.addEventListener(
    'pointermove',
    (e) => {
      if (down && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 5) down = null
    },
    options,
  )
  el.addEventListener(
    'pointerup',
    (e) => {
      const start = down
      down = null
      if (
        !start ||
        start.pointerId !== e.pointerId ||
        Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 5
      )
        return
      const rect = el.getBoundingClientRect()
      // Browsers report fractional PointerEvent positions, but the mouse
      // context menu uses whole client pixels. Resolve the same price and
      // bar for both gestures on a fractionally positioned chart.
      const x = (e.pointerType === 'mouse' ? Math.floor(e.clientX) : e.clientX) - rect.left - leftWidth()
      const y = (e.pointerType === 'mouse' ? Math.floor(e.clientY) : e.clientY) - rect.top
      const size = chart.paneSize()
      if (!(x >= 0 && y >= 0 && x < size.width && y < size.height)) return
      const time = chart.timeScale().coordinateToTime(x)
      const raw = prices[active].coordinateToPrice(y)
      if (typeof time !== 'number' || raw === null || !Number.isFinite(raw) || raw <= 0) return
      const price = Number(raw.toFixed(priceDigits(raw)))
      if (price > 0) onPoint({ time, price })
    },
    options,
  )

  function priceAt(clientX: number, clientY: number) {
    const bounds = el.getBoundingClientRect()
    const x = clientX - bounds.left - leftWidth(),
      y = clientY - bounds.top
    const size = chart.paneSize()
    if (!count || x < 0 || y < 0 || x >= size.width || y >= size.height) return null
    const price = prices[active].coordinateToPrice(y)
    return price !== null && Number.isFinite(price) && price > 0 ? Number(price.toFixed(4)) : null
  }
  function clearDrawings() {
    levels.forEach((line) => prices[active].removePriceLine(line))
    marks.set([], colors)
    levels = []
  }

  function draw(
    drawings: Drawing[],
    preview: Anchor | null,
    close: number | undefined,
    bars: Bar[],
    second?: Anchor,
    trading: readonly { price: number; color: string; title: string }[] = [],
    zero: number | null = null,
  ) {
    clearDrawings()
    if (!count) return
    const priceLevel = (price: number, color: string, title: string, stroke?: Drawing['stroke']) => {
      levels.push(
        prices[active].createPriceLine({
          price,
          color: stroke?.color ?? color,
          lineWidth: stroke?.width ?? 1,
          lineStyle: LineStyle[stroke?.pattern ?? 'Dashed'],
          axisLabelVisible: true,
          title,
        }),
      )
    }
    if (zero !== null && zero !== close) priceLevel(zero, colors.axis, '')
    if (close !== undefined) priceLevel(close, colors.previousClose, 'Prev')
    for (const item of trading) priceLevel(item.price, item.color, item.title)
    if (preview) priceLevel(preview.price, colors.preview, 'Start')
    for (const drawing of drawings) {
      if (drawing.type === 'price')
        priceLevel(drawing.price, colors.drawing, drawing.label ?? '', drawing.stroke)
    }
    marks.set(
      preview && second ? [...drawings, { type: 'trend', from: preview, to: second }] : drawings,
      colors,
      bars,
    )
  }

  function defaultBars() {
    return (
      requestedBars ??
      Math.max(
        24,
        Math.round(
          (el.clientWidth - (display.priceAxis ? 60 : 0) - (leftStudy ? Math.max(48, leftWidth()) : 0)) /
            7.5,
        ),
      )
    )
  }

  function resetPrice() {
    const axis = chart.priceScale('right', 0)
    if (bounds) axis.setVisibleRange(bounds)
    else axis.setAutoScale(true)
    if (leftStudy) leftScale.setAutoScale(true)
  }
  function reset() {
    if (!count) return
    if (focus) inspectBar(undefined)
    resetPrice()
    lower?.fit()
    extra.fit()
    const visible = Math.min(count, defaultBars())
    chart
      .timeScale()
      .setVisibleLogicalRange({ from: count - visible - 0.5, to: rightEdge(count, display.expansion) })
  }

  // The optional paper/alert levels are ephemeral. Picture snapshots never contain them.
  function update(snapshot: Snapshot, paperLevels: readonly { price: number }[] = []) {
    const { bars, prefs, sourceKey, compact, averages } = snapshot
    const fresh = sourceKey !== key || count === 0
    const moved = snapshot.replaying && count !== bars.length
    const rewind = moved && bars.length < count
    const priorCount = count
    if (focus) {
      const selected = focus.time
      const next = fresh || moved ? -1 : bars.findIndex((point) => point.time === selected)
      if (next < 0) inspectBar(undefined)
      else {
        focus = bars[next]
        if (keyboardIndex !== undefined) keyboardIndex = next
      }
    }
    // Keep the previous instrument's canvas hidden until the library paints the new data.
    if (fresh || rewind) {
      view.cancelAnimationFrame(reveal)
      el.style.visibility = 'hidden'
    }
    intraday = snapshot.intraday
    starts = intraday ? sessionStarts(bars) : new Set()
    key = sourceKey
    count = bars.length
    const precision = snapshot.precision ?? priceDigits(bars.at(-1)?.close ?? 100)
    // A single raw close is the common zero. A per-series percentage mode
    // would rescale each average independently and move price intersections.
    const zero = snapshot.zero
    const minMove = 10 ** -precision
    const priceFormat =
      zero !== null
        ? { type: 'custom' as const, minMove, formatter: (price: number) => relativeLabel(price, zero) }
        : { type: 'price' as const, precision, minMove }
    const nextSpan = prefs.span
    const spanChanged =
      requestedSpan?.unit !== nextSpan?.unit || requestedSpan?.count !== nextSpan?.count
    requestedSpan = nextSpan
    requestedBars = nextSpan ? spanBars(bars, nextSpan, intraday).count : undefined
    const rangeChanged = bounds !== snapshot.bounds
    bounds = snapshot.bounds
    showVolume = prefs.volume && bars.some((bar) => bar.volume !== null && bar.volume > 0)
    const styleChanged = style !== prefs.style
    const paletteChanged = colors !== snapshot.colors
    const displayChanged = display !== prefs.appearance
    const selection = axisState(prefs, averages)
    const nextAxis = selection && !selection.paused ? selection : undefined
    const axisChanged = leftStudy !== nextAxis?.id
    leftStudy = nextAxis?.id
    cloudIndex = averages.indicators.findIndex((item) => item.id === 'ichimoku')
    const spacingChanged = display.expansion !== prefs.appearance.expansion
    const scaleChanged = display.scale !== prefs.appearance.scale
    const fittingChanged =
      display.fitHighLow !== prefs.appearance.fitHighLow ||
      display.fitStudies !== prefs.appearance.fitStudies ||
      display.fitLevels !== prefs.appearance.fitLevels
    const priorRange =
      (styleChanged || paletteChanged || moved || displayChanged || axisChanged) && !fresh
        ? chart.timeScale().getVisibleLogicalRange()
        : null
    if (styleChanged || fresh) {
      down = null
      clearDrawings()
    }
    if (styleChanged) {
      prices[active].applyOptions({ visible: false })
      prices[active].setData([])
      style = prefs.style
      active = style === 'heikin' || style === 'candleTrend' ? 'candles' : style
    }
    if (paletteChanged || displayChanged || axisChanged) {
      colors = snapshot.colors
      display = prefs.appearance
      chart.applyOptions({
        ...surface(colors, display, !!leftStudy),
        timeScale: {
          borderColor: colors.border,
          visible: display.timeAxis,
          ...(spacingChanged ? { rightOffset: display.expansion } : {}),
        },
      })
      prices.bars.applyOptions(candles(colors))
      if (axisChanged) updateGutter()
      prices.line.applyOptions({ color: colors.blue, lineWidth: display.lineWidth })
      prices.area.applyOptions({ ...area(colors), lineWidth: display.lineWidth })
    }
    if (styleChanged || paletteChanged || displayChanged) {
      prices.candles.applyOptions({
        ...candleBodies(colors, style === 'candleTrend' || display.hollow),
        wickVisible: display.wicks,
      })
    }
    chart.applyOptions({
      timeScale: { timeVisible: intraday },
      handleScale: {
        axisPressedMouseMove: { price: !bounds, time: true },
        axisDoubleClickReset: { price: !bounds, time: true },
      },
    })
    chart.priceScale('right', 0).applyOptions({
      scaleMargins: priceMargins(display, compact, showVolume),
      invertScale: display.inverted,
      ...(scaleChanged
        ? {
            mode: display.scale === 'log' ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
            autoScale: true,
          }
        : {}),
    })
    if (leftStudy)
      leftScale.applyOptions({
        mode: PriceScaleMode.Normal,
        invertScale: false,
        scaleMargins: priceMargins(display, compact, showVolume),
        ...(axisChanged ? { autoScale: true } : {}),
      })
    const plotBars = style === 'heikin' ? heikinAshi(bars) : bars
    const closes = active === 'line' || active === 'area'
    const loaded = display.fitHighLow || display.bubbles === 'loaded' ? extremes(plotBars, closes) : null
    const fit = bounds
      ? null
      : fitRange(display.fitHighLow ? loaded : null, display.fitLevels ? paperLevels : [])
    bubbles.set(
      display.bubbles === 'off'
        ? null
        : { bars: plotBars, closes, loaded, precision, zero, bounds, colors, display },
    )
    for (const price of Object.values(prices)) price.applyOptions({ priceFormat })
    prices[active].applyOptions({
      visible: true,
      priceFormat,
      priceLineVisible: display.lastLine,
      lastValueVisible: display.lastLabel,
      autoscaleInfoProvider: fit
        ? (get: Parameters<AutoscaleInfoProvider>[0]) => includeRange(get(), fit)
        : null,
    })
    if (active === 'candles' || active === 'bars') {
      prices[active].setData(
        plotBars.map((bar, i) => ({
          time: asTime(bar.time),
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          ...(style === 'candleTrend' ? trendPaint(bar, bars[i - 1], colors) : {}),
        })),
      )
    } else {
      prices[active].setData(bars.map((bar) => ({ time: asTime(bar.time), value: bar.close })))
    }
    volume.setData(
      showVolume
        ? bars.map((bar, i) => {
            const time = asTime(bar.time)
            if (bar.volume == null) return { time }
            let color = bar.close >= bar.open ? colors.volumeUp : colors.volumeDown
            if (display.matchVolume)
              color = closes
                ? colors.blue
                : style === 'candleTrend'
                  ? trendPaint(bar, bars[i - 1], colors).borderColor
                  : plotBars[i].close >= plotBars[i].open
                    ? colors.up
                    : colors.down
            return { time, value: bar.volume, color }
          })
        : [],
    )
    for (const id of ['ema', 'sma', 'vwap'] as const) {
      const stroke = prefs.strokes?.[id]
      const left = leftStudy === id
      studies[id].applyOptions({
        priceScaleId: left ? 'left' : 'right',
        autoscaleInfoProvider: left ? null : fitStudy,
        priceFormat: left ? { type: 'price', minMove, precision } : priceFormat,
        color: stroke?.color ?? colors[id],
        lineWidth: stroke?.width ?? 1,
        lineStyle: LineStyle[stroke?.pattern ?? 'Solid'],
      })
      studies[id].setData(
        [...averages[id]].map(([time, value]) => ({
          time: asTime(time),
          value,
          ...(id === 'vwap' && averages.breakAfter.has(time) ? { color: 'transparent' } : {}),
        })),
      )
    }
    while (tracks.length > averages.tracks.length) chart.removeSeries(tracks.pop()!)
    averages.tracks.forEach((track, i) => {
      const series = tracks[i] ?? (tracks[i] = makeStudy(track.color))
      const left = nextAxis?.track === i
      series.applyOptions({
        priceScaleId: left ? 'left' : 'right',
        autoscaleInfoProvider: left ? null : fitStudy,
        priceFormat: left ? { type: 'price', minMove, precision } : priceFormat,
        color: track.color,
        lineWidth: track.width,
        lineStyle: LineStyle[track.pattern],
      })
      series.setData(
        track.values.flatMap((value, j) =>
          Number.isFinite(value) ? [{ time: asTime(bars[j].time), value }] : [],
        ),
      )
    })
    comparison.applyOptions({ priceFormat })
    comparison.setData(
      [...snapshot.matched.values()].map(({ time, scaled, breakAfter }) => ({
        time: asTime(time),
        value: scaled,
        ...(breakAfter ? { color: 'transparent' } : {}),
      })),
    )
    const onLeft = leftStudy === 'macd'
    if (!!lower !== !!averages.macd || (lower && lower.left !== onLeft)) {
      extra.clear()
      lower?.dispose()
      lower = null
    }
    if (averages.macd) {
      lower ??= createMacdPlot(chart, el, onLeft)
      lower.update(averages.macd, precision + 1, colors.macd, prefs.strokes)
    }
    extra.update(
      averages.formula ? [...averages.indicators, averages.formula] : averages.indicators,
      bars,
      precision,
      !!lower && !onLeft,
      starts,
      leftStudy,
    )
    backdrop.set(
      bars,
      prefs.profile ? prefs.profileRows : 0,
      averages.indicators.find((i) => i.id === 'ichimoku'),
      colors,
      display,
      intraday ? 'intraday' : snapshot.weekly ? 'weekly' : 'daily',
    )
    if (fresh || spacingChanged || spanChanged) reset()
    else if (moved) {
      // Keep the replay cursor visible. Refit the price scale on every seek
      // so a later high or low cannot be inferred after rewinding.
      resetPrice()
      lower?.fit()
      extra.fit()
      // A short history grows to fill the pane. Retain a closer user zoom.
      const priorSpan = priorRange && priorRange.to - priorRange.from
      const span =
        priorSpan &&
        (priorSpan < rightEdge(priorCount, display.expansion) || priorCount >= defaultBars())
          ? priorSpan
          : defaultBars() + display.expansion
      const width = Math.max(8, Math.min(count + display.expansion, span))
      chart.timeScale().setVisibleLogicalRange({
        from: rightEdge(count, display.expansion, width) - width,
        to: rightEdge(count, display.expansion, width),
      })
    } else if (priorRange) chart.timeScale().setVisibleLogicalRange(priorRange)
    if ((rangeChanged || scaleChanged || fittingChanged || bounds || axisChanged) && count) resetPrice()
    positionCursor()
    if (fresh || rewind) {
      reveal = view.requestAnimationFrame(() => {
        el.style.visibility = ''
      })
    }
  }

  function zoom(multiplier: number) {
    const scale = chart.timeScale()
    const r = scale.getVisibleLogicalRange()
    if (!r || !count) return
    // A wide future gutter can place the viewport center hundreds of bars
    // beyond the last candle. Keep zoom on data in that case.
    const center = Math.min(count - 0.5, (r.from + r.to) / 2)
    const width = Math.max(3, Math.min(count + display.expansion + 1, (r.to - r.from) * multiplier))
    const to = Math.min(
      rightEdge(count, display.expansion, width),
      Math.max(width - 0.5, center + width / 2),
    )
    scale.setVisibleLogicalRange({ from: to - width, to })
  }

  function fit() {
    if (!count) return
    resetPrice()
    lower?.fit()
    extra.fit()
    chart.timeScale().fitContent()
  }

  return {
    chart,
    leftWidth,
    inspectBar,
    hasInspection: () => !!focus,
    getActiveSeries: () => prices[active],
    cycleHeight,
    priceAt,
    update,
    draw,
    reset,
    fit,
    zoom,
    dispose: () => {
      releaseCursor()
      disposed = true
      chartRoot?.style.removeProperty('--ct-left-width')
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(positionCursor)
      chart.timeScale().unsubscribeSizeChange(resized)
      observer?.disconnect()
      view.cancelAnimationFrame(reveal)
      el.style.visibility = ''
      listeners.abort()
      backdrop.dispose()
      bubbles.dispose()
      marks.dispose()
      extra.clear()
      lower?.dispose()
      chart.remove()
    },
  }
}
