import { useEffect, useId, useRef, useState } from 'react'
import { FileUp, RefreshCw } from 'lucide-react'
import { Dialog } from '../components/Core.tsx'
import { historyReader } from '../composite/history.ts'
import {
  atrReference,
  atrStep,
  historyBytes,
  historySchema,
  readReference,
  references,
  tickStep,
  validTickCount,
  type AtrReference,
  type HistorySource,
  type PriceKind,
  type PriceStep,
  type Reference,
} from './priceStep.ts'

const format = new Intl.NumberFormat('en-US', { maximumFractionDigits: 8 })
const number = (n: number) => format.format(n)
const names = {
  demo: 'Demo · simulated',
  aries: 'Aries',
  public: 'Public',
  local: 'Local CSV · unverified',
}
const choices = Object.keys(references) as Reference[]

function coverage(r: AtrReference) {
  return (
    names[r.source] +
    ' · ' +
    number(r.count) +
    '/' +
    number(r.expected) +
    ' ' +
    r.interval +
    ' bars · ' +
    r.first +
    ' to ' +
    r.last
  )
}

export function stepLabel(step: PriceStep) {
  return step.method === 'ticks'
    ? number(step.count) + ' price ticks × ' + number(step.size) + ' USD'
    : 'ATR × ' + number(step.factor) + ' · ' + coverage(step.reference)
}

interface Props {
  kind: PriceKind
  symbol: string
  day: string
  source: HistorySource
  active?: PriceStep
  target: number
  close: () => void
  apply: (step: PriceStep) => boolean
}

