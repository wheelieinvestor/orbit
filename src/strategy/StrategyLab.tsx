import { marketName } from '../../shared/model.ts'
import { LibraryDialog } from './LibraryDialog.tsx'
import { FunctionHelp } from './FunctionHelp.tsx'
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SquareCode } from 'lucide-react'
import type { Bar, Interval, Source } from '../../shared/model.ts'
import { intervals } from '../../shared/symbols.ts'
import { replayBars, replayReducer, speeds } from '../charts/replay.ts'
import { formatTime, isIntraday, prepareBars } from '../charts/studies.ts'
import { useBars } from '../lib/data.ts'
import { deviceStorage, ephemeral } from '../lib/deviceStorage.ts'
import { money, price, signed, tone, unitPrice } from '../lib/format.ts'
import { controls, initial, simulate, validateSettings, type Settings } from './backtest.ts'
import { examples, maxBars, maxLength, study } from './script.ts'
import { snippets, appendCommand, commentLines, type ScriptEdit } from './scriptEdits.ts'
import { tradeReport, type TradeReport } from './tradeReport.ts'
import { StrategyReport } from './StrategyReport.tsx'
import { completedStudyBars } from './sessionClock.ts'
import { StrategyChart } from './StrategyChart.tsx'
import type { Watchlist } from '../lib/store.ts'
import { StudyScan } from './StudyScan.tsx'
import { ConditionBuilder } from './ConditionBuilder.tsx'
import { presets, type Plan } from './conditions.ts'
import './strategy.css'

const StrategyPresets = lazy(() => import('./StrategyPresets.tsx'))

type Props = {
  startOnScan?: boolean
  symbol: string
  source: Source
  onSelect?: (symbol: string) => void
  universe?: string[]
  lists?: Watchlist[]
}
type Config = { code: string; settings: Settings }
const defaults: Config = { code: examples['EMA crossover'], settings: initial }
const keys = Object.keys(controls) as (keyof Settings)[]
function restore(key: string): Config {
  try {
    const stored = JSON.parse(deviceStorage().getItem(key) ?? 'null')
    if (
      typeof stored?.code === 'string' &&
      stored.code.length <= maxLength &&
      keys.every((k) => Number.isFinite(stored.settings?.[k]))
    ) {
      validateSettings(stored.settings)
      study(stored.code, [])
      return { code: stored.code, settings: stored.settings }
    }
  } catch {
    /* Storage is optional. */
  }
  return defaults
}

