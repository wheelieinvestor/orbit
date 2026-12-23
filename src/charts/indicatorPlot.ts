import {
  LineType,
  LineSeries,
  HistogramSeries,
  LineStyle,
  PriceScaleMode,
  type IChartApi,
  type AutoscaleInfoProvider,
  type ISeriesApi,
  type UTCTimestamp,
  type IPaneApi,
  type Time,
} from 'lightweight-charts'
import type { Bar } from '../../shared/model.ts'
import { lower, studies, type IndicatorData } from './indicators.ts'
import type { AxisId } from './studyAxis.ts'

import type { FormulaGroup } from '../strategy/formulas.ts'
type Group = IndicatorData | FormulaGroup
function formula(id: Group['id']): id is FormulaGroup['id'] {
  return id === 'formula-upper' || id === 'formula-lower'
}
const separatePane = (id: Group['id']) => (formula(id) ? id === 'formula-lower' : lower(id))
const histogram = (id: Group['id'], line: number) =>
  (!formula(id) && studies[id].event) ||
  (id === 'volumeAvg' && line === 0) ||
  (id === 'vwMacd' && line === 2) ||
  (id === 'rangeCompression' && line === 0) ||
  [
    'klingerDiff',
    'leavittSlope',
    'leavittAccel',
    'regDirection',
    'channelFilter',
    'adxBreakoutFilter',
    'atrSmaFilter',
    'fourPercent',
    'relativeVolumeSd',
    'gator',
    'macdHist',
    'stochDiff',
    'ergodic',
    'momentumDiff',
    'modifiedTr',
  ].includes(id)
type StudySeries = ISeriesApi<'Line'> | ISeriesApi<'Histogram'>

