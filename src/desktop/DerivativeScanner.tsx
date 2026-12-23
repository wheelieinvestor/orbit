import { marketName } from '../../shared/model.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Pin,
  RotateCcw,
  ScanSearch,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { RangeEditor } from '../discovery/RangeEditor.tsx'
import { ResultColumns } from '../discovery/ResultColumns.tsx'
import { useResultColumns } from '../discovery/useResultColumns.ts'
import { displayedColumns, type ResultScheme } from '../discovery/resultColumns.ts'
import { activeRule } from '../discovery/criteria.ts'
import { Dialog } from '../components/Core.tsx'
import { ScanPresets } from './DerivativeScanPresets.tsx'
import type { DiscoveryProps } from '../discovery/market.ts'
import { day, money, time, unitPrice } from '../lib/format.ts'
import { count, decimal, ivText, strikeText, timestamp } from '../options/display.ts'
import {
  collect,
  defaultOrder,
  deferred,
  emptySearch,
  families,
  fields,
  derivativeIssue,
  availableMetrics,
  derivativeMetric,
  transfer,
  matches,
  parseSymbols,
  planIssue,
  rowLimit,
  twoRights,
  type ScanFamily,
  type HackerMode,
  type Outcome,
  type Progress,
  type Result,
  type ScanPlan,
  type ScanTransfer,
  type Search,
  type Sort,
  type SortField,
} from './derivativeScan.ts'
import './derivativeScanner.css'

