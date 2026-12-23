import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { LocateFixed, Minus, Plus, Maximize } from 'lucide-react'
import { chartColors } from '../charts/palette.ts'
import { createPlot } from '../charts/plot.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { styleNames } from '../charts/settings.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { compact, time } from '../lib/format.ts'
import { codeOf, type CompositeResult } from './model.ts'
import { PairStudies } from './PairStudies.tsx'
import { decimal, digits, overlays, preferences, readView, type SpreadView } from './view.ts'

type Toggle = 'sma' | 'ema' | 'bands' | 'macd' | 'volume' | 'rsi' | 'grids' | 'magnet'
export function SpreadPlot({ result, classic }: { result: CompositeResult; classic?: boolean }) {
  const [view, setView, failed] = useDeskValue('composite.view.v1', readView)
  const [inspected, setTime] = useState<number | null>(null)
  const [studies, edit] = useState(false)
  const [pairs, showPairs] = useState(false)
  const pairButton = useRef<HTMLButtonElement>(null)
  const host = useRef<HTMLDivElement>(null)
  const plot = useRef<ReturnType<typeof createPlot> | null>(null)
  const { bars, recipe: item, rows } = result
  const colors = chartColors(classic)
  const precision = digits(rows)
  const intraday = isIntraday(item.interval)
  const key = codeOf(item)
  const index = useMemo(() => new Map(bars.map((bar, i) => [bar.time, i])), [bars])
  const i = inspected !== null && index.has(inspected) ? index.get(inspected)! : bars.length - 1
  const bar = bars[i]
  const prefs = useMemo(() => preferences(view), [view])
  const averages = useMemo(() => overlays(bars, prefs), [bars, prefs])
  const withVolume = useMemo(() => bars.some((b) => b.volume !== null && b.volume > 0), [bars])
  const latest = bars.at(-1)!
  const legend = averages.indicators.flatMap((group) => group.lines)
  const toggle = (name: Toggle, label: string, disabled = false) => (
    <button
      type="button"
      aria-pressed={!disabled && view[name]}
      disabled={disabled}
      onClick={() => setView((old) => ({ ...old, [name]: !old[name] }))}
    >
      {label}
    </button>
  )

  useLayoutEffect(() => {
    const panel = createPlot(host.current!, setTime, () => {})
    plot.current = panel
    return () => {
      panel.dispose()
      plot.current = null
    }
  }, [])
  useLayoutEffect(() => {
    plot.current?.update({
      bars,
      prefs,
      averages,
      sourceKey: key,
      bounds: null,
      zero: null,
      matched: new Map(),
      intraday,
      colors,
      compact: false,
      replaying: false,
      precision,
    })
  }, [bars, prefs, averages, key, intraday, colors, precision])

  function inspect(e: KeyboardEvent) {
    const panel = plot.current
    if (!panel) return
    const step = e.shiftKey ? 10 : 1
    const to =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? bars.length - 1
          : e.key === 'ArrowLeft'
            ? i - step
            : e.key === 'ArrowRight'
              ? i + step
              : null
    if (to === null) return
    e.preventDefault()
    e.stopPropagation()
    const n = Math.max(0, Math.min(bars.length - 1, to))
    panel.inspectBar(bars[n], n)
  }
  const move = i > 0 ? bar.close - bars[i - 1].close : null
  const clock = formatTime(bar.time, intraday)
  return (
    <>
      <div className="cx-toolbar">
        <select
          aria-label="Composite chart style"
          value={view.style}
          onChange={(e) => setView({ ...view, style: e.target.value as SpreadView['style'] })}
        >
          {Object.entries(styleNames).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <button type="button" aria-expanded={studies} onClick={() => edit(!studies)}>
          Studies &amp; display
        </button>
        <button ref={pairButton} type="button" aria-expanded={pairs} onClick={() => showPairs(!pairs)}>
          Pair studies
        </button>
        <div className="cx-zoom">
          <button type="button" aria-label="Zoom composite out" onClick={() => plot.current?.zoom(1.3)}>
            <Minus size={14} />
          </button>
          <button type="button" aria-label="Zoom composite in" onClick={() => plot.current?.zoom(0.75)}>
            <Plus size={14} />
          </button>
          <button type="button" aria-label="Fit all shared bars" onClick={() => plot.current?.fit()}>
            <Maximize size={14} />
          </button>
          <button
            type="button"
            aria-label="Recent shared bars"
            onClick={() => {
              plot.current?.reset()
              plot.current?.inspectBar(undefined)
            }}
          >
            <LocateFixed size={14} />
          </button>
        </div>
      </div>
      {studies && (
        <div className="cx-studies" role="group" aria-label="Composite studies and display">
          {(['ema', 'sma'] as const).map((type) => {
            const field = type === 'ema' ? 'emaPeriod' : 'smaPeriod'
            return (
              <span key={type}>
                {toggle(type, type.toUpperCase())}
                <select
                  aria-label={type.toUpperCase() + ' period'}
                  value={view[field]}
                  onChange={(e) => setView({ ...view, [field]: Number(e.target.value), [type]: true })}
                >
                  {[...new Set([5, 9, 10, 12, 14, 20, 21, 26, 30, 50, 100, 200, view[field]])]
                    .sort((a, b) => a - b)
                    .map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                </select>
              </span>
            )
          })}
          {toggle('bands', 'Bollinger 20, 2')}
          {toggle('rsi', 'RSI 14')}
          {toggle('macd', 'MACD 12, 26, 9')}
          {toggle('volume', 'Volume', !withVolume)}
          {toggle('grids', 'Grid')}
          {toggle('magnet', 'Snap to close')}
        </div>
      )}
      {failed && <p role="status">Display changes are temporary. Storage is unavailable.</p>}
      {pairs && (
        <PairStudies
          result={result}
          close={() => {
            showPairs(false)
            const button = pairButton.current
            if (button?.getClientRects().length) button.focus()
            else button?.closest('.composite')?.querySelector<HTMLButtonElement>('.cx-toggle')?.focus()
          }}
        />
      )}
      <div className="cx-chart-body">
        <div className="cx-series">
          <div className="cx-ohlc" role="group" aria-label="Composite OHLCV">
            <time>{clock}</time>
            <span>
              O <b>{decimal(bar.open, precision)}</b>
            </span>
            <span>
              H <b>{decimal(bar.high, precision)}</b>
            </span>
            <span>
              L <b>{decimal(bar.low, precision)}</b>
            </span>
            <span>
              C{' '}
              <b style={{ color: bar.close >= bar.open ? colors.up : colors.down }}>
                {decimal(bar.close, precision)}
              </b>
            </span>
            <span title={decimal(bar.volume, precision)}>
              V <b>{compact(bar.volume)}</b>
            </span>
            {view.style === 'heikin' && <span>Raw spread values</span>}
          </div>
          {(view.ema || view.sma || view.macd || legend.length > 0) && (
            <div className="cx-legend">
              {view.ema && (
                <span style={{ color: colors.ema }}>
                  EMA {view.emaPeriod} · {decimal(averages.ema.get(bar.time), precision)}
                </span>
              )}
              {view.sma && (
                <span style={{ color: colors.sma }}>
                  SMA {view.smaPeriod} · {decimal(averages.sma.get(bar.time), precision)}
                </span>
              )}
              {legend.map((line, n) => (
                <span key={n} style={{ color: line.color }}>
                  {line.label} · {decimal(line.values[i], precision)}
                </span>
              ))}
              {averages.macd && (
                <>
                  <span style={{ color: colors.macd.value }}>
                    MACD · {decimal(averages.macd.get(bar.time)?.value, precision)}
                  </span>
                  <span style={{ color: colors.macd.signal }}>
                    Signal · {decimal(averages.macd.get(bar.time)?.signal, precision)}
                  </span>
                  <span>Diff · {decimal(averages.macd.get(bar.time)?.diff, precision)}</span>
                </>
              )}
            </div>
          )}
          <div
            className="cx-frame"
            role="group"
            tabIndex={0}
            aria-label={
              'Composite chart ' +
              item.text +
              ' · ' +
              clock +
              ' · close ' +
              decimal(bar.close, precision)
            }
            aria-keyshortcuts="ArrowLeft ArrowRight Home End"
            onKeyDown={inspect}
          >
            <div ref={host} className="cx-canvas" />
          </div>
          <div className="cx-caption">
            <span>
              {bars.length.toLocaleString('en-US')} shared bars · {item.interval} · {item.session}
            </span>
            <span>
              {formatTime(bars[0].time, intraday)} – {formatTime(latest.time, intraday)}
            </span>
          </div>
        </div>
        <aside aria-label="Component breakdown">
          <header>
            <strong>Spread at cursor</strong>
            <span>
              {i + 1} / {bars.length}
            </span>
          </header>
          <div className="cx-value">
            <b>{decimal(bar.close, precision)}</b>
            <span>
              {move !== null && move > 0 ? '+' : ''}
              {decimal(move, precision)} vs prior bar
            </span>
          </div>
          <table aria-label="Weighted closing prices">
            <thead>
              <tr>
                <th>Symbol</th>
                <th>Weight</th>
                <th>Close</th>
                <th>Weighted</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const source = row.bars.get(bar.time)!
                return (
                  <tr key={row.symbol}>
                    <th>{row.symbol}</th>
                    <td title={String(row.weight)}>{decimal(row.weight, 8)}</td>
                    <td>{decimal(source.close)}</td>
                    <td title={String(row.weight * source.close)}>
                      {decimal(row.weight * source.close, precision)}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <header>
            <strong>History coverage</strong>
            <span>{rows.length} components</span>
          </header>
          {rows.map((row) => (
            <div key={row.symbol} className="cx-coverage">
              <div>
                <strong>{row.symbol}</strong>
                <time>{formatTime(row.latest, intraday)}</time>
              </div>
              <div>
                <span>
                  {row.bars.size.toLocaleString('en-US')} bars
                  {row.ignored ? ' · ' + row.ignored + ' skipped' : ''}
                </span>
                <span>Read {time(row.asOf)} ET</span>
              </div>
            </div>
          ))}
          <div className="cx-help">
            <p>High and low are bounds. The legs may have reached their extremes at different times.</p>
            <p>
              Volume uses the smallest component volume divided by its absolute weight. A dash means
              volume is incomplete.
            </p>
            <p>
              Focus the chart and use ← or → to step through shared bars. Hold Shift to move ten at a
              time.
            </p>
          </div>
        </aside>
      </div>
    </>
  )
}
