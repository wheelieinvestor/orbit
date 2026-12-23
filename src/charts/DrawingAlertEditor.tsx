import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { alertValue, validThreshold } from '../journal/state.ts'
import { time } from '../lib/format.ts'
import type { Controls } from './ChartControls.tsx'
import { drawingPlan, priorCrossings, type Crossing } from './drawingAlerts.ts'
import { maxWatches } from './useDrawingAlerts.ts'
import { drawingLabel } from './settings.ts'
import { formatTime, isIntraday } from './studies.ts'

const conditions = { either: 'Crosses', above: 'Crosses above', below: 'Crosses below' }

export function WatchList({ controls: p }: { controls: Controls }) {
  const { watches, cancel } = p.drawingAlerts
  if (!watches.length) return null
  return (
    <>
      <div className="ct-chart-title">
        Drawing alerts · {watches.length}/{maxWatches}
      </div>
      {watches.map((watch) => (
        <div className="ct-shelf-item ct-line-watch" key={watch.id}>
          <div className="ct-shelf-pick">
            <b>
              {watch.target} · #{p.drawings.findIndex((m) => m.drawingId === watch.drawingId) + 1}
            </b>
            <small>
              {watch.last
                ? conditions[watch.direction] + ' ' + alertValue(watch.last.level)
                : 'Waiting for fresh trades'}{' '}
              · ends {time(watch.expires)} ET
            </small>
          </div>
          <div className="ct-kit-row">
            <button
              type="button"
              onClick={() => cancel(watch.id)}
              aria-label={'Stop ' + watch.target + ' alert'}
            >
              Stop
            </button>
          </div>
        </div>
      ))}
    </>
  )
}