function Workspace({
  symbol,
  source,
  interval,
  config,
  editing,
  sample,
  csv,
}: Props & { config: Config; interval: Interval; editing: boolean; sample?: Bar[]; csv?: boolean }) {
  const [replay, send] = useReducer(replayReducer, null)
  const [snapshot, setSnapshot] = useState<TradeReport | null>(null)
  const query = useBars(source, symbol, interval, 'regular', !replay && !sample)
  const scope = [source, symbol, interval].join(':')
  const bars = useMemo(() => {
    if (replay) return replayBars(replay)
    if (sample) return sample
    if (query.error) return []
    const sorted = prepareBars(query.data?.data ?? [])
    return completedStudyBars(sorted, interval, query.data?.at ?? 0).slice(-maxBars)
  }, [query.data, query.error, replay, interval, sample])
  const report = useMemo(() => {
    if (!bars.length) return null
    try {
      return simulate(bars, config.code, config.settings, interval)
    } catch (error) {
      return error instanceof Error ? error.message : 'Cannot run this script.'
    }
  }, [config, bars, interval])
  useEffect(() => {
    if (!replay?.running) return
    const timer = setTimeout(
      () => send({ type: 'tick', snapshot: replay.snapshot }),
      1000 / replay.speed,
    )
    return () => clearTimeout(timer)
  }, [replay])
  const seek = (index: number) => {
    if (!replay) send({ type: 'start', scope, bars })
    send({ type: 'seek', count: index + 1 })
  }
  const stamp = (i: number) => formatTime(bars[i].time, isIntraday(interval))
  if (!report)
    return (
      <div role="status" className="sl-empty">
        {query.error?.message ??
          (query.isPending ? 'Loading history…' : 'No completed bars for this interval.')}
      </div>
    )
  if (typeof report === 'string')
    return (
      <div role="alert" className="sl-empty negative">
        {report}
      </div>
    )
  const short = report.series.side === 'short'
  const metrics = [
    ['Net P/L', money(report.net), report.net],
    ['Return', signed(report.returnPct, '%'), report.returnPct],
    ['Buy & hold', signed(report.holdPct, '%'), report.holdPct],
    ['Max drawdown', signed(report.drawdown, '%'), report.drawdown],
    ['Win rate', report.winRate === null ? '—' : price(report.winRate) + '%', 0],
    ['Closed trades', String(report.closed), 0],
  ] as const
  return (
    <section className="sl-report" aria-label="Simulation results">
      {snapshot && <StrategyReport data={snapshot} close={() => setSnapshot(null)} />}
      <div className="sl-metrics">
        {metrics.map(([key, value, n]) => (
          <div key={key}>
            <small>{key}</small>
            <b className={tone(n)}>{value}</b>
          </div>
        ))}
      </div>
      <div className="sl-bar sl-replay">
        <button
          disabled={bars.length < 2 && !replay}
          aria-pressed={!!replay}
          onClick={() => (replay ? send({ type: 'close' }) : send({ type: 'start', scope, bars }))}
        >
          <RotateCcw size={14} />
          {replay ? 'End replay' : 'Replay'}
        </button>
        {replay ? (
          <>
            <button
              aria-label="Previous bar"
              disabled={replay.count === 1}
              onClick={() => send({ type: 'step', by: -1 })}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              aria-label={replay.running ? 'Pause replay' : 'Play replay'}
              onClick={() => send({ type: 'toggle' })}
            >
              {replay.running ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <button
              aria-label="Next bar"
              disabled={replay.count === replay.snapshot.length}
              onClick={() => send({ type: 'step', by: 1 })}
            >
              <ChevronRight size={14} />
            </button>
            <select
              aria-label="Replay speed"
              value={replay.speed}
              onChange={(e) =>
                send({ type: 'speed', speed: Number(e.target.value) as typeof replay.speed })
              }
            >
              {speeds.map((s) => (
                <option value={s} key={s}>
                  {s}×
                </option>
              ))}
            </select>
            <span>
              {replay.count} / {replay.snapshot.length}
            </span>
            <input
              aria-label="Replay bar"
              type="range"
              min={1}
              max={replay.snapshot.length}
              value={replay.count}
              onChange={(e) => send({ type: 'seek', count: +e.target.value })}
            />
          </>
        ) : (
          <span>{bars.length} bars · Select a bar to replay from there</span>
        )}
        {editing && <strong>Showing last run</strong>}
      </div>
      {!!report.series.alerts?.length && (
        <details className="sl-alert-preview">
          <summary>
            Preview only. Save your formula, then create its alert in MarketWatch → Study alerts.
          </summary>
          {report.series.alerts.map((alert, i) => {
            const latest = alert.values.at(-1)
            return (
              <div key={i}>
                <span>{alert.text}</span>
                <b>{!Number.isFinite(latest) ? 'Warm-up' : latest ? 'True' : 'False'}</b>
              </div>
            )
          })}
        </details>
      )}
      <StrategyChart
        key={String(!!replay)}
        bars={bars}
        result={report}
        interval={interval}
        seek={seek}
      />
      <div className="sl-bar sl-blotter">
        <b>Simulated trades</b>
        {report.series.enter && (
          <span>
            {short ? 'Short' : 'Long'} ·{' '}
            {report.series.fixedShares
              ? report.series.fixedShares + ' shares'
              : config.settings.allocation + '%'}
          </span>
        )}
        <span>Equity {money(report.total)}</span>
        {report.pending && <strong>{report.pending} at next open</strong>}
        {report.skipped > 0 && <strong>{report.skipped} unaffordable</strong>}
        {report.series.enter && (
          <button
            onClick={() => {
              if (replay?.running) send({ type: 'pause' })
              setSnapshot(
                tradeReport(report, bars, config.settings, symbol, interval, csv ? 'CSV' : source),
              )
            }}
          >
            Strategy report
          </button>
        )}
      </div>
      <div className="sl-scroll">
        {report.trades.length ? (
          <table aria-label="Simulated fills">
            <thead>
              <tr>
                {[
                  'Entry',
                  short ? 'Short' : 'Buy',
                  'Shares',
                  'Exit',
                  short ? 'Cover' : 'Sell',
                  'Net P/L',
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.trades
                .slice()
                .reverse()
                .map((t) => (
                  <tr key={t.entry}>
                    <td>
                      <button title="Replay from entry" onClick={() => seek(t.entry)}>
                        {stamp(t.entry)}
                      </button>
                    </td>
                    <td>{unitPrice(t.entryPrice)}</td>
                    <td>{t.quantity}</td>
                    <td>
                      {t.exit !== undefined ? (
                        <button title="Replay from exit" onClick={() => seek(t.exit!)}>
                          {stamp(t.exit)}
                        </button>
                      ) : (
                        <strong>Open</strong>
                      )}
                    </td>
                    <td>{unitPrice(short ? t.buy : t.sell)}</td>
                    <td className={tone(t.pnl)}>{money(t.pnl)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        ) : (
          <p>
            {report.series.enter
              ? 'No entries filled through this bar.'
              : 'Study only. Add entry and exit signals or paired AddOrder calls to simulate trades.'}
          </p>
        )}
      </div>
    </section>
  )
}

function Editor({ source, symbol, universe = [], lists = [], startOnScan = false }: Props) {
  const [scanning, scan] = useState(startOnScan)
  const [sample, inspect] = useState<{ bars: Bar[]; symbol: string; csv: boolean } | null>(null)
  const key = 'current.strategy.v1.' + source
  const [applied, run] = useState(() => restore(key))
  const [code, edit] = useState(applied.code)
  const [settings, configure] = useState(applied.settings)
  const [period, setPeriod] = useState<Interval>('1d')
  const [custom, saveCustom] = useState<string | null>(null)
  const [library, openLibrary] = useState(false)
  const [help, openHelp] = useState<null | { query: string; start: number; end: number }>(null)
  const [picker, openPicker] = useState(false)
  const returnToScript = useRef(false)
  const [builder, showBuilder] = useState(false)
  const [plan, setPlan] = useState<Plan>(presets['EMA crossover'])
  const [visible, show] = useState(false)
  const [storageError, failed] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const [problem, reject] = useState('')
  const [beforeEdit, remember] = useState<ScriptEdit | null>(null)
  const editSelection = useRef<ScriptEdit | null>(null)
  useEffect(() => {
    // The modal first restores its opener, then an accepted edit returns
    // keyboard control to the selection in the underlying script.
    if (!help && !picker && returnToScript.current) {
      returnToScript.current = false
      area.current?.focus()
    }
  }, [help, picker])
  function lookup() {
    const input = area.current
    if (!input) return
    const start = input.selectionStart,
      end = input.selectionEnd
    const selected = code.slice(start, end).trim()
    const diagnostic = /^Line \d+ · (?:Unknown function “(\w+)”|(\w+) is for drawings only)/.exec(
      problem,
    )
    const query =
      diagnostic?.[1] ?? diagnostic?.[2] ?? (/^[a-z]\w{0,40}(?:\(\))?$/i.test(selected) ? selected : '')
    openHelp({ query, start, end })
  }
  function editFromDialog(next: ScriptEdit) {
    returnToScript.current = true
    selectEdit(next)
    openHelp(null)
    openPicker(false)
  }
  // Apply the selection as soon as React commits the new text. A deferred
  // animation frame could overwrite a cursor move after an insert or undo.
  useLayoutEffect(() => {
    const next = editSelection.current
    const input = area.current
    editSelection.current = null
    if (!next || !input || next.code !== code) return
    input.focus()
    input.setSelectionRange(next.start, next.end)
    if (next.end === next.code.length) input.scrollTop = input.scrollHeight
  }, [code])
  function updateCode(value: string) {
    remember(null)
    reject('')
    edit(value)
  }
  function selectEdit(next: ScriptEdit, undo = false) {
    const input = area.current
    if (!input) return
    if (next.code.length > maxLength) {
      reject('Edit would exceed ' + maxLength + ' characters. Shorten this script first.')
      return
    }
    if (next.code === code) return
    const prior = { code, start: input.selectionStart, end: input.selectionEnd }
    editSelection.current = next
    updateCode(next.code)
    if (!undo) remember(prior)
  }
  function toggleComments() {
    const input = area.current
    if (input) selectEdit(commentLines(code, input.selectionStart, input.selectionEnd))
  }
  function selectLine() {
    const line = Number(/^Line (\d+)/.exec(problem)?.[1])
    const input = area.current
    if (!input || !line) return
    const lines = code.split('\n')
    const start = lines.slice(0, line - 1).reduce((total, row) => total + row.length + 1, 0)
    input.focus()
    input.setSelectionRange(start, start + lines[line - 1].length)
    const height = parseFloat(getComputedStyle(input).lineHeight)
    if (Number.isFinite(height)) input.scrollTop = (line - 2) * height
  }
  const changed = code !== applied.code || keys.some((k) => settings[k] !== applied.settings[k])
  function apply(script = code, toScan = false) {
    try {
      validateSettings(settings)
      study(script, [], period)
    } catch (error) {
      reject(error instanceof Error ? error.message : 'Check the script and settings.')
      show(true)
      return
    }
    reject('')
    const next = { code: script, settings }
    run(next)
    scan(toScan)
    inspect(null)
    show(false)
    try {
      deviceStorage().setItem(key, JSON.stringify(next))
      failed(false)
    } catch {
      failed(true)
    }
  }
  return (
    <div className="sl" data-edit={visible}>
      {picker && (
        <Suspense fallback={<span role="status">Loading strategy presets…</span>}>
          <StrategyPresets
            interval={period}
            close={() => openPicker(false)}
            load={(next) => editFromDialog({ code: next, start: 0, end: 0 })}
          />
        </Suspense>
      )}
      {help && (
        <FunctionHelp
          initial={help.query}
          close={() => openHelp(null)}
          canInsert={(value) => code.length - (help.end - help.start) + value.length <= maxLength}
          insert={(value) =>
            editFromDialog({
              code: code.slice(0, help.start) + value + code.slice(help.end),
              start: help.start,
              end: help.start + value.length,
            })
          }
          replace={(sample) => editFromDialog({ code: sample, start: 0, end: 0 })}
        />
      )}
      {library && (
        <LibraryDialog
          source={source}
          code={code}
          close={() => openLibrary(false)}
          load={(next) => {
            if (next !== code) saveCustom(code)
            updateCode(next)
          }}
        />
      )}
      {builder && (
        <ConditionBuilder
          start={scanning ? 'Scan' : 'Strategy'}
          initial={plan}
          close={() => showBuilder(false)}
          load={(draft, script, mode) => {
            setPlan(draft)
            if (code !== script) saveCustom(code)
            updateCode(script)
            showBuilder(false)
            if (mode === 'Scan') apply(script, true)
          }}
        />
      )}
      <div className="sl-bar sl-header">
        <SquareCode size={16} />
        <b>{sample?.symbol ?? symbol}</b>
        <select
          aria-label="Strategy interval"
          value={period}
          onChange={(e) => {
            setPeriod(e.target.value as Interval)
            inspect(null)
          }}
        >
          {intervals.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <span>
          {sample?.csv
            ? 'Local CSV · Frozen history'
            : (source === 'demo' ? 'Demo' : marketName(source)) + ' · Regular hours'}
        </span>
        <button
          aria-pressed={scanning}
          onClick={() => {
            scan(!scanning)
            inspect(null)
            show(false)
          }}
        >
          {scanning ? 'Backtest' : 'Script scan'}
        </button>
        {sample && (
          <button onClick={() => inspect(null)}>{sample.csv ? 'CSV' : 'Snapshot'} · Back to scan</button>
        )}
        <span className="sl-grow" />
        <button onClick={() => openLibrary(true)}>Formula library</button>
        <strong>Simulation only</strong>
        <button className="sl-switch" aria-pressed={visible} onClick={() => show(!visible)}>
          {visible ? 'Results' : 'Edit script'}
        </button>
      </div>
      <div className="sl-work">
        <section className="sl-editor" aria-label="Script editor">
          <div className="sl-bar">
            <select
              aria-label="Load example"
              value=""
              onChange={(e) => {
                const choice = e.target.value
                if (choice === 'custom') {
                  updateCode(custom ?? code)
                  return
                }
                if (!Object.values(examples).includes(code)) saveCustom(code)
                updateCode(examples[choice as keyof typeof examples])
              }}
            >
              <option value="" disabled>
                Load example…
              </option>
              {Object.keys(examples).map((name) => (
                <option key={name}>{name}</option>
              ))}
              {custom !== null && <option value="custom">Restore draft</option>}
            </select>
            <button type="button" aria-label="Condition builder" onClick={() => showBuilder(true)}>
              Conditions
            </button>
            <span className="sl-grow" />
            <button className="sl-run" onClick={() => apply()}>
              <Play size={12} />
              Run test
            </button>
          </div>
          <textarea
            ref={area}
            value={code}
            aria-label="Strategy script"
            maxLength={maxLength}
            spellCheck={false}
            autoCapitalize="none"
            autoCorrect="off"
            onChange={(e) => updateCode(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault()
                apply()
              } else if ((e.ctrlKey || e.metaKey) && e.key === '/') {
                e.preventDefault()
                toggleComments()
              }
            }}
          />
          <div className="sl-bar sl-edit-tools">
            <button
              type="button"
              aria-label="Strategy presets"
              aria-haspopup="dialog"
              onClick={() => openPicker(true)}
            >
              Presets
            </button>
            <button type="button" onClick={lookup} aria-haspopup="dialog">
              Function help
            </button>
            <select
              aria-label="Add drawing"
              value=""
              onChange={(e) => {
                const command = snippets.get(e.target.value)
                if (command) selectEdit(appendCommand(code, command))
              }}
            >
              <option value="" disabled>
                Add drawing…
              </option>
              {[...snippets.keys()].map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={toggleComments}
              title="Comment or uncomment selected lines (Ctrl/⌘ + /)"
              aria-label="Toggle comments"
            >
              #
            </button>
            {beforeEdit && (
              <button type="button" onClick={() => selectEdit(beforeEdit, true)}>
                Undo
              </button>
            )}
            <span className="sl-grow" />
            <span>
              {code.length} / {maxLength}
            </span>
          </div>
          {problem && (
            <div className="sl-problem" role="alert">
              <span>{problem}</span>
              {problem.startsWith('Line ') && <button onClick={selectLine}>Go to line</button>}
            </div>
          )}
          <div className="sl-note">
            {storageError
              ? 'Storage unavailable'
              : changed
                ? 'Run test to apply edits'
                : ephemeral
                  ? 'Session only'
                  : 'Saved in this browser'}{' '}
            · Ctrl/⌘ + Enter
          </div>
          <div className="sl-settings">
            {keys.map((k) => (
              <label key={k}>
                {controls[k].label}
                <input
                  type="number"
                  step="any"
                  value={Number.isFinite(settings[k]) ? settings[k] : ''}
                  min={controls[k].min}
                  max={controls[k].max}
                  onChange={(e) => {
                    reject('')
                    configure({ ...settings, [k]: e.target.valueAsNumber })
                  }}
                />
              </label>
            ))}
          </div>
          <details>
            <summary>Formula reference</summary>
            <p>
              Choose <b>Add drawing</b> to append a working example. Select lines and press Ctrl/⌘ + / to
              toggle comments. Use <b>Run test</b> to apply changes.
            </p>
            <p>
              Try <b>Trend cloud</b>, <b>Momentum histogram</b> or <b>Range markers</b>. Select a marked
              bar with the arrow buttons or Alt + ← / → on the chart. <code>HighestAll(high)</code> and{' '}
              <code>LowestAll(low)</code> use the full replay sample for drawings only.
            </p>
            <p>
              Use <code>GetYYYYMMDD()</code> for the trading date. On intraday bars,{' '}
              <code>SecondsFromTime(0930)</code> counts from 9:30 a.m. Eastern.{' '}
              <code>RegularTradingEnd(GetYYYYMMDD())</code> includes early closes.
            </p>
            <p>
              Try <code>plot mid = hlc3();</code> with <code>mid.SetLineWeight(2);</code> and{' '}
              <code>mid.SetStyle(Curve.SHORT_DASH);</code>. For candle scans, use{' '}
              <code>BodyHeight()</code>, <code>IsDoji()</code> or <code>IsLongWhite()</code>.
            </p>
            <p>
              Use open, high, low, close or volume. <code>close[1]</code> is the previous close. Periods
              and offsets range from 1 to 250 bars.
            </p>
            <p>
              <code>input length = 8;</code>
              <br />
              <code>def fast = ExpAverage(close, length);</code>
              <br />
              <code>plot slow = Average(close, 21);</code>
              <br />
              <code>enter = fast crosses above slow;</code>
              <br />
              <code>exit = fast crosses below slow;</code>
            </p>
            <p>
              Use Conditions to build up to three rules per group. Apply to scan loads the formula
              without starting any requests.
            </p>
            <p>
              Change inputs in the script. Use def for intermediate values and plot to draw up to three
              lines. Average and ExpAverage use the lab’s SMA and EMA. RSI, stdev, highest and lowest
              take a series and a period.
            </p>
            <p>
              Start with <code>declare lower;</code> for a separate scale. Use <code>MACD().Value</code>,{' '}
              <code>MACD().Avg</code>, <code>MACD().Diff</code>, <code>ATR(14)</code> or{' '}
              <code>TrueRange(high, close, low)</code>.
            </p>
            <p>
              WMA, WildersAverage and Sum accept a series and length.{' '}
              <code>MovingAverage(AverageType.HULL, close, 21)</code> also accepts SIMPLE, WEIGHTED,
              EXPONENTIAL and WILDERS. Math includes Min, Max, AbsValue, Sqr, Sqrt and Log.
            </p>
            <p>
              Use <code>(close crosses above Average(close, 20)) within 3 bars</code> for a recent
              signal. Combine comparisons with and, or, ! and parentheses. Use{' '}
              <code>if close &gt; open then high else low</code> for a conditional value.
            </p>
            <p>
              For a scan without trades, use <code>plot scan = RSI(length = 14) crosses above 30;</code>{' '}
              and filter for Match in Script scan.
            </p>
            <p>
              Use <code>rec peak = CompoundValue(1, Max(peak[1], high), high);</code> to seed a running
              value. The update uses earlier values and simple math. Define other studies first.
              BarNumber() starts at 1. GetTime() returns milliseconds. GetValue, TotalSum, Sign, Floor,
              Ceil, Exp, Power and Round are also supported.
            </p>
            <p>
              <code>plot total = fold i = 0 to 5 with s do s + GetValue(close, i, 4);</code> sums five
              closes. Loops are limited to 250 steps. Set a line color with{' '}
              <code>total.SetDefaultColor(Color.CYAN);</code>
            </p>
            <p>
              Try <code>plot upper = reference BollingerBands(length = 20).UpperBand;</code> to draw one
              study output. Save the script in Formula library to use its plots in Charts, Custom quote
              or Study alerts.
            </p>
            <p>
              Choose Fixed-size crossover or Short breakdown to see paired <code>AddOrder</code> calls.
              The only explicit price allowed is <code>open[-1]</code> in that position. Both orders must
              use the same whole quantity or omit it. Signals only affect the simulation.
            </p>
            <p>
              Separate statements by line or semicolon. # starts a comment. This editor supports a subset
              of thinkScript syntax. Enter and exit are local simulation signals.
            </p>
          </details>
          <details open>
            <summary>Simulation assumptions</summary>
            <p>
              One position at a time. Enter and exit are long only. Paired AddOrder calls can also model
              a short position. Signals at close fill at the next available open with adverse slippage
              and a fee on each side. Exit wins ties. Each order must fit the allocation. Short sales
              reserve the underlying notional and omit borrow fees and margin calls. Whole units only.
              Open P/L uses the latest close.
            </p>
            <p>
              Buy &amp; hold invests all available cash at the first open with the same costs. Drawdown
              uses closing equity. No interest, dividends, taxes or liquidity model. Index levels are
              hypothetical.
            </p>
            <p>
              Up to {maxBars} bars.{' '}
              {sample?.csv
                ? 'Each imported row is treated as complete.'
                : source !== 'demo'
                  ? 'Regular session bars must be complete at the response timestamp.'
                  : 'Demo uses completed simulated bars.'}{' '}
              Replay freezes the sample. Results use only bars through the cursor.
            </p>
          </details>
        </section>
        {scanning && (
          <div className="sl-scan" hidden={!!sample}>
            <StudyScan
              key={JSON.stringify([period, applied])}
              source={source}
              universe={universe}
              lists={lists}
              interval={period}
              config={applied}
              editing={changed}
              inspect={(row, csv) => inspect({ symbol: row.symbol, bars: row.bars, csv })}
            />
          </div>
        )}
        {(!scanning || sample) && (
          <Workspace
            key={(sample?.symbol ?? symbol) + ':' + period}
            source={source}
            symbol={sample?.symbol ?? symbol}
            sample={sample?.bars}
            csv={sample?.csv}
            interval={period}
            config={applied}
            editing={changed}
          />
        )}
      </div>
    </div>
  )
}
export function StrategyLab(props: Props) {
  return <Editor key={props.source} {...props} />
}
