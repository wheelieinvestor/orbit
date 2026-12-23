import { useMemo } from 'react'
import { Check, Plus } from 'lucide-react'
import type { Bar } from '../../shared/model.ts'
import { Dialog } from '../components/Core.tsx'
import { type Selection, studies, lower } from './indicators.ts'
import { describeBars, addDescribedStudies, descriptions } from './describe.ts'
import { formatTime, priceDigits } from './studies.ts'
import { relativeLabel } from './chartModes.ts'

export default function ChartDescriber({
  owner,
  symbol,
  bars,
  interval,
  intraday,
  active,
  apply,
  close,
  replay,
  error,
  classic,
}: {
  owner: Document
  symbol: string
  interval: string
  intraday: boolean
  bars: Bar[]
  active: Selection[]
  apply: (studies: Selection[]) => void
  close: () => void
  replay: boolean
  error?: string | null
  classic?: boolean
}) {
  const { series, events } = useMemo(() => describeBars(bars, active), [bars, active])
  const n = bars.length
  const latest = bars[n - 1]
  const previous = bars[n - 2]
  const all = addDescribedStudies(
    active,
    series.map((s) => s.id),
  )
  const visible = series.every((s) => s.shown)
  const digits = priceDigits(latest?.close ?? 0)
  return (
    <Dialog owner={owner} title={symbol + ' · Chart Describer'} wide close={close}>
      <div
        className="ct-describer"
        data-classic={classic || undefined}
        onKeyDown={(e) => e.stopPropagation()}
      >
        {!n ? (
          <p role="status">{error || 'No bars available.'}</p>
        ) : (
          <>
            <div className="ct-describe-head">
              <div>
                <strong>{latest.close.toFixed(digits)}</strong>
                {previous && <span>{relativeLabel(latest.close, previous.close)} from prior bar</span>}
              </div>
              <div>
                <b>
                  {interval} · {n.toLocaleString('en-US')} {n === 1 ? 'bar' : 'bars'}
                </b>
                <span>
                  {replay ? 'Replay · ' : ''}
                  {formatTime(latest.time, intraday)}
                </span>
              </div>
            </div>
            {error && !replay && <p role="status">Update unavailable · showing previous bars</p>}
            <section>
              <h3>
                Recent activity{' '}
                <span>
                  Last {Math.min(n, 5)} {n === 1 ? 'bar' : 'bars'}
                </span>
              </h3>
              {events.length ? (
                <ul>
                  {events.map((event) => (
                    <li key={event.time + event.kind}>
                      <time>{formatTime(event.time, intraday)}</time>
                      <b>{event.label}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>
                  {series.every((s) => s.lines.every((line) => !Number.isFinite(line.values[n - 1])))
                    ? 'More bars are needed for these studies.'
                    : 'No new breakouts, RSI crossings or unusual range or volume readings.'}
                </p>
              )}
            </section>
            <section>
              <h3>
                Studies <span>Latest bar</span>
              </h3>
              {series.map((s) => {
                const next = addDescribedStudies(active, [s.id])
                const title =
                  studies[s.id].name + ' ' + s.period + (studies[s.id].factor ? ' × ' + s.factor : '')
                return (
                  <article key={s.id}>
                    <details>
                      <summary>{title}</summary>
                      <p>{descriptions[s.id]}</p>
                    </details>
                    <div>
                      {s.lines.map((line) => {
                        const value = line.values[n - 1]
                        return (
                          <span key={line.label}>
                            {s.lines.length > 1 && line.label + ' '}
                            <b style={{ color: s.stroke?.color ?? line.color.slice(0, 7) }}>
                              {Number.isFinite(value)
                                ? value.toFixed(lower(s.id) ? (s.id === 'atr' ? digits : 2) : digits) +
                                  (s.id === 'rvol' ? '×' : '')
                                : '—'}
                            </b>
                          </span>
                        )
                      })}
                    </div>
                    <button
                      type="button"
                      aria-label={(s.shown ? 'On chart · ' : 'Show on chart · ') + title}
                      disabled={!next || s.shown}
                      title={
                        next
                          ? title
                          : 'Remove another ' + (lower(s.id) ? 'lower study' : 'overlay') + ' first'
                      }
                      onClick={() => next && apply(next)}
                    >
                      {s.shown ? <Check size={14} /> : <Plus size={14} />}
                      {s.shown ? 'Added' : 'Show'}
                    </button>
                  </article>
                )
              })}
            </section>
            <footer>
              <p>
                Updated with this chart. The latest bar may still be forming. A dash means the loaded
                history cannot supply a value.
              </p>
              {!all && (
                <p role="status">
                  Adding all would exceed this chart’s study limit. Remove another lower study or overlay
                  first.
                </p>
              )}
              <button
                type="button"
                className="action"
                disabled={!all || visible}
                onClick={() => all && apply(all)}
              >
                {visible ? 'All studies on chart' : 'Add studies to chart'}
              </button>
            </footer>
          </>
        )}
      </div>
    </Dialog>
  )
}