export function indicatorPlot(chart: IChartApi, host: HTMLElement, fitStudies: () => boolean) {
  const stage = host.parentElement!
  const base = chart.panes()[0]
  let layout = ''
  let macd = false
  const panes: IPaneApi<Time>[] = []
  const groups: StudySeries[][] = []
  // Collapse extra graphs on short tiles while retaining every live value
  // in the study strip. Resizing and expanding restores their shared time axis.
  function arrange() {
    const height = stage.clientHeight
    panes.forEach((p, i) => {
      const visible = height >= 165 + 75 * (i + Number(macd))
      if (p.visible() !== visible) p.setVisible(visible)
      const node = p.getHTMLElement()
      const offset = node ? node.getBoundingClientRect().top - stage.getBoundingClientRect().top : 0
      stage.style.setProperty('--ct-pane-' + i, visible && offset > 0 ? offset + 'px' : '110%')
    })
    if (!macd && panes[0]?.visible()) {
      stage.style.setProperty('--ct-extra-height', base.getHeight() + 'px')
    } else stage.style.removeProperty('--ct-extra-height')
  }
  const { ResizeObserver } = stage.ownerDocument.defaultView ?? window
  const observer = new ResizeObserver(arrange)
  function clear() {
    observer.disconnect()
    for (const group of groups.reverse()) for (const series of group) chart.removeSeries(series)
    groups.length = 0
    panes.forEach((_, i) => stage.style.removeProperty('--ct-pane-' + i))
    panes.length = 0
    stage.style.removeProperty('--ct-extra-height')
    layout = ''
  }
  function update(
    items: Group[],
    bars: Bar[],
    precision: number,
    hasMacd: boolean,
    starts: ReadonlySet<number>,
    axis?: AxisId,
  ) {
    const key = items.length
      ? [hasMacd, ...items.map((x) => x.id + x.lines.length + (x.id === axis ? 'L' : 'R'))].join('|')
      : ''
    if (layout !== key) {
      clear()
      layout = key
      macd = hasMacd
      for (const item of items) {
        const left = axis === item.id
        const separate = !left && separatePane(item.id)
        const pane = separate ? chart.addPane() : base
        const def = formula(item.id) ? undefined : studies[item.id]
        const levels = def?.levels ?? []
        const steps = def?.session === 'prior' || item.id === 'dailyOpen' || item.id === 'dailyHighLow'
        const series = item.lines.map((line, i) => {
          const options = {
            color: line.color,
            priceScaleId: left ? 'left' : 'right',
            priceLineVisible: false,
            lastValueVisible: false,
            ...(!separate || (i === 0 && levels.length)
              ? {
                  autoscaleInfoProvider: (get: Parameters<AutoscaleInfoProvider>[0]) => {
                    if (!left && !separate && !fitStudies()) return null
                    const info = get()
                    if (!info?.priceRange || i !== 0 || !levels.length) return info
                    return {
                      ...info,
                      priceRange: {
                        minValue: Math.min(info.priceRange.minValue, ...levels),
                        maxValue: Math.max(info.priceRange.maxValue, ...levels),
                      },
                    }
                  },
                }
              : {}),
          }
          return histogram(item.id, i)
            ? pane.addSeries(HistogramSeries, options)
            : pane.addSeries(LineSeries, {
                ...options,
                crosshairMarkerVisible: false,
                lineWidth: 1,
                ...(item.id === 'sar'
                  ? { lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2 }
                  : {}),
                ...(steps ? { lineType: LineType.WithSteps } : {}),
              })
        })
        groups.push(series)
        if (separate) {
          panes.push(pane)
          pane.setStretchFactor(base.getStretchFactor() * 0.36)
          // New panes inherit chart defaults, including the latest main-axis mode.
          pane.priceScale('right').applyOptions({
            invertScale: false,
            mode: PriceScaleMode.Normal,
            autoScale: true,
            scaleMargins: { top: 0.22, bottom: 0.09 },
          })
        }
        if (separate || left) {
          for (const level of levels)
            series[0].createPriceLine({
              price: level,
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              color: '#8594a6',
              axisLabelVisible: false,
            })
        }
      }
      if (panes.length) {
        observer.observe(stage)
        for (const pane of [base, ...chart.panes().slice(1)]) {
          const node = pane.getHTMLElement()
          if (node) observer.observe(node)
        }
        arrange()
      }
    }
    items.forEach(({ id, lines }, i) => {
      const event = !formula(id) && studies[id].event
      const digits = separatePane(id)
        ? event
          ? 0
          : id === 'facilitation'
            ? 8
            : [
                  'cmf',
                  'trix',
                  'ease',
                  'slope',
                  'efficiency',
                  'rSquared',
                  'qstick',
                  'clv',
                  'power',
                  'correlationTrend',
                  'vhf',
                  'vwMacd',
                  'macdHist',
                  'macdLines',
                  'heikinDiff',
                  'averageWidth',
                  'leavittSlope',
                  'leavittAccel',
                  'moneyFlowOsc',
                ].includes(id)
              ? 4
              : 2
        : precision
      const priceFormat = [
        'obv',
        'ad',
        'pvt',
        'chaikin',
        'force',
        'volumeAvg',
        'volumeOsc',
        'modifiedObv',
        'tradeVolume',
        'moneyFlow',
        'volumeAcc',
        'rangeVolume',
        'pressureVolume',
        'bodyChaikin',
        'klinger',
        'klingerDiff',
      ].includes(id)
        ? { type: 'volume' as const }
        : { type: 'price' as const, precision: digits, minMove: 10 ** -digits }
      lines.forEach((line, j) => {
        const { values, color } = line
        const series = groups[i][j]
        const stroke =
          'stroke' in line ? line.stroke : 'stroke' in items[i] ? items[i].stroke : undefined
        const barsPlot = histogram(id, j)
        // Keep price candles readable behind the selected histogram.
        const tint = barsPlot && id === axis ? '80' : ''
        if (barsPlot)
          series.applyOptions({
            priceFormat,
            color: /^#[0-9a-f]{6}$/i.test(color) ? color + tint : color,
          })
        else
          series.applyOptions({
            priceFormat,
            color,
            lineStyle: LineStyle[stroke?.pattern ?? 'Solid'],
            // The chart renderer accepts 1–4px. Strategy Lab can display all five.
            lineWidth: stroke?.width === 5 ? 4 : (stroke?.width ?? 1),
            ...(id === 'sar' ? { pointMarkersRadius: (stroke?.width ?? 1) + 1 } : {}),
          })
        // A missing observation is a break, not a line through invented values.
        series.setData(
          bars.map((b, k) => {
            const time = b.time as UTCTimestamp
            return Number.isFinite(values[k])
              ? {
                  time,
                  value: values[k],
                  ...((event ||
                    id === 'fourPercent' ||
                    id === 'regDirection' ||
                    id === 'channelFilter') &&
                  values[k] < 0
                    ? { color: '#ff7c80' + tint }
                    : {}),
                  ...(!barsPlot &&
                  k + 1 < bars.length &&
                  (!Number.isFinite(values[k + 1]) ||
                    ((id === 'vwapBands' || id === 'dailySma') && starts.has(bars[k + 1].time)))
                    ? { color: 'transparent' }
                    : {}),
                }
              : { time }
          }),
        )
      })
    })
  }
  return {
    update,
    clear,
    fit: () => panes.forEach((p) => p.priceScale('right').setAutoScale(true)),
    priceToY: (index: number, value: number) => groups[index]?.[0]?.priceToCoordinate(value) ?? null,
  }
}
