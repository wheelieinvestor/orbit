import { useLayoutEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { createPlot } from './plot.ts'
import { studies } from './indicators.ts'
import { axisState } from './studyAxis.ts'
import { pictureCaption, pictureShapes, type Picture } from './picture.ts'
export type { Picture } from './picture.ts'

const frames = {
  Landscape: [1600, 900],
  Square: [1200, 1200],
  Portrait: [1080, 1350],
}
type Frame = keyof typeof frames
interface Options {
  frame: Frame
  all: boolean
  shapes: boolean
  formulas: boolean
  compare: boolean
}
function paint(canvas: HTMLCanvasElement, picture: Picture, options: Options) {
  const { owner, previousClose, drawings, snapshot, range, symbol, comparison } = picture
  const { bars, colors, averages } = snapshot
  const caption = pictureCaption(picture, options.all)
  if (!caption) throw Error('Choose all bars to export.')
  const [width, height] = frames[options.frame]
  const top = 96,
    bottom = 52
  const plotHeight = height - top - bottom
  const stage = owner.createElement('div')
  const ratio = Math.max(1, Math.min(2, owner.defaultView?.devicePixelRatio ?? 1))
  const scale = Math.max(0.57, Math.min(0.86, 1 / ratio))
  stage.style.cssText =
    'position:fixed;pointer-events:none;left:-5000px;top:0;visibility:hidden;width:' +
    Math.floor(width * scale) +
    'px;height:' +
    Math.floor(plotHeight * scale) +
    'px;'
  stage.setAttribute('aria-hidden', 'true')
  owner.body.appendChild(stage)
  let plot: ReturnType<typeof createPlot> | undefined
  try {
    // Build a fresh plot from the frozen data. Never photograph the page or
    // reuse the chart canvas where private trade overlays might be present.
    plot = createPlot(
      stage,
      () => {},
      () => {},
    )
    plot.update({
      ...snapshot,
      averages: options.formulas ? averages : { ...averages, formula: null },
      matched: options.compare ? snapshot.matched : new Map(),
    })
    plot.draw(
      options.shapes ? pictureShapes(drawings) : [],
      null,
      previousClose,
      bars,
      undefined,
      [],
      snapshot.zero,
    )
    if (!options.all && range) plot.chart.timeScale().setVisibleLogicalRange(range)
    else plot.chart.timeScale().fitContent()
    const image = plot.chart.takeScreenshot(true, false)
    if (!image.width || !image.height) throw Error()
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error()
    ctx.fillStyle = colors.background
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, top, width, plotHeight)
    ctx.fillStyle = colors.divider
    ctx.fillRect(0, top - 1, width, 1)
    ctx.fillRect(0, height - bottom, width, 1)
    ctx.font = 'bold 32px system-ui'
    ctx.fillStyle = '#f2f5f8'
    ctx.fillText(
      symbol + (options.compare && comparison ? '  vs  ' + comparison : ''),
      26,
      42,
      width / 2 - 46,
    )
    ctx.font = '600 21px system-ui'
    ctx.textAlign = 'right'
    ctx.fillStyle = '#bdd7f1'
    ctx.fillText(caption.label, width - 26, 40, width / 2 - 32)
    ctx.fillStyle = '#b8c5d2'
    ctx.font = '20px system-ui'
    ctx.fillText(caption.dates, width - 26, 75, width * 0.56 - 26)
    ctx.textAlign = 'left'
    ctx.fillText(caption.detail, 26, 75, width * 0.44 - 46)
    ctx.fillStyle = '#e5ecf4'
    ctx.font = 'bold 20px system-ui'
    ctx.fillText('ORBIT', 26, height - 19)
    const { prefs } = snapshot
    const selected = axisState(prefs, averages)
    const left = selected?.paused ? undefined : selected
    const legend = [
      ...(left ? ['Left · ' + left.short] : []),
      ...(prefs.ema && left?.id !== 'ema' ? ['EMA ' + prefs.emaPeriod] : []),
      ...(prefs.sma && left?.id !== 'sma' ? ['SMA ' + prefs.smaPeriod] : []),
      ...(prefs.vwap && snapshot.intraday && left?.id !== 'vwap' ? ['VWAP'] : []),
      ...(prefs.tracks ?? [])
        .filter((t, i) => !t.hidden && left?.id !== 'average-' + i)
        .map((t) => t.method.toUpperCase() + ' ' + t.period),
      ...averages.indicators
        .filter((i) => i.id !== left?.id)
        .map((i) => studies[i.id].short + ' ' + i.period),
      ...(prefs.macd && left?.id !== 'macd'
        ? ['MACD ' + [prefs.macdFast, prefs.macdSlow, prefs.macdSignal].join('/')]
        : []),
      ...(options.formulas ? ['Custom study'] : []),
    ]
    ctx.font = '17px system-ui'
    ctx.fillStyle = '#b8c5d2'
    const visible = [...legend]
    const summary = () =>
      [
        ...visible,
        ...(visible.length < legend.length ? ['+' + (legend.length - visible.length)] : []),
      ].join('   ·   ')
    while (visible.length && ctx.measureText(summary()).width > width - 508) visible.pop()
    ctx.fillText(summary(), 130, height - 19)
    ctx.textAlign = 'right'
    ctx.font = '18px system-ui'
    ctx.fillStyle = '#aab9c9'
    ctx.fillText('Lightweight Charts™ by TradingView', width - 26, height - 19)
  } finally {
    try {
      plot?.dispose()
    } finally {
      stage.remove()
    }
  }
}

