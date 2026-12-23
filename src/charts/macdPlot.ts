import {
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  type AutoscaleInfoProvider,
  type HistogramData,
  type IChartApi,
  type LineData,
  type UTCTimestamp,
} from 'lightweight-charts'
import type { Strokes } from './studyLines.ts'
import type { MacdPoint } from './studies.ts'
import { chartColors, type ChartColors } from './palette.ts'

export const macdColors = chartColors().macd

export function barColor(diff: number, prior: number | undefined, colors = macdColors) {
  const fading = prior !== undefined && Math.abs(diff) < Math.abs(prior) && diff * prior > 0
  if (diff >= 0) return fading ? colors.fadingPositive : colors.positive
  return fading ? colors.fadingNegative : colors.negative
}

// The MACD line can appear before the histogram warms up. Always autoscale to include the origin.
const includeZero: AutoscaleInfoProvider = (original) => {
  const info = original()
  if (!info?.priceRange) return info
  const { minValue, maxValue } = info.priceRange
  return { ...info, priceRange: { minValue: Math.min(0, minValue), maxValue: Math.max(0, maxValue) } }
}

export function createMacdPlot(chart: IChartApi, host: HTMLElement, left = false) {
  const base = chart.panes()[0]
  const stage = host.parentElement!
  const options = {
    lastValueVisible: false,
    priceLineVisible: false,
    priceScaleId: left ? 'left' : 'right',
  }
  const histogram = chart.addSeries(HistogramSeries, { ...options, base: 0 }, left ? 0 : 1)
  const pane = histogram.getPane()
  if (!left) pane.setStretchFactor(base.getStretchFactor() * 0.38)
  const line = (color: string) =>
    pane.addSeries(LineSeries, {
      ...options,
      color,
      lineWidth: 1,
      crosshairMarkerRadius: 2,
      autoscaleInfoProvider: includeZero,
    })
  const value = line(macdColors.value)
  const signal = line(macdColors.signal)
  const zero = value.createPriceLine({
    price: 0,
    color: macdColors.zero,
    lineStyle: LineStyle.Dashed,
    lineWidth: 1,
    axisLabelVisible: true,
    axisLabelColor: macdColors.zeroLabel,
    axisLabelTextColor: macdColors.zeroText,
  })
  const scale = pane.priceScale(left ? 'left' : 'right')
  if (!left)
    scale.applyOptions({
      invertScale: false,
      mode: PriceScaleMode.Normal,
      autoScale: true,
      scaleMargins: { top: 0.2, bottom: 0.09 },
    })

  // Position the readout above the oscillator even after a user drags the pane separator.
  function position() {
    const graph = stage.clientHeight >= 165
    if (pane.visible() !== graph) pane.setVisible(graph)
    const strip = stage.clientHeight < 224 || (pane.getHeight() > 0 && pane.getHeight() < 50)
    stage.dataset.macd = !graph ? 'short' : strip ? 'dense' : 'plot'
    stage.style.setProperty('--ct-lower-y', base.getHeight() + 'px')
  }
  const { ResizeObserver } = stage.ownerDocument.defaultView ?? window
  const resize = new ResizeObserver(position)
  if (!left) {
    resize.observe(stage)
    const primary = base.getHTMLElement()
    if (primary) resize.observe(primary)
    position()
  }

  let palette = macdColors
  function update(
    points: Map<number, MacdPoint>,
    precision: number,
    colors: ChartColors['macd'],
    strokes?: Strokes,
  ) {
    for (const [name, series] of [
      ['macd', value],
      ['signal', signal],
    ] as const) {
      const brush = strokes?.[name]
      series.applyOptions({
        color: brush?.color ?? (name === 'macd' ? colors.value : colors.signal),
        lineStyle: LineStyle[brush?.pattern ?? 'Solid'],
        lineWidth: brush?.width ?? 1,
      })
    }
    if (colors !== palette) {
      palette = colors
      zero.applyOptions({
        color: colors.zero,
        axisLabelColor: colors.zeroLabel,
        axisLabelTextColor: colors.zeroText,
      })
    }
    const priceFormat = { type: 'price' as const, precision, minMove: 10 ** -precision }
    const bars: HistogramData[] = []
    const values: LineData[] = []
    const signals: LineData[] = []
    let prior: number | undefined
    for (const [stamp, point] of points) {
      const time = stamp as UTCTimestamp
      values.push({ time, value: point.value })
      if (point.signal == null || point.diff == null) continue
      signals.push({ time, value: point.signal })
      const color = barColor(point.diff, prior, colors)
      bars.push({
        time,
        value: point.diff,
        color: left && /^#[0-9a-f]{6}$/i.test(color) ? color + '88' : color,
      })
      prior = point.diff
    }
    for (const series of [histogram, value, signal]) series.applyOptions({ priceFormat })
    histogram.setData(bars)
    value.setData(values)
    signal.setData(signals)
  }

  return {
    left,
    update,
    fit: () => scale.setAutoScale(true),
    dispose: () => {
      resize.disconnect()
      delete stage.dataset.macd
      stage.style.removeProperty('--ct-lower-y')
      for (const series of [signal, value, histogram]) chart.removeSeries(series)
    },
  }
}