export function PriceStepDialog({ kind, symbol, day, source, active, target, close, apply }: Props) {
  const help = useId()
  const [mode, setMode] = useState<PriceStep['method']>(active?.method ?? 'atr')
  const ticks = active?.method === 'ticks' ? active : null
  const atr = active?.method === 'atr' ? active : null
  const [count, setCount] = useState(String(ticks?.count ?? 10))
  const [size, setSize] = useState(ticks ? String(ticks.size) : '')
  const [factor, setFactor] = useState(String(atr?.factor ?? 1))
  const [interval, choose] = useState<Reference>(
    atr?.reference.interval ?? (source === 'demo' ? '1h' : source !== 'local' ? '1m' : '1d'),
  )
  const [result, setResult] = useState<AtrReference | null>(atr?.reference ?? null)
  const [allowGaps, allow] = useState(false)
  const [error, report] = useState('')
  const [busy, loading] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const task = useRef<AbortController | null>(null)
  useEffect(() => () => task.current?.abort(), [])
  const isAtr = mode === 'atr'
  const calculation = isAtr ? (result ? atrStep(result, factor) : null) : tickStep(count, size)
  const gaps = isAtr && !!result && result.count < result.expected
  const validCount = validTickCount(count)
  const issue = typeof calculation === 'string' && (isAtr || size || !validCount) ? calculation : ''
  const description = issue ? help + ' ' + help + '-error' : help
  const next =
    calculation && typeof calculation !== 'string' && (!gaps || allowGaps) && !busy ? calculation : null
  const unit = kind === 'range' ? 'bar' : 'brick'

  function reset() {
    allow(false)
    setResult(null)
    report('')
  }
  async function load(file?: File) {
    if (task.current || !day || document.hidden) return
    const request = new AbortController()
    task.current = request
    reset()
    loading(true)
    try {
      if (source === 'local') {
        if (!file || file.size > historyBytes) throw Error('Use a reference CSV up to 4 MiB.')
        const body = await file.text()
        request.signal.throwIfAborted()
        setResult(atrReference(source, symbol, day, interval, readReference(body, symbol, interval)))
      } else {
        // One user-initiated read. No chart subscription, timer or retry.
        const reply = await historyReader(source)(symbol, interval, 'regular', request.signal)
        request.signal.throwIfAborted()
        if (reply?.source !== source) throw Error('History source mismatch. Check your data connection.')
        setResult(atrReference(source, symbol, day, interval, reply.data, reply.at))
      }
    } catch (e) {
      if (!request.signal.aborted)
        report(e instanceof Error ? e.message : 'Could not load reference bars.')
    } finally {
      if (!request.signal.aborted) loading(false)
      task.current = null
    }
  }

  return (
    <Dialog
      wide
      title={symbol + ' · ' + (kind === 'range' ? 'Range' : 'Renko') + ' price step'}
      close={close}
    >
      <form
        className="modal-body pc-step"
        onSubmit={(e) => {
          e.preventDefault()
          if (!next) return
          if (apply(next)) close()
          else report('The capture has changed. Reopen the price step settings.')
        }}
      >
        <div role="group" aria-label="Price step method" className="pc-step-method">
          <button
            type="button"
            data-focus={isAtr ? '' : undefined}
            disabled={busy}
            aria-pressed={isAtr}
            onClick={() => setMode('atr')}
          >
            Average true range
          </button>
          <button
            type="button"
            data-focus={!isAtr ? '' : undefined}
            disabled={busy}
            aria-pressed={!isAtr}
            onClick={() => setMode('ticks')}
          >
            Price ticks
          </button>
        </div>
        {isAtr ? (
          <>
            <div className="pc-step-fields">
              <label className="field">
                Reference bars
                <select
                  value={interval}
                  disabled={busy}
                  onChange={(e) => {
                    const choice = choices.find((item) => item === e.target.value)
                    if (choice) {
                      choose(choice)
                      reset()
                    }
                  }}
                >
                  {choices.map((item) => (
                    <option key={item} value={item} disabled={source === 'demo' && item === '1m'}>
                      {item} ·{' '}
                      {source === 'demo' && item === '1m'
                        ? 'No prior demo minutes'
                        : references[item] + ' days'}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                ATR multiplier
                <input
                  type="text"
                  inputMode="decimal"
                  value={factor}
                  maxLength={14}
                  aria-describedby={description}
                  aria-invalid={!!issue}
                  onChange={(e) => setFactor(e.target.value)}
                />
              </label>
            </div>
            <p id={help}>
              {day
                ? 'Excludes ' + day + ' ET and later.'
                : 'Wait for the first print to establish the capture date.'}{' '}
              Prior regular sessions set the step for one day of prints.
            </p>
            <div className="pc-step-load">
              {source === 'local' ? (
                <>
                  <input
                    type="file"
                    hidden
                    ref={input}
                    accept=".csv,text/csv"
                    aria-label="ATR reference CSV"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ''
                      if (file) void load(file)
                    }}
                  />
                  <button
                    type="button"
                    className="subtle"
                    disabled={busy || !day}
                    onClick={() => input.current?.click()}
                  >
                    <FileUp size={14} />
                    Import reference
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="subtle"
                  disabled={busy || !day}
                  onClick={() => void load()}
                >
                  <RefreshCw size={14} />
                  {busy ? 'Loading…' : 'Load history'}
                </button>
              )}
              {!result && <span>{names[source]}</span>}
            </div>
            {source === 'local' && (
              <details>
                <summary>Reference CSV guide</summary>
                Use one {symbol} bar per row, oldest first.{' '}
                {interval === '1d'
                  ? 'Enter trading dates as YYYY-MM-DD.'
                  : 'Use regular-session UTC start times such as 2026-12-16T14:30:00Z.'}{' '}
                Up to 50,000 rows and 4 MiB. Files stay in this tab.
                <code>{historySchema}</code>
                <code>
                  {symbol},{interval},{interval === '1d' ? '2026-12-16' : '2026-12-16T14:30:00Z'}
                  ,100,102,99,101
                </code>
              </details>
            )}
            {result && (
              <div className="pc-step-source" role="status">
                <strong>ATR {number(result.mean)} USD</strong>
                <span>{coverage(result)}</span>
                <span>Coverage counts bar starts. Partial candles can still affect ATR.</span>
              </div>
            )}
            {gaps && (
              <label className="pc-step-gaps">
                <input type="checkbox" checked={allowGaps} onChange={(e) => allow(e.target.checked)} />
                Use incomplete history. Gaps count from the previous observed close.
              </label>
            )}
            {error && (
              <p className="pc-step-error" role="alert">
                {error}
              </p>
            )}
          </>
        ) : (
          <>
            <div className="pc-step-fields">
              <label className="field">
                Price ticks
                <input
                  type="text"
                  inputMode="numeric"
                  value={count}
                  maxLength={6}
                  aria-describedby={description}
                  aria-invalid={!validCount}
                  onChange={(e) => setCount(e.target.value)}
                />
              </label>
              <label className="field">
                USD per price tick
                <input
                  type="text"
                  inputMode="decimal"
                  value={size}
                  maxLength={14}
                  placeholder="e.g. 0.01"
                  aria-describedby={description}
                  aria-invalid={validCount && !!issue}
                  onChange={(e) => setSize(e.target.value)}
                />
              </label>
            </div>
            <p id={help}>
              Use 5 to 1,000 price increments. Enter the increment for {symbol} yourself. The Ticks chart
              counts executions instead.
            </p>
          </>
        )}
        {issue && (
          <p id={help + '-error'} className="pc-step-error" role="alert">
            {issue}
          </p>
        )}
        <div className="pc-step-preview" role="status">
          <span>Current {number(target)} USD</span>
          <strong>{next ? number(next.target) + ' USD per ' + unit : 'Step pending'}</strong>
        </div>
        <div className="actions">
          <button type="button" className="subtle" onClick={close}>
            Cancel
          </button>
          <button className="action" disabled={!next}>
            Apply step
          </button>
        </div>
      </form>
    </Dialog>
  )
}
