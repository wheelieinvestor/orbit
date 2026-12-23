import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import type { Interval } from '../../shared/model.ts'
import { intervals } from '../../shared/symbols.ts'
import { Dialog } from '../components/Core.tsx'
import { MarketList } from '../desktop/MarketList.tsx'
import { useFormulas } from './formulas.ts'
import { initial } from './backtest.ts'
import { maxLength, study } from './script.ts'
import { scan } from './scan.ts'
import { quoteOutputs, type QuoteCell, type QuoteChoice } from './quoteCells.ts'
import { studyHistory } from './history.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import './formula.css'

const samples = [
  {
    id: 'relative-volume',
    name: 'Relative volume',
    code: 'plot rvol = volume / Average(volume, 20)[1];',
  },
  { id: 'rsi-14', name: 'RSI (14)', code: 'plot strength = RSI(14);' },
  { id: 'change-5', name: 'Five-bar change (%)', code: 'plot gain = 100 * (close / close[5] - 1);' },
  {
    id: 'high-20',
    name: 'Distance from 20-bar high (%)',
    code: 'plot offHigh = 100 * (close / Highest(high, 20) - 1);',
  },
  { id: 'true-range', name: 'Average true range', code: 'plot volatility = ATR(14);' },
  {
    id: 'colored-change',
    name: 'Change with color rules',
    code: 'plot move = close - close[1];\nmove.AssignValueColor(if move >= 0 then Color.LIGHT_GREEN else Color.LIGHT_RED);\nAssignBackgroundColor(if move >= 0 then CreateColor(8,47,28) else CreateColor(53,13,17));',
  },
  {
    id: 'labeled-average',
    name: 'Trend label with four decimals',
    code: 'def base = Average(close, 10);\nAddLabel(yes, Concat(if close >= base then "At/above " else "Below ", AsText(base, "%1$.4f")), Color.WHITE);\nAssignBackgroundColor(if close >= base then Color.DARK_GREEN else Color.DARK_RED);',
  },
]
type Result = {
  label: string
  textOutput: boolean
  values: Map<string, QuoteCell | null>
  times: number[]
  status: string
  interval: Interval
}
type Config = { code: string; index: number; interval: Interval }
function outputs(code: string, interval: Interval) {
  try {
    const result = study(code, [], interval)
    const names = quoteOutputs(result)
    return {
      names,
      plots: result.plots.length,
      error: names.length ? '' : 'Add a plot or AddLabel before calculating this column.',
    }
  } catch (e) {
    return { names: [], plots: 0, error: e instanceof Error ? e.message : 'Check the formula.' }
  }
}
export function FormulaQuotes(props: ComponentProps<typeof MarketList>) {
  const { source } = props
  const [symbols, open] = useState<string[] | null>(null)
  const [{ code, interval, index }, set] = useState<Config>({
    code: samples[0].code,
    interval: '1d',
    index: 0,
  })
  const [result, show] = useState<Result | null>(null)
  const [running, start] = useState(false)
  const { formulas } = useFormulas(source)
  const options = [...formulas, ...samples]
  const [title, rename] = useState('')
  const [digits, format] = useState('')
  const { names, plots, error: parseError } = useMemo(() => outputs(code, interval), [code, interval])
  const textOutput = !!names[index] && index >= plots
  const error =
    parseError || (/[\p{Cc}\p{Cf}]/u.test(title) ? 'Use visible characters in the column heading.' : '')
  const current = useRef<AbortController | null>(null)
  useEffect(() => {
    const cancel = () => {
      if (document.hidden) current.current?.abort()
    }
    const leave = () => {
      current.current?.abort()
      current.current = null
      show(null)
      open(null)
      start(false)
      set({ code: samples[0].code, interval: '1d', index: 0 })
      rename('')
      format('')
    }
    document.addEventListener('visibilitychange', cancel)
    window.addEventListener('pagehide', leave)
    window.addEventListener('aries:disconnect', leave)
    return () => {
      current.current?.abort()
      current.current = null
      document.removeEventListener('visibilitychange', cancel)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('aries:disconnect', leave)
    }
  }, [])
  async function calculate() {
    if (document.hidden || current.current || !symbols?.length || !names[index] || error) return
    const task = new AbortController()
    current.current = task
    const label = title.trim() || (textOutput ? 'Label' : names[index])
    const quote: QuoteChoice = textOutput
      ? { kind: 'label' }
      : { kind: 'plot', index, digits: digits === '' ? undefined : Number(digits) }
    open(null)
    start(true)
    const values = new Map<string, QuoteCell | null>()
    const times: number[] = []
    function publish(status: string) {
      if (current.current === task)
        show({ values: new Map(values), interval, label, textOutput, times: times.slice(), status })
    }
    publish('Calculating…')
    try {
      await scan(
        symbols,
        { code, settings: initial, quote },
        task.signal,
        (s, signal) => studyHistory(source, s, interval, signal),
        (row) => {
          values.set(row.symbol, row.cell ?? null)
          const bar = row.bars.at(-1)
          if (bar) times.push(bar.time)
          publish('Calculating ' + values.size + ' of ' + symbols!.length + '…')
        },
        source !== 'demo',
        index,
        interval,
      )
      publish(
        [...values.values()].filter((v) => v !== null).length + ' of ' + values.size + ' available',
      )
    } catch (e) {
      publish(
        task.signal.aborted
          ? 'Stopped · Partial snapshot'
          : e instanceof Error
            ? e.message
            : 'Scan interrupted.',
      )
    } finally {
      if (current.current === task) {
        current.current = null
        start(false)
      }
    }
  }
  function stamps(r: Result) {
    if (!r.times.length) return ''
    const stamp = (value: number) => formatTime(value, isIntraday(r.interval))
    const first = stamp(Math.min(...r.times)),
      last = stamp(Math.max(...r.times))
    return first === last ? last : first + ' – ' + last
  }
  return (
    <div className="fl-quotes">
      {result && (
        <div className="fl-status" role="status">
          <b>
            {result.label} · {result.interval}
          </b>
          <span className="fl-count">{result.status}</span>
          <span className="fl-time">
            {result.times.length > 0 && <>Snapshot · {stamps(result)} </>}
            <span className="fl-kind">
              {result.textOutput ? '· Text sort · Labels excluded from export' : '· Numeric sort'}
            </span>
          </span>
          {running ? (
            <button onClick={() => current.current?.abort()}>Stop calculation</button>
          ) : (
            <button onClick={() => show(null)}>Remove column</button>
          )}
        </div>
      )}
      <MarketList
        {...props}
        customQuote={result ?? undefined}
        onOpenFormula={running ? undefined : open}
      />
      {symbols && (
        <Dialog title="Custom quote" close={() => open(null)}>
          <div className="fl-panel fl-quote-edit">
            <p>
              Calculate one column for {symbols.length} visible{' '}
              {symbols.length === 1 ? 'symbol' : 'symbols'} using the last completed regular-hours bar.
            </p>
            <label>
              Study
              <select
                aria-label="Quote study"
                value={options.find((f) => f.code === code)?.id ?? ''}
                onChange={(e) => {
                  const study = options.find((f) => f.id === e.target.value)
                  if (study) {
                    set({ code: study.code, index: 0, interval })
                    rename('')
                    format('')
                  }
                }}
              >
                <option disabled value="">
                  Custom formula
                </option>
                {formulas.length > 0 && (
                  <optgroup label="My formulas">
                    {formulas.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.favorite ? '★ ' : ''}
                        {item.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Built-in">
                  {samples.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
            <textarea
              aria-label="Quote formula"
              value={code}
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              maxLength={maxLength}
              onChange={(e) => set({ code: e.target.value, index: 0, interval })}
            />
            <div className="fl-row">
              <label>
                Column
                <select
                  aria-label="Formula output"
                  value={index}
                  onChange={(e) => set({ code, index: +e.target.value, interval })}
                >
                  {names.map((name, i) => (
                    <option key={name} value={i}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Interval
                <select
                  aria-label="Quote formula interval"
                  value={interval}
                  onChange={(e) => set({ code, index, interval: e.target.value as Interval })}
                >
                  {intervals.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              {!textOutput && (
                <label>
                  Decimals
                  <select
                    aria-label="Quote decimals"
                    value={digits}
                    onChange={(e) => format(e.target.value)}
                  >
                    <option value="">Auto</option>
                    {Array.from({ length: 9 }, (_, n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <label>
              Heading
              <input
                aria-label="Quote heading"
                type="text"
                value={title}
                maxLength={24}
                autoComplete="off"
                placeholder={textOutput ? 'Label' : (names[index] ?? 'Optional')}
                onChange={(e) => rename(e.target.value)}
              />
            </label>
            <p>
              {textOutput
                ? 'The first visible label sorts as text and stays out of spreadsheet exports.'
                : 'Sort and export use the original number. Decimals affect the display only.'}{' '}
              Colors adjust for contrast.
            </p>
            {error && <div role="alert">{error}</div>}
            <p>
              {source !== 'demo' ? 'One paced request per uncached symbol.' : 'Simulated bars.'} A dash
              means no result. Run again to refresh.
            </p>
            <button
              className="fl-primary"
              disabled={!!error || !names[index] || !symbols.length || running}
              onClick={calculate}
            >
              Calculate column
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
