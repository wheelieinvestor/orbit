import { useState } from 'react'
import { X } from 'lucide-react'
import type { Interval, Session } from '../../shared/model.ts'
import { compareColor, compareSymbol, type ComparisonPoint } from './comparison.ts'
import { formatTime } from './studies.ts'
import './comparison.css'

export function ComparisonEditor({
  symbol,
  selection,
  interval,
  session,
  onSelect,
  replaying,
}: {
  symbol: string
  selection: string
  interval: Interval
  session: Session
  onSelect: (symbol: string) => void
  replaying: boolean
}) {
  const [text, setText] = useState(selection)
  const [error, setError] = useState('')
  function submit(value: string) {
    const result = compareSymbol(value, symbol, interval, session)
    if (result.symbol) onSelect(result.symbol)
    else setError(result.error ?? 'Invalid ticker')
  }
  return (
    <div className="ct-benchmark-editor">
      <div className="ct-chart-title">Compare with {symbol}</div>
      {replaying ? (
        <p className="ct-chart-fineprint">Exit replay to change the comparison symbol.</p>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit(text)
            }}
          >
            <input
              value={text}
              aria-label="Comparison symbol"
              maxLength={15}
              autoComplete="off"
              spellCheck={false}
              placeholder="Ticker"
              onChange={(e) => {
                setError('')
                setText(e.target.value.toUpperCase())
              }}
            />
            <button type="submit">Compare</button>
          </form>
          <div className="ct-benchmark-picks">
            {['SPY', 'QQQ', 'IWM', 'DIA', 'GLD', 'TLT']
              .filter((s) => s !== symbol)
              .map((s) => (
                <button key={s} type="button" aria-pressed={s === selection} onClick={() => submit(s)}>
                  {s}
                </button>
              ))}
          </div>
          {error && <p role="alert">{error}</p>}
          <p className="ct-chart-fineprint">
            Both returns use the first shared close, or the chart’s 0% bar on a percentage scale. Only
            matching timestamps count.
          </p>
        </>
      )}
      {selection && (
        <button type="button" onClick={() => onSelect('')}>
          <X size={14} />
          Remove {selection}
        </button>
      )}
    </div>
  )
}

const percent = (v: number) => (v > 0 ? '+' : '') + v.toFixed(2) + '%'
export function ComparisonReadout({
  symbol,
  selection,
  points,
  anchorTime,
  error,
  time,
  intraday,
  clear,
}: {
  symbol: string
  selection: string
  points: Map<number, ComparisonPoint>
  anchorTime?: number
  time?: number
  intraday: boolean
  error?: string
  clear: () => void
}) {
  const point = time === undefined ? undefined : points.get(time)
  const anchor = anchorTime ?? points.keys().next().value
  const stamp = anchor === undefined ? '' : formatTime(anchor, intraday)
  return (
    <div
      className="ct-benchmark-readout"
      title={stamp ? 'Close returns since ' + stamp + ' · ' + points.size + ' matching bars' : error}
    >
      <button type="button" aria-label="Clear comparison" onClick={clear}>
        <X size={13} />
      </button>
      <span style={{ color: compareColor }}>
        ━ {selection} {point ? percent(point.benchmark) : '—'}
      </span>
      {error ? (
        <span>{error}</span>
      ) : point ? (
        <>
          <span>
            {symbol} {percent(point.primary)}
          </span>
          <span className="ct-benchmark-since">since {stamp}</span>
        </>
      ) : (
        <span>
          {points.size
            ? 'No match at this bar'
            : anchorTime !== undefined
              ? 'No matching close at the 0% bar'
              : 'No overlapping bars'}
        </span>
      )}
    </div>
  )
}