type Props = DiscoveryProps & {
  mode: HackerMode
  onOpenChain: (symbol: string, date: string) => void
  onOpenContracts?: (draft: ScanTransfer) => void
}
const messages: Record<Outcome['state'], string> = {
  complete: 'Scan complete',
  cancelled: 'Scan canceled. Results cleared.',
  hidden: 'Scan stopped when the page was hidden. Run it again to collect a fresh snapshot.',
  limited: 'Rate limit reached. Requests stopped. Wait before scanning again.',
  failed:
    'Scan stopped. A response was unavailable or did not match the request. No partial prices shown.',
  denied: 'Scan stopped. Check your connection and data permissions.',
  capped:
    'Partial snapshot · ' +
    rowLimit.toLocaleString('en-US') +
    ' candidates reached. Narrow the list or dates.',
}
const singleColumns: SortField[] = ['bid', 'ask', 'volume', 'oi', 'ratio', 'wide', 'iv', 'delta', 'spot']
const spreadColumns: SortField[] = ['premium', 'loss', 'gain', 'volume', 'oi', 'wide', 'delta', 'spot']
const headings: Record<SortField, string> = {
  symbol: 'Symbol',
  expiry: 'Expiry',
  low: 'Strikes',
  bid: 'Bid',
  ask: 'Ask',
  premium: 'Net / unit',
  loss: 'Max loss',
  gain: 'Max gain',
  volume: 'Volume',
  oi: 'Open int.',
  ratio: 'Vol/OI',
  wide: 'Spread %',
  delta: 'Delta',
  gamma: 'Gamma',
  theta: 'Theta',
  vega: 'Vega',
  iv: 'IV',
  spot: 'Spot',
  time: 'Quoted ET',
}
const label = (row: Result) => row.symbol + ' ' + row.expiry + ' ' + row.legs
const extraGreeks: SortField[] = ['gamma', 'theta', 'vega']
function derivativeScheme(single: boolean, pair: boolean): ResultScheme<SortField> {
  const basic = single
    ? singleColumns
    : pair
      ? spreadColumns.filter((k) => k !== 'loss' && k !== 'gain')
      : spreadColumns
  return {
    fields: [...basic, ...extraGreeks],
    presets: [
      { name: 'Standard', columns: basic },
      {
        name: 'Greeks',
        columns: single
          ? ['iv', 'delta', ...extraGreeks, 'spot']
          : ['premium', 'delta', ...extraGreeks, 'spot'],
      },
      {
        name: 'Liquidity',
        columns: single
          ? ['bid', 'ask', 'wide', 'volume', 'oi', 'ratio']
          : ['premium', 'wide', 'volume', 'oi'],
      },
    ],
    nameOf: (k) => headings[k],
  }
}
const schemes = {
  option: derivativeScheme(true, false),
  spread: derivativeScheme(false, false),
  calendar: derivativeScheme(false, true),
}
function show(row: Result, key: SortField) {
  switch (key) {
    case 'bid':
    case 'ask':
    case 'spot':
      return unitPrice(row[key])
    case 'premium':
      return (
        <span className={row.net < 0 ? 'ds-credit' : ''}>
          {unitPrice(row.premium)} {row.net > 0 ? 'DR' : 'CR'}
        </span>
      )
    case 'volume':
    case 'oi':
      return count(row[key])
    case 'loss':
    case 'gain':
      return money(row[key])
    case 'iv':
      return ivText(row.iv)
    case 'ratio':
      return decimal(row.ratio)
    case 'gamma':
      return decimal(row.gamma, 6)
    case 'vega':
    case 'theta':
      return decimal(row[key], 4)
    case 'delta':
      return decimal(row.delta, 3)
    case 'wide':
      return decimal(row.wide) + '%'
    default:
      return '—'
  }
}
const shortDate = (value: string) => value.slice(5).replace('-', '/') + '/' + value.slice(2, 4)
export function DerivativeScanner(props: Props) {
  return <Desk {...props} key={props.source + props.mode} />
}
function Desk({ mode, source, lists, selected, onOpenChain, onOpenContracts }: Props) {
  const single = mode === 'Option Hacker'
  const [family, shape] = useState<ScanFamily>(single ? 'Single' : 'Vertical')
  const [scope, setScope] = useState(lists.length ? 'list:' + lists[0].name : 'symbol')
  const [custom, type] = useState([...new Set([selected, 'SPY', 'QQQ'])].join(', '))
  const [selection, choose] = useState('1')
  const [date, setDate] = useState('')
  const [minDte, setMin] = useState('0'),
    [maxDte, setMax] = useState('60')
  const [steps, width] = useState(1),
    [body, gap] = useState(2)
  const [filter, setFilter] = useState<Search>(emptySearch)
  const [open, expand] = useState(false)
  const [sort, order] = useState<Sort>(defaultOrder)
  const [pins, pin] = useState<Set<string>>(() => new Set())
  const [hidden, hideRows] = useState<Set<string>>(() => new Set())
  const [checked, check] = useState<Set<string>>(() => new Set())
  const [detail, inspect] = useState<Result | null>(null)
  const anchor = useRef<string | null>(null)
  const [page, jump] = useState(0)
  const [size, resize] = useState(25)
  const [progress, status] = useState<Progress | null>(null)
  const [last, finish] = useState<{ signature: string; response: Outcome } | null>(null)
  const active = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const all = family === 'All'
  const pair = deferred(family),
    multi = pair || all,
    both = twoRights(family),
    exact = selection === 'date'
  const symbols =
    scope === 'symbol'
      ? [selected]
      : scope === 'custom'
        ? parseSymbols(custom)
        : (lists.find((l) => 'list:' + l.name === scope)?.symbols ?? [])
  const plan: ScanPlan = {
    source,
    symbols,
    family,
    steps,
    body,
    date: exact ? date : '',
    minDte: minDte === '' ? NaN : Number(minDte),
    maxDte: maxDte === '' ? NaN : Number(maxDte),
    count: multi ? 2 : exact ? 1 : Number(selection),
  }
  const signature = JSON.stringify(plan)
  const outcome = last?.signature === signature ? last.response : null
  const issue = exact && !date ? 'Choose a listed expiration.' : planIssue(plan)
  const invalid = derivativeIssue(filter, family)
  const rows = useMemo(
    () =>
      outcome && !invalid
        ? matches(outcome.rows, filter, sort, pins).filter((row) => !hidden.has(row.id))
        : [],
    [outcome, filter, sort, pins, hidden, invalid],
  )
  const pages = Math.max(1, Math.ceil(rows.length / size)),
    current = Math.min(page, pages - 1)
  const visible = rows.slice(current * size, (current + 1) * size)
  const kind = single ? 'option' : pair ? 'calendar' : 'spread'
  const display = useResultColumns(kind + '.' + source, schemes[kind])
  const columns = displayedColumns(display.base, [sort.field], display.scheme.fields)
  const greeks = extraGreeks.every((k) => columns.includes(k))
  const clearSelection = useCallback(() => {
    check(new Set())
    anchor.current = null
  }, [])
  const resetView = useCallback(() => {
    clearSelection()
    hideRows(new Set())
    pin(new Set())
    inspect(null)
    jump(0)
  }, [clearSelection])
  function hideSelection() {
    hideRows(new Set([...hidden, ...checked]))
    pin(new Set([...pins].filter((id) => !checked.has(id))))
    clearSelection()
    jump(0)
  }
  function toggleSelection(id: string, shift: boolean) {
    const start = anchor.current && shift ? rows.findIndex((r) => r.id === anchor.current) : -1
    const end = rows.findIndex((r) => r.id === id)
    const next = new Set(checked)
    if (start >= 0 && end >= 0)
      for (const r of rows.slice(Math.min(start, end), Math.max(start, end) + 1)) next.add(r.id)
    else if (next.has(id)) next.delete(id)
    else next.add(id)
    anchor.current = id
    check(next)
  }
  const update = (part: Partial<Search>) => {
    clearSelection()
    setFilter((old) => ({ ...old, ...part }))
    jump(0)
  }
  const clear = () => {
    clearSelection()
    setFilter(emptySearch)
    order(defaultOrder)
    jump(0)
  }
  const running = !!progress
  const total = symbols.length
  const fieldsShown = (Object.keys(fields) as (keyof typeof fields)[]).filter((k) => {
    if (k === 'minGain') return !single && !pair
    if (k === 'maxLoss') return !pair
    if (k === 'iv' || k === 'ratio') return single
    return true
  })
  const used =
    Object.values(filter.limits).filter(Boolean).length + (filter.rules?.filter(activeRule).length ?? 0)
  useEffect(() => {
    function stop() {
      active.current?.abort('hidden')
    }
    function hide() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stop)
    window.addEventListener('aries:disconnect', stop)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('aries:disconnect', stop)
      active.current?.abort()
      active.current = null
    }
  }, [])
  useEffect(() => {
    active.current?.abort()
    active.current = null
    status(null)
    finish(null)
    resetView()
  }, [signature, resetView])
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0
  }, [rows, current, size])
  async function start() {
    if (active.current || issue || invalid || document.hidden) return
    const control = new AbortController()
    active.current = control
    finish(null)
    resetView()
    const response = await collect(plan, control.signal, (s) => {
      if (control === active.current) status(s)
    })
    if (control !== active.current) return
    active.current = null
    status(null)
    finish({ signature, response })
  }
  function heading(field: SortField) {
    const chosen = sort.field === field
    return (
      <th key={field} scope="col" aria-sort={chosen ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
        <button
          onClick={() => {
            order({
              field,
              desc: chosen ? !sort.desc : !['symbol', 'expiry', 'low', 'loss', 'wide'].includes(field),
            })
            jump(0)
          }}
        >
          {headings[field]}
          {chosen && (sort.desc ? <ArrowDown size={12} /> : <ArrowUp size={12} />)}
        </button>
      </th>
    )
  }
  const activeRow = outcome?.state === 'complete' || outcome?.state === 'capped'
  return (
    <section className="ds" aria-label={mode}>
      <form
        className="ds-plan"
        onSubmit={(e) => {
          e.preventDefault()
          void start()
        }}
      >
        <fieldset disabled={running} className="ds-controls" aria-label="Scan setup">
          <label>
            Scan in
            <select aria-label="Scan universe" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="symbol">{selected} only</option>
              <option value="custom">Custom tickers</option>
              <optgroup label="Watchlists">
                {scope.startsWith('list:') && !lists.some((l) => 'list:' + l.name === scope) && (
                  <option disabled value={scope}>
                    Missing list
                  </option>
                )}
                {lists.map((l) => (
                  <option key={l.name} value={'list:' + l.name}>
                    {l.name} ({l.symbols.length})
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          {scope === 'custom' && (
            <label className="ds-custom">
              Tickers
              <input
                aria-label="Custom tickers"
                maxLength={800}
                placeholder="SPY, QQQ, NVDA"
                value={custom}
                onChange={(e) => type(e.target.value)}
              />
            </label>
          )}
          {!single && (
            <label>
              Spread
              <select
                aria-label="Spread type"
                value={family}
                onChange={(e) => {
                  shape(e.target.value as ScanFamily)
                  clear()
                }}
              >
                <option value="All">All six families</option>
                {families.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
            </label>
          )}
          <label>
            Expiration
            <select
              aria-label="Expiration selection"
              value={multi && !exact ? '1' : selection}
              onChange={(e) => choose(e.target.value)}
            >
              <option value="1">{multi ? 'First two' : 'Nearest'}</option>
              {!multi && (
                <>
                  <option value="2">First two</option>
                  <option value="3">First three</option>
                </>
              )}
              <option value="date">{multi ? 'Date + next' : 'Exact date'}</option>
            </select>
          </label>
          {exact ? (
            <label>
              {multi ? 'Front date' : 'Date'}
              <input
                type="date"
                aria-label="Expiration date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          ) : (
            <label>
              Days to expiry
              <span className="ds-days">
                <input
                  type="number"
                  aria-label="Minimum days to expiration"
                  min={0}
                  max={3650}
                  value={minDte}
                  onChange={(e) => setMin(e.target.value)}
                />
                –
                <input
                  type="number"
                  aria-label="Maximum days to expiration"
                  min={0}
                  max={3650}
                  value={maxDte}
                  onChange={(e) => setMax(e.target.value)}
                />
              </span>
            </label>
          )}
          {!single && family !== 'Calendar' && (
            <label>
              {both ? 'Wing steps' : 'Strike steps'}
              <select
                aria-label="Strike steps"
                value={steps}
                onChange={(e) => width(Number(e.target.value))}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>
          )}
          {(both || all) && (
            <label>
              Body steps
              <select aria-label="Body steps" value={body} onChange={(e) => gap(Number(e.target.value))}>
                {Array.from({ length: 20 }, (_, i) => (
                  <option key={i}>{i + 1}</option>
                ))}
              </select>
            </label>
          )}
        </fieldset>
        <div className="ds-submit">
          <span>
            {total} {total === 1 ? 'symbol' : 'symbols'} · ≤ {total * plan.count} chains
          </span>
          {running ? (
            <button
              key="cancel"
              type="button"
              className="ds-stop"
              onClick={(e) => {
                // A fast cancellation can restore the submit control before the
                // browser dispatches its default action. Never start a second pass.
                e.preventDefault()
                active.current?.abort()
              }}
            >
              <X size={14} />
              Cancel scan
            </button>
          ) : (
            <button key="run" type="submit" disabled={!!issue || !!invalid} className="ds-start">
              <ScanSearch size={15} />
              Run scan
            </button>
          )}
        </div>
      </form>
      <div className="ds-refine">
        <input
          type="search"
          className="ds-text"
          aria-label="Filter results by ticker"
          placeholder="Ticker"
          value={filter.text}
          maxLength={15}
          onChange={(e) => update({ text: e.target.value })}
        />
        {!both && (
          <select
            aria-label="Contract type"
            value={filter.side}
            onChange={(e) => update({ side: e.target.value as Search['side'] })}
          >
            <option value="all">Calls + puts</option>
            <option value="call">Calls</option>
            <option value="put">Puts</option>
          </select>
        )}
        {single ? (
          <select
            aria-label="Moneyness"
            value={filter.money}
            onChange={(e) => update({ money: e.target.value as Search['money'] })}
          >
            <option value="all">All strikes</option>
            <option value="ITM">ITM</option>
            <option value="OTM">OTM</option>
            <option value="ATM">At spot</option>
          </select>
        ) : (
          <select
            aria-label="Net cost"
            value={filter.cash}
            onChange={(e) => update({ cash: e.target.value as Search['cash'] })}
          >
            <option value="all">Debit + credit</option>
            <option value="debit">Debit</option>
            <option value="credit">Credit</option>
          </select>
        )}
        <button aria-expanded={open} onClick={() => expand(!open)}>
          <SlidersHorizontal size={13} />
          Filters{used ? ' (' + used + ')' : ''}
        </button>
        <button onClick={clear} aria-label="Reset derivative filters">
          <RotateCcw size={13} />
          Reset
        </button>
        <button
          aria-pressed={greeks}
          onClick={() => {
            const next = greeks
              ? display.base.filter((k) => !extraGreeks.includes(k))
              : [...new Set([...display.base, ...extraGreeks])]
            display.apply(next.length ? next : null)
            if (greeks && extraGreeks.includes(sort.field)) order(defaultOrder)
          }}
        >
          Greeks
        </button>
        <ResultColumns
          name={mode}
          model={display}
          info="The contract, current sort and quote time stay visible. These changes reuse your snapshot."
        />
        <ScanPresets
          source={source}
          setup={{ family, scope, custom, selection, date, minDte, maxDte, steps, body, filter, sort }}
          disabled={running}
          invalid={!!issue || !!invalid}
          load={(s) => {
            shape(s.family)
            setScope(s.scope)
            if (s.scope === 'custom') type(s.custom)
            choose(s.selection)
            setDate(s.date)
            setMin(s.minDte)
            setMax(s.maxDte)
            width(s.steps)
            gap(s.body)
            setFilter(s.filter)
            order(s.sort)
            expand(!!s.filter.rules?.length || !!Object.keys(s.filter.limits).length)
            resetView()
            finish(null)
          }}
        />
        <span className="ds-source">
          {source === 'demo' ? 'Simulated snapshot' : marketName(source) + ' · Snapshot'}
        </span>
      </div>
      {open && (
        <div className="ds-fields">
          {fieldsShown.map((k) => (
            <label key={k}>
              {fields[k]}
              <input
                aria-label={fields[k]}
                inputMode="decimal"
                maxLength={16}
                placeholder="Any"
                value={filter.limits[k] ?? ''}
                onChange={(e) => update({ limits: { ...filter.limits, [k]: e.target.value.trim() } })}
              />
            </label>
          ))}
        </div>
      )}
      {open && (
        <RangeEditor
          label="Derivative conditions"
          rows={outcome?.rows ?? []}
          fields={availableMetrics(family)}
          measure={derivativeMetric}
          limit={single ? 25 : 8}
          rules={filter.rules ?? []}
          update={(rules) => update({ rules })}
        />
      )}
      {(issue || invalid) && (
        <p className="ds-issue" role="alert">
          {issue || invalid}
        </p>
      )}
      <div className="ds-summary">
        <span role="status">
          {progress
            ? 'Scanning ' +
              progress.active +
              ' · ' +
              progress.checked +
              ' / ' +
              progress.total +
              ' symbols · ' +
              progress.chains +
              ' chains'
            : outcome
              ? messages[outcome.state] +
                (activeRow
                  ? ' · ' +
                    outcome.checked +
                    ' / ' +
                    outcome.total +
                    ' symbols · ' +
                    outcome.chains +
                    ' chains'
                  : '')
              : 'Choose your scan settings, then run a snapshot.'}
        </span>
        {progress && (
          <progress value={progress.checked} max={progress.total} aria-label="Scan progress" />
        )}
        {outcome && activeRow && (
          <span title={timestamp(outcome.start) + ' – ' + timestamp(outcome.end)}>
            {day(outcome.start)} · {time(outcome.start)} – {time(outcome.end)} ET
          </span>
        )}
      </div>
      {outcome && activeRow && (!!outcome.skipped.length || !!outcome.ambiguous) && (
        <div className="ds-skips">
          {!!outcome.skipped.length && <span>No eligible results for {outcome.skipped.join(', ')}</span>}
          {!!outcome.ambiguous && <span>{outcome.ambiguous} ambiguous strike/side pairs omitted</span>}
        </div>
      )}
      {(checked.size > 0 || hidden.size > 0) && (
        <div className="ds-selection">
          {checked.size > 0 && (
            <>
              <button onClick={hideSelection}>Hide selected ({checked.size})</button>
              <button onClick={clearSelection}>Clear selection</button>
            </>
          )}
          {hidden.size > 0 && (
            <button onClick={() => hideRows(new Set())}>Restore hidden ({hidden.size})</button>
          )}
        </div>
      )}
      <div className="ds-table" ref={scroller}>
        <table aria-label={mode + ' results'}>
          <thead>
            <tr>
              <th scope="col">
                <input
                  type="checkbox"
                  aria-label="Select results page"
                  disabled={!visible.length}
                  checked={!!visible.length && visible.every((r) => checked.has(r.id))}
                  onChange={(e) => {
                    const next = new Set(checked)
                    for (const row of visible)
                      if (e.target.checked) next.add(row.id)
                      else next.delete(row.id)
                    check(next)
                  }}
                />
                <Pin size={12} aria-label="Pin" />
              </th>
              {heading('symbol')}
              {heading('expiry')}
              {all && <th scope="col">Family</th>}
              {heading('low')}
              {columns.map(heading)}
              {!pair && <th scope="col">Break-even</th>}
              {heading('time')}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const fixed = pins.has(r.id)
              return (
                <tr
                  key={r.id}
                  className={fixed ? 'ds-fixed' : undefined}
                  data-checked={checked.has(r.id) || undefined}
                  onClick={(e) => {
                    if ((e.target as HTMLElement).closest('input,button')) return
                    if (e.shiftKey || e.metaKey || e.ctrlKey) toggleSelection(r.id, e.shiftKey)
                    else inspect(r)
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    inspect(r)
                  }}
                >
                  <td>
                    <input
                      type="checkbox"
                      aria-label={'Select ' + label(r)}
                      checked={checked.has(r.id)}
                      onChange={(e) => toggleSelection(r.id, (e.nativeEvent as MouseEvent).shiftKey)}
                    />
                    <button
                      aria-label={(fixed ? 'Unpin ' : 'Pin ') + label(r)}
                      aria-pressed={fixed}
                      onClick={() => {
                        const next = new Set(pins)
                        if (fixed) next.delete(r.id)
                        else next.add(r.id)
                        pin(next)
                        jump(0)
                      }}
                    >
                      <Pin size={13} fill={fixed ? 'currentColor' : 'none'} />
                    </button>
                  </td>
                  <td>
                    <button
                      className="ds-link"
                      title={'Open ' + r.symbol + ' option chain'}
                      aria-label={'Open ' + label(r) + ' underlying options'}
                      onClick={() => onOpenChain(r.symbol, r.expiry)}
                    >
                      {r.symbol}
                    </button>
                  </td>
                  <td>
                    {shortDate(r.expiry)}
                    {r.later ? ' / ' + shortDate(r.later) : ''} <small>{r.dte}d</small>
                  </td>
                  {all && <td>{r.family}</td>}
                  <td title={r.multiplier ? 'Multiplier × ' + r.multiplier : 'Multiplier unavailable'}>
                    <button
                      type="button"
                      className="ds-link ds-legs"
                      aria-label={'Review ' + label(r)}
                      onClick={() => inspect(r)}
                    >
                      {r.legs}
                    </button>
                    {single && r.money && <small> {r.money}</small>}
                  </td>
                  {columns.map((k) => (
                    <td key={k}>{show(r, k)}</td>
                  ))}
                  {!pair && <td>{r.even.map(strikeText).join(' / ') || '—'}</td>}
                  <td>{r.time ? timestamp(r.time) : '—'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!visible.length && (
          <div className="ds-empty">
            {progress
              ? 'Collecting chains one at a time…'
              : outcome
                ? activeRow
                  ? 'No results match the current filters.'
                  : 'No snapshot available.'
                : single
                  ? 'Scan calls and puts across multiple symbols.'
                  : 'Search ' + family.toLowerCase() + ' spreads across multiple symbols.'}
          </div>
        )}
      </div>
      <div className="ds-pages">
        <strong>{rows.length.toLocaleString('en-US')} matches</strong>
        {!!pins.size && <button onClick={() => pin(new Set())}>Unpin all</button>}
        <select
          value={size}
          aria-label="Rows per page"
          onChange={(e) => {
            resize(Number(e.target.value))
            jump(0)
          }}
        >
          {[10, 25, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n} rows
            </option>
          ))}
        </select>
        <button disabled={!current} aria-label="Previous results" onClick={() => jump(current - 1)}>
          <ChevronLeft size={15} />
        </button>
        <span>
          {current + 1} / {pages}
        </span>
        <button
          disabled={current >= pages - 1}
          aria-label="Next results"
          onClick={() => jump(current + 1)}
        >
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="ds-explain">
        {single
          ? 'Break-even and premium assume buying one contract at the ask. At spot requires an exact strike match.'
          : '+ Buy at ask · − Sell at bid · DR pay / CR receive per unit. Volume and open interest show the lowest leg. Spread % uses the widest leg.'}{' '}
        {pair
          ? '¹ Near expiry · ² Later expiry. Final risk and break-even depend on later option values and exercise.'
          : 'Payoff at expiration excludes fees and early exercise.'}{' '}
        Snapshots can be delayed. Select strikes to review a structure, or the symbol to open its chain.
        {all &&
          ' All uses the nearest eligible series and the next available date for calendar and diagonal legs.'}
      </div>
      {detail && (
        <Dialog
          title={detail.symbol + ' · ' + (single ? 'Contract' : detail.family)}
          close={() => inspect(null)}
          wide
        >
          <div className="ds-inspect">
            <p>
              {detail.expiry}
              {detail.later ? ' / ' + detail.later : ''} · {detail.legs} ·{' '}
              {detail.time ? timestamp(detail.time) : 'Quote time unavailable'}
            </p>
            <p>
              {money(detail.premium)} {detail.net > 0 ? 'debit' : 'credit'} per unit at scan time.{' '}
              {detail.multiplier
                ? 'Multiplier × ' + detail.multiplier
                : 'Unknown multiplier. Open the underlying chain to inspect this contract.'}
            </p>
            {detail.contracts.map((c) => (
              <div className="ds-leg-row" key={c.symbol}>
                <strong className={c.side === 'buy' ? 'positive' : 'negative'}>
                  {c.side === 'buy' ? 'Buy' : 'Sell'} {c.quantity}
                </strong>
                <span>
                  {c.expiration} · {strikeText(c.strike)} {c.type}
                </span>
                <code>{c.symbol}</code>
              </div>
            ))}
            <p>
              Analysis only. Current premiums may differ. Reversing swaps every buy and sell and needs
              fresh prices on the opposite sides.
            </p>
            <div className="ds-inspect-actions">
              <button
                className="subtle"
                onClick={() => {
                  onOpenChain(detail.symbol, detail.expiry)
                  inspect(null)
                }}
              >
                {detail.later ? 'Open first chain · ' + detail.expiry : 'Open chain'}
              </button>
              {onOpenContracts &&
                [false, true].map((reverse) => (
                  <button
                    key={String(reverse)}
                    className={reverse ? 'subtle' : 'action'}
                    disabled={!detail.contracts.length}
                    onClick={() => {
                      const draft = transfer(detail, source, reverse)
                      if (draft) {
                        inspect(null)
                        onOpenContracts(draft)
                      }
                    }}
                  >
                    {reverse ? 'Analyze opposite' : 'Analyze structure'}
                  </button>
                ))}
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}