export function DrawingAlertEditor({
  controls: p,
  index,
  changed,
  initialLine = 0,
  close,
}: {
  controls: Controls
  index: number
  changed: boolean
  initialLine?: number
  close: () => void
}) {
  const { drawingAlerts: alerts, bars } = p
  const item = p.drawings[index]
  const [line, choose] = useState(initialLine)
  const [direction, setDirection] = useState<Crossing>('either')
  const [minutes, setMinutes] = useState(60)
  const [note, setNote] = useState('')
  const [sound, setSound] = useState(false)
  const [message, say] = useState('')
  const [showHistory, review] = useState(false)
  const preview = useRef<HTMLParagraphElement>(null)
  useLayoutEffect(() => {
    if (showHistory) preview.current?.scrollIntoView({ block: 'nearest' })
  }, [showHistory, line, direction])
  const plan = useMemo(() => drawingPlan(item, bars), [item, bars])
  const past = useMemo(
    () => (showHistory && plan ? priorCrossings(plan, bars, line, direction) : null),
    [showHistory, plan, bars, line, direction],
  )
  if (
    ![
      'price',
      'horizontal',
      'trend',
      'ray',
      'channel',
      'fib',
      'extension',
      'regression',
      'pitchfork',
    ].includes(item.type)
  )
    return null
  const targets = plan?.at(bars.length - 1) ?? []
  const selected = targets[line]
  const unavailable =
    alerts.blocked ||
    (changed
      ? 'Apply your drawing edits before reviewing a crossing.'
      : item.hidden
        ? 'Show this drawing to monitor its line.'
        : !plan
          ? item.type === 'ray' && item.from.time > item.to.time
            ? 'Choose a ray that points right.'
            : 'Load all original anchor bars first.'
          : plan.end !== Infinity
            ? 'Select Extend right and apply changes to monitor future bars.'
            : item.type === 'regression' && plan.start === bars.length - 1
              ? 'Choose a completed final regression anchor.'
              : '')
  const watch = alerts.watches.find((w) => w.drawingId === item.drawingId && w.line === line)
  const usable = selected && validThreshold(selected.price)
  const label = usable ? alertValue(selected.price) : 'Unavailable'
  const tick = alerts.live ? alerts.sample() : null
  return (
    <>
      <div className="ct-chart-title">Drawing alert · {unavailable ? 'Unavailable' : label}</div>
      {unavailable ? (
        <p className="ct-chart-fineprint">{unavailable}</p>
      ) : (
        <>
          {targets.length > 1 && (
            <label className="ct-kit-row">
              Line
              <select
                aria-label="Drawing alert line"
                value={line}
                onChange={(e) => {
                  choose(Number(e.target.value))
                  say('')
                }}
              >
                {targets.map((t, i) => (
                  <option key={t.label} value={i}>
                    {t.label.split(' · ').at(-1)} ·{' '}
                    {validThreshold(t.price) ? alertValue(t.price) : 'Unavailable'}
                  </option>
                ))}
              </select>
            </label>
          )}
          {watch ? (
            <>
              <p className="ct-chart-fineprint">
                {conditions[watch.direction]} · ends {time(watch.expires)} ET
              </p>
              <button type="button" onClick={() => alerts.cancel(watch.id)}>
                Stop this drawing alert
              </button>
            </>
          ) : (
            <>
              <label className="ct-kit-row">
                Last trade
                <select
                  aria-label="Drawing crossing"
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as Crossing)}
                >
                  {Object.entries(conditions).map(([value, name]) => (
                    <option key={value} value={value}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              {alerts.live ? (
                <>
                  <label className="ct-kit-row">
                    Expires in
                    <select
                      aria-label="Drawing alert duration"
                      value={minutes}
                      onChange={(e) => setMinutes(Number(e.target.value))}
                    >
                      <option value={15}>15 minutes</option>
                      <option value={60}>1 hour</option>
                      <option value={240}>4 hours</option>
                    </select>
                  </label>
                  <label className="ct-kit-row">
                    Note
                    <input
                      aria-label="Drawing alert note"
                      maxLength={64}
                      autoComplete="off"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="Optional · stays in this session"
                    />
                  </label>
                  <div className="ct-kit-row">
                    <label className="ct-checkbox">
                      <input
                        type="checkbox"
                        checked={sound}
                        onChange={(e) => setSound(e.target.checked)}
                      />
                      Chime
                    </label>
                    <button type="button" onClick={alerts.previewSound}>
                      Preview sound
                    </button>
                  </div>
                  <p className="ct-chart-fineprint">
                    One crossing from sampled trades while this chart is open and visible. Anchor edits
                    restart observation. Switching charts or ending the session stops the alert.
                  </p>
                  {!tick && (
                    <p className="ct-kit-notice">Waiting for a fresh trade in the latest chart bar.</p>
                  )}
                  {message && (
                    <p role="alert" className="ct-kit-error">
                      {message}
                    </p>
                  )}
                  <button
                    type="button"
                    className="ct-primary"
                    disabled={
                      !usable ||
                      !tick ||
                      (!!note && !drawingLabel(note)) ||
                      alerts.watches.length >= maxWatches
                    }
                    onClick={() => {
                      const problem = alerts.arm(index, line, direction, minutes, note, sound)
                      if (problem) say(problem)
                      else close()
                    }}
                  >
                    Create drawing alert
                  </button>
                </>
              ) : (
                <p className="ct-chart-fineprint">
                  Frozen demo · Explore prior closes here. Alerts use simulated prices.
                </p>
              )}
              <button type="button" aria-expanded={showHistory} onClick={() => review(!showHistory)}>
                {showHistory ? 'Hide prior crossings' : 'Check prior crossings'}
              </button>
              {past && (
                <p className="ct-kit-notice" role="status" ref={preview}>
                  {past.observations
                    ? past.count +
                      (past.count === 1 ? ' crossing across ' : ' crossings across ') +
                      past.observations +
                      (past.observations === 1 ? ' close pair.' : ' close pairs.')
                    : 'No completed close pairs after these anchors.'}
                  {past.latest &&
                    ' Latest ' +
                      past.latest.direction +
                      ' ' +
                      alertValue(past.latest.level) +
                      ' at ' +
                      formatTime(past.latest.time, isIntraday(p.interval)) +
                      ' (close ' +
                      alertValue(past.latest.price) +
                      ').'}{' '}
                  Historical preview only. Latest bar excluded.
                </p>
              )}
            </>
          )}
        </>
      )}
    </>
  )
}