export function ChartPicture({ picture, close }: { picture: Picture; close: () => void }) {
  const [options, set] = useState<Options>(() => ({
    frame: 'Landscape',
    all: !pictureCaption(picture, false),
    shapes: false,
    formulas: false,
    compare: false,
  }))
  const [error, fail] = useState('')
  const [working, busy] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const caption = pictureCaption(picture, options.all)
  const { owner, snapshot } = picture
  const patch = (v: Partial<Options>) => set((o) => ({ ...o, ...v }))
  useLayoutEffect(() => {
    try {
      paint(canvas.current!, picture, options)
      fail('')
    } catch {
      fail('Chart unavailable. Try all bars or close this preview and reload the chart.')
    }
  }, [picture, options])
  function download() {
    if (error || !caption || working || !canvas.current) return
    busy(true)
    const node = canvas.current
    try {
      node.toBlob((blob) => {
        if (!node.isConnected) return
        busy(false)
        if (!blob || !owner.defaultView) return fail('Image unavailable in this browser.')
        const link = owner.createElement('a')
        const url = URL.createObjectURL(blob)
        link.href = url
        link.download = caption.name
        link.hidden = true
        owner.body.appendChild(link)
        try {
          link.click()
        } finally {
          link.remove()
          setTimeout(() => URL.revokeObjectURL(url), 30000)
        }
      }, 'image/png')
    } catch {
      busy(false)
      fail('Image unavailable in this browser.')
    }
  }
  return (
    <Dialog wide owner={owner} title={'Export ' + picture.symbol + ' chart'} close={close}>
      <div className="ct-picture modal-body">
        <div className="ct-picture-selects">
          <label>
            Image size
            <select
              data-focus
              value={options.frame}
              disabled={working}
              onChange={(e) => patch({ frame: e.target.value as Frame })}
            >
              {Object.entries(frames).map(([name, size]) => (
                <option key={name} value={name}>
                  {name} · {size.join(' × ')}
                </option>
              ))}
            </select>
          </label>
          <label>
            Range
            <select
              value={options.all ? 'all' : 'visible'}
              disabled={working}
              onChange={(e) => patch({ all: e.target.value === 'all' })}
            >
              <option value="visible" disabled={!pictureCaption(picture, false)}>
                Visible bars
              </option>
              <option value="all">All loaded bars</option>
            </select>
          </label>
        </div>
        <canvas
          ref={canvas}
          className="ct-picture-preview"
          hidden={!!error}
          aria-label={'Preview of ' + picture.symbol + ' chart'}
          role="img"
        />
        {error && <p role="alert">{error}</p>}
        <div className="ct-picture-fields">
          {pictureShapes(picture.drawings).length > 0 && (
            <label>
              <input
                type="checkbox"
                disabled={working}
                checked={options.shapes}
                onChange={(e) => patch({ shapes: e.target.checked })}
              />
              Drawing shapes
            </label>
          )}
          {snapshot.averages.formula && (
            <label>
              <input
                type="checkbox"
                disabled={working}
                checked={options.formulas}
                onChange={(e) => patch({ formulas: e.target.checked })}
              />
              Custom study plots
            </label>
          )}
          {picture.comparison && (
            <label>
              <input
                type="checkbox"
                disabled={working}
                checked={options.compare}
                onChange={(e) => patch({ compare: e.target.checked })}
              />
              Compare {picture.comparison}
            </label>
          )}
        </div>
        <p>
          Review the image before sharing it. Orders, positions, alerts and text notes are excluded. The
          PNG is created on this device.
        </p>
        <div className="actions">
          <span>
            {caption?.label} · {caption?.count} bars
          </span>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button
            type="button"
            className="action"
            onClick={download}
            disabled={!caption || !!error || working}
          >
            <Download size={15} />
            Save PNG
          </button>
        </div>
      </div>
    </Dialog>
  )
}
