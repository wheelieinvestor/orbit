import { marketName } from '../../shared/model.ts'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, ChevronRight, ListPlus, ScanSearch } from 'lucide-react'
import type { Interval } from '../../shared/model.ts'
import { intervals } from '../../shared/symbols.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { Dialog } from '../components/Core.tsx'
import { now, unitPrice } from '../lib/format.ts'
import { validateList } from '../lib/watchlists.ts'
import { useStored } from '../lib/store.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import {
  blankDefinition,
  customHits,
  describeDefinition,
  maxDefinitions,
  readDefinitions,
  type CandleDefinition,
} from './candleRules.ts'
import { history } from '../strategy/history.ts'
import { companyOf, type DiscoveryProps } from './market.ts'
import { PatternChart, type PatternMatch } from './PatternChart.tsx'
import { CandleControls } from './CandleSettings.tsx'
import { ClassicSettings } from './ClassicSettings.tsx'
import {
  canForm,
  reviewBreakouts,
  defaultFilters,
  stages,
  lineTints,
  activeRule,
  ruleFor,
  type BreakoutStage,
  type ClassicFilters,
} from './classicReview.ts'
import { batchIssue, collectPatterns, type PatternSeries } from './patternHistory.ts'
import {
  defaultPatterns,
  eventDescriptor,
  minimumHistory,
  patternDetector,
  directions,
  patternIds,
  patternIssue,
  patternTypes,
  recentPatterns,
  type PatternConfig,
  type PatternDirection,
  type PatternId,
} from './patterns.ts'
import './patterns.css'
const CandleEditor = lazy(() => import('./CandleEditor.tsx'))

export interface PatternProps extends DiscoveryProps {
  onInspect?: (symbol: string, interval: Interval) => void
}
type Pass = { key: string; checked: PatternSeries[]; status: string; complete: boolean }
type Direction = 'All' | PatternDirection
const groups = ['Classic', 'Fibonacci', 'Candlestick'] as const
const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
const columns = {
  symbol: 'Symbol',
  age: 'Bars ago',
  latest: 'Latest pattern',
  count: 'Hits',
  close: 'Close',
}
type Column = keyof typeof columns
const headerKeys = Object.keys(columns) as Column[]
const last = (m: PatternMatch) => m.hits[0]
const closing = (m: PatternMatch) => m.bars[last(m).end]
const age = (m: PatternMatch) => m.bars.length - 1 - last(m).end
const id = (m: PatternMatch) => eventDescriptor(last(m))
const label = (m: PatternMatch, by: Column) => {
  switch (by) {
    case 'symbol':
      return m.symbol
    case 'age':
      return age(m)
    case 'latest':
      return id(m).name
    case 'count':
      return m.hits.length
    case 'close':
      return closing(m).close
  }
}

function PatternLibrary({
  classic,
  reset,
  definitions,
  activeNames,
  activate,
  edit,
  discard,
  chosen,
  select,
  config,
  update,
}: {
  classic: React.ReactNode
  reset: () => void
  definitions: CandleDefinition[]
  activeNames: string[]
  activate: (names: string[]) => void
  edit: (d: CandleDefinition) => void
  discard: (name: string) => void
  chosen: PatternId[]
  select: (value: PatternId[]) => void
  config: PatternConfig
  update: (v: PatternConfig) => void
}) {
  const [filter, search] = useState('')
  const [family, chooseFamily] = useState('All')
  const [confirm, ask] = useState('')
  const query = normalize(filter)
  const custom = definitions.filter(
    (d) => (family === 'All' || family === 'User defined') && normalize(d.name).includes(query),
  )
  const numeric = (key: keyof PatternConfig, name: string, min: number, max: number, step = 1) => (
    <label>
      {name}
      <input
        type="number"
        step={step}
        min={min}
        max={max}
        value={config[key] || ''}
        onChange={(e) => update({ ...config, [key]: +e.target.value })}
      />
    </label>
  )
  const shortlist = patternIds.filter(
    (key) =>
      (family === 'All' || family === patternTypes[key].family) &&
      normalize(patternTypes[key].name).includes(query),
  )
  return (
    <section className="pt-library" aria-label="Pattern library">
      <div className="pt-row">
        <input
          aria-label="Find a pattern"
          placeholder="Find a pattern"
          type="search"
          maxLength={50}
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
        <select
          aria-label="Pattern family"
          value={family}
          onChange={(e) => chooseFamily(e.target.value)}
        >
          <option value="All">All families</option>
          {groups.map((group) => (
            <option key={group}>{group}</option>
          ))}
          <option>User defined</option>
        </select>
        <button
          className="pt-primary"
          disabled={definitions.length >= maxDefinitions}
          onClick={() => edit(blankDefinition())}
        >
          Create pattern
        </button>
        <button
          onClick={() => {
            select(patternIds)
            activate(definitions.map((d) => d.name))
          }}
        >
          Select all
        </button>
        <button
          onClick={() => {
            select([])
            activate([])
          }}
        >
          Clear all
        </button>
        <button
          onClick={() => {
            select(patternIds)
            activate([])
            update(defaultPatterns)
            reset()
            search('')
            chooseFamily('All')
          }}
        >
          Restore defaults
        </button>
        <span role="status">{shortlist.length + custom.length} shown · Match any selected pattern</span>
      </div>
      {classic}
      <CandleControls config={config} update={update} />
      <div className="pt-controls">
        {numeric('range', 'Breakout range', 3, 100)}
        {numeric('strength', 'Swing bars each side', 1, 5)}
        {numeric('tolerance', 'Price tolerance %', 0.1, 5, 0.1)}
        {numeric('ratioTolerance', 'Ratio tolerance %', 0.1, 10, 0.1)}
        {numeric('minLength', 'Min length', 3, 120)}
        {numeric('maxLength', 'Max length', 3, 120)}
      </div>
      {custom.length > 0 && (
        <div className="pt-custom">
          <div className="pt-line">
            <strong>
              User defined · {activeNames.length}/{definitions.length}
            </strong>
            <span>
              {ephemeral ? 'This session only' : 'Saved on this device'} · {maxDefinitions} maximum
            </span>
          </div>
          {custom.map((d) => (
            <div className="pt-row" key={d.name}>
              <label title={describeDefinition(d)}>
                <input
                  type="checkbox"
                  aria-label={'Use ' + d.name}
                  checked={activeNames.includes(d.name)}
                  onChange={() =>
                    activate(
                      activeNames.includes(d.name)
                        ? activeNames.filter((v) => v !== d.name)
                        : [...activeNames, d.name],
                    )
                  }
                />
                <b>{d.name}</b>
              </label>
              <span className={'pt-' + d.direction}>
                {d.direction} · {d.candles.length} {d.candles.length === 1 ? 'candle' : 'candles'}
              </span>
              <div>
                {confirm === d.name ? (
                  <>
                    <button onClick={() => ask('')}>Cancel</button>
                    <button
                      aria-label={'Confirm delete ' + d.name}
                      onClick={() => {
                        discard(d.name)
                        ask('')
                      }}
                    >
                      Confirm delete
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      aria-label={'Edit ' + d.name}
                      onClick={() => {
                        ask('')
                        edit(d)
                      }}
                    >
                      Edit
                    </button>
                    <button aria-label={'Delete ' + d.name} onClick={() => ask(d.name)}>
                      Delete
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="pt-groups">
        {groups.map((group) => {
          const ids = shortlist.filter((k) => patternTypes[k].family === group)
          if (!ids.length) return null
          if (group === 'Candlestick')
            ids.sort((a, b) => patternTypes[a].name.localeCompare(patternTypes[b].name))
          const all = ids.every((k) => chosen.includes(k))
          return (
            <div key={group} data-family={group}>
              <div className="pt-line">
                <strong>
                  {group} · {ids.filter((k) => chosen.includes(k)).length}/{ids.length}
                </strong>
                <button
                  onClick={() =>
                    select(
                      all ? chosen.filter((k) => !ids.includes(k)) : [...new Set([...chosen, ...ids])],
                    )
                  }
                >
                  {all ? 'Clear' : 'Select'} {group.toLowerCase()}
                </button>
              </div>
              <div className="pt-items">
                {ids.map((k) => {
                  const d = patternTypes[k]
                  return (
                    <label key={k} title={d.rule}>
                      <input
                        type="checkbox"
                        aria-label={d.name}
                        aria-description={d.direction + ' · ' + d.rule}
                        checked={chosen.includes(k)}
                        onChange={() =>
                          select(chosen.includes(k) ? chosen.filter((v) => v !== k) : [...chosen, k])
                        }
                      />
                      <span className={'pt-' + d.direction} aria-hidden="true">
                        {d.direction === 'Neutral' ? '–' : d.direction === 'Bullish' ? '▲' : '▼'}
                      </span>
                      {d.name}
                    </label>
                  )
                })}
              </div>
            </div>
          )
        })}
        {!shortlist.length && !custom.length && <p>No matching patterns.</p>}
      </div>
      <details>
        <summary>How patterns are confirmed</summary>
        <p>
          Classic swings require a strict extreme against the chosen bars on both sides. Confirmation
          requires a close through the level after all swing points are known. Similar highs or lows must
          fall within the price tolerance. The length limits apply from the first swing to confirmation.
          Range breaks use the separate prior-bar count.
        </p>
        <p>
          For channels, wedges, rectangles, flags and pennants, bullish and bearish refer to the breakout
          close. The shape can slope either way. Each earlier close must stay between the boundaries. A
          flag or pennant also needs a preceding swing steeper than both lines and larger than the
          pullback. Its length includes the pole.
        </p>
        <p>
          Fibonacci patterns use confirmed alternating swings. Ratio tolerance applies to each target
          proportion. A 5% tolerance on 61.8% accepts 58.71% through 64.89%. The signal appears only
          after the final swing is confirmed.
        </p>
        <p>
          In the original range-based scans, long bodies cover at least 60% of their range. Hammer and
          shooting star bodies cover more than 10% and no more than one third. A star’s middle body is at
          most 35% of the first body. Candle trend tests in those scans use three ordered closes. For
          average-body scans, fractals and ZigZag steps, see Candlestick settings.
        </p>
        <dl>
          {shortlist.map((k) => (
            <div key={k}>
              <dt>{patternTypes[k].name}</dt>
              <dd>{patternTypes[k].rule}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  )
}

function SaveMatches({
  symbols,
  lists,
  onSaveList,
  close,
}: Pick<DiscoveryProps, 'lists' | 'onSaveList'> & { symbols: string[]; close: () => void }) {
  const [name, set] = useState('')
  const [failed, error] = useState(false)
  const keep = symbols.slice(0, 50)
  const issue = validateList(name, lists, keep)
  return (
    <Dialog title="Save pattern matches" close={close}>
      <form
        className="modal-body"
        onSubmit={(e) => {
          e.preventDefault()
          if (!issue) {
            if (onSaveList(name.trim(), keep)) close()
            else error(true)
          }
        }}
      >
        <label className="field">
          Watchlist name
          <input
            data-focus
            maxLength={36}
            value={name}
            onChange={(e) => {
              set(e.target.value)
              error(false)
            }}
          />
        </label>
        <p>
          {symbols.length > 50
            ? 'The first 50 of ' + symbols.length + ' symbols will be saved.'
            : keep.join(', ')}{' '}
          This snapshot stays separate from future scan results.
        </p>
        {failed || (name && issue) ? (
          <p role="alert">{failed ? 'Could not save the watchlist.' : issue}</p>
        ) : null}
        <div className="actions">
          <button className="subtle" type="button" onClick={close}>
            Cancel
          </button>
          <button className="action" type="submit" disabled={!!issue}>
            {symbols.length > 50 ? 'Save top 50' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

export function PatternScanner(props: PatternProps) {
  return <PatternDesk key={props.source} {...props} />
}
function PatternDesk(props: PatternProps) {
  const { source, selected, universe, lists } = props
  const [scope, choose] = useState('symbol')
  const [interval, pick] = useState<Interval>('1d')
  const [config, update] = useState(defaultPatterns)
  const [chosen, select] = useState<PatternId[]>(patternIds)
  const [definitions, persist, failed] = useStored('candle.patterns.' + source, readDefinitions)
  const [activeNames, activate] = useState<string[]>([])
  const [editor, edit] = useState<CandleDefinition | null>(null)
  const [direction, setDirection] = useState<Direction>('All')
  const [stage, setStage] = useState<BreakoutStage>('Completed')
  const [filters, setFilters] = useState<ClassicFilters>(defaultFilters)
  const [guide, tint] = useState<keyof typeof lineTints>('Gold')
  const emergingOnly = stage === 'Emerging'
  const scanConfig = useMemo(
    () => (emergingOnly ? { ...config, within: 1 } : config),
    [config, emergingOnly],
  )
  const effective = useMemo(
    () => (emergingOnly ? chosen.filter(canForm) : chosen),
    [chosen, emergingOnly],
  )
  const filtered = effective.some(
    (k) => patternTypes[k].family === 'Classic' && activeRule(ruleFor(filters, k)),
  )
  const [open, expand] = useState(false)
  const [focus, highlight] = useState('')
  const [pass, show] = useState<Pass | null>(null)
  const [busy, setBusy] = useState(false)
  const [saving, save] = useState<string[] | null>(null)
  const [sort, order] = useState<{ key: Column; asc: boolean }>({ key: 'age', asc: true })
  const active = useRef<AbortController | null>(null)
  const target =
    scope === 'symbol'
      ? [selected]
      : scope === 'all'
        ? universe
        : lists.find((l) => 'list:' + l.name === scope)?.symbols
  const symbols = [...new Set(target ?? [])]
  const batch = { symbols, source, interval, ceiling: source === 'demo' ? props.asOf : now() }
  const signature = JSON.stringify([scope, interval, symbols.slice().sort()])
  const results = pass?.key === signature ? pass : null
  const custom = useMemo(
    () =>
      emergingOnly
        ? []
        : definitions.filter(
            (d) => activeNames.includes(d.name) && (direction === 'All' || d.direction === direction),
          ),
    [definitions, activeNames, direction, emergingOnly],
  )
  const builtin = minimumHistory(effective, direction, config)
  const required = custom.length
    ? Math.min(builtin || Infinity, ...custom.map((d) => d.candles.length))
    : builtin
  const detect = useMemo(() => patternDetector(scanConfig, true), [scanConfig])
  const criteriaError =
    patternIssue(scanConfig) ||
    (!chosen.length && !activeNames.length
      ? 'Choose at least one pattern.'
      : !effective.length && emergingOnly
        ? 'Choose a Classic formation. Range breaks, candles and Fibonacci are completed only.'
        : !required
          ? emergingOnly && direction === 'Neutral'
            ? 'Choose All directions or a bullish or bearish edge for emerging shapes.'
            : 'Choose a pattern matching this direction.'
          : !Number.isFinite(required)
            ? 'Raise max length or reduce swing strength.'
            : '')
  const issue = !target
    ? 'Watchlist unavailable. Choose a different universe.'
    : batchIssue(batch) || criteriaError
  useEffect(() => {
    const stop = () => active.current?.abort()
    const hide = () => {
      if (document.hidden) stop()
    }
    window.addEventListener('pagehide', stop)
    window.addEventListener('aries:disconnect', stop)
    document.addEventListener('visibilitychange', hide)
    return () => {
      stop()
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('aries:disconnect', stop)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [signature])
  const start = async () => {
    if (issue || active.current || document.hidden) return
    const control = new AbortController()
    active.current = control
    setBusy(true)
    highlight('')
    expand(false)
    const checked: PatternSeries[] = []
    const publish = (status: string, complete = false) =>
      show({ key: signature, status, complete, checked: checked.slice() })
    publish('Scanning…')
    try {
      await collectPatterns(batch, control.signal, history, (row) => {
        checked.push(row)
        publish('Scanning · ' + row.symbol)
      })
      control.signal.throwIfAborted()
      publish('Scan complete', true)
    } catch (error) {
      publish(
        control.signal.aborted
          ? 'Stopped · Partial snapshot'
          : error instanceof Error
            ? error.message + ' Partial snapshot.'
            : 'Interrupted · Partial snapshot',
      )
    } finally {
      active.current = null
      setBusy(false)
    }
  }
  const getHits = useMemo(() => {
    // Accumulating a batch must not re-run the same comparisons for every prior symbol.
    const cache = new WeakMap<PatternSeries['bars'], PatternMatch['hits']>()
    return (bars: PatternSeries['bars']) => {
      const known = cache.get(bars)
      if (known) return known
      const hits = effective.length
        ? reviewBreakouts(
            recentPatterns(detect(bars), bars.length, scanConfig.within, effective, direction),
            bars,
            stage,
            filters,
          )
        : []
      for (const def of custom) hits.push(...customHits(def, bars, scanConfig.within))
      if (custom.length) hits.sort((a, b) => b.end - a.end)
      cache.set(bars, hits)
      return hits
    }
  }, [effective, custom, scanConfig.within, detect, direction, stage, filters])
  const list = useMemo(() => {
    if (!results || criteriaError) return []
    const matched: PatternMatch[] = []
    for (const row of results.checked) {
      if (row.reason || row.bars.length < required) continue
      const hits = getHits(row.bars)
      if (hits.length) matched.push({ ...row, hits })
    }
    return matched
  }, [results, criteriaError, required, getHits])
  const matches = useMemo(
    () =>
      list.slice().sort((a, b) => {
        const x = label(a, sort.key),
          y = label(b, sort.key)
        return x === y ? a.symbol.localeCompare(b.symbol) : (x < y ? -1 : 1) * (sort.asc ? 1 : -1)
      }),
    [list, sort],
  )
  const current = matches.find((r) => r.symbol === focus) ?? matches[0]
  const skipped =
    results?.checked.filter((r) => r.reason || (!criteriaError && r.bars.length < required)) ?? []
  const inspect = (s: string) =>
    props.onInspect ? props.onInspect(s, interval) : props.onOpen(s, 'Charts')
  const navigate = (event: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    if (event.key === 'Enter') {
      inspect(matches[i].symbol)
      return
    }
    const n =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? matches.length - 1
          : i + (event.key === 'ArrowDown' ? 1 : -1)
    if (matches[n]) {
      highlight(matches[n].symbol)
      event.currentTarget.closest('tbody')?.querySelectorAll<HTMLButtonElement>('.pt-symbol')[n].focus()
    }
  }
  const summary = results
    ? results.checked.length +
      '/' +
      symbols.length +
      ' checked · ' +
      matches.length +
      (matches.length === 1 ? ' match · ' : ' matches · ') +
      skipped.length +
      ' skipped'
    : symbols.length + ' symbols'
  return (
    <section className="pt-root" aria-label="Pattern scanner">
      <div className="pt-controls">
        <select
          aria-label="Pattern universe"
          value={scope}
          disabled={busy}
          onChange={(e) => {
            choose(e.target.value)
            show(null)
          }}
        >
          <option value="symbol">Current · {selected}</option>
          <option value="all">All covered ({new Set(universe).size})</option>
          {!target && (
            <option disabled value={scope}>
              Missing watchlist
            </option>
          )}
          <optgroup label="Watchlists">
            {lists.map((l) => (
              <option key={l.name} value={'list:' + l.name}>
                {l.name} ({l.symbols.length})
              </option>
            ))}
          </optgroup>
        </select>
        <label>
          Interval
          <select
            aria-label="Pattern interval"
            disabled={busy}
            value={interval}
            onChange={(e) => {
              pick(e.target.value as Interval)
              show(null)
            }}
          >
            {intervals.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          Within bars
          <input
            type="number"
            min={1}
            max={100}
            disabled={emergingOnly}
            value={scanConfig.within || ''}
            onChange={(e) => update({ ...config, within: +e.target.value })}
          />
        </label>
        <select
          aria-label="Pattern direction"
          value={direction}
          onChange={(e) => setDirection(e.target.value as Direction)}
        >
          <option value="All">All directions</option>
          {directions.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
        <label>
          Breakout
          <select
            aria-label="Breakout stage"
            value={stage}
            onChange={(e) => setStage(e.target.value as BreakoutStage)}
          >
            {stages.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <button aria-label="Choose patterns" aria-expanded={open} onClick={() => expand(!open)}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}Patterns ·{' '}
          {emergingOnly ? effective.length : chosen.length + activeNames.length}
        </button>
        {busy ? (
          <button onClick={() => active.current?.abort()}>Stop scan</button>
        ) : (
          <button className="pt-primary" disabled={!!issue} onClick={start}>
            <ScanSearch size={14} />
            Scan patterns
          </button>
        )}
        <button disabled={busy || !matches.length} onClick={() => save(matches.map((m) => m.symbol))}>
          <ListPlus size={14} />
          Save matches
        </button>
      </div>
      {open && (
        <PatternLibrary
          classic={
            <ClassicSettings
              chosen={chosen}
              filters={filters}
              stage={stage}
              change={setFilters}
              guide={guide}
              tint={tint}
            />
          }
          reset={() => {
            setFilters(defaultFilters)
            setStage('Completed')
            tint('Gold')
          }}
          chosen={chosen}
          select={select}
          config={config}
          update={update}
          definitions={definitions}
          activeNames={activeNames}
          activate={activate}
          edit={edit}
          discard={(name) => {
            persist(definitions.filter((d) => d.name !== name))
            activate(activeNames.filter((n) => n !== name))
          }}
        />
      )}
      {failed && (
        <p className="pt-warn" role="alert">
          Pattern changes could not be saved. Keep this panel open to retain them.
        </p>
      )}
      {editor && (
        <Suspense fallback={<span role="status">Loading editor…</span>}>
          <CandleEditor
            initial={editor}
            reserved={[
              ...patternIds.map((k) => patternTypes[k].name),
              ...definitions.filter((d) => d !== editor).map((d) => d.name),
            ]}
            sample={results?.checked.find((row) => !row.reason && row.bars.length)}
            close={() => edit(null)}
            save={(d) => {
              persist(
                editor.name
                  ? definitions.map((entry) => (entry === editor ? d : entry))
                  : [...definitions, d],
              )
              select([])
              activate([d.name])
              setDirection('All')
              setStage('Completed')
              edit(null)
              expand(false)
            }}
          />
        </Suspense>
      )}
      <div className="pt-line pt-status" role="status">
        <strong>{source === 'demo' ? 'Demo' : marketName(source)} · Regular hours</strong>
        <span>{summary}</span>
        {filtered && <span>Classic filters active</span>}
        {stage !== 'Completed' && <span>Emerging · latest closed bar only</span>}
        {issue ? (
          <span className="pt-warn">{issue}</span>
        ) : (
          results && (
            <span className={!results.complete && !busy ? 'pt-warn' : ''}>{results.status}</span>
          )
        )}
      </div>
      {skipped.length > 0 && (
        <details className="pt-skips">
          <summary>Skipped histories · {skipped.length}</summary>
          <p>
            {skipped
              .map((r) => r.symbol + ' · ' + (r.reason ?? 'Need at least ' + required + ' bars'))
              .join(' / ')}
          </p>
        </details>
      )}
      {!results || !matches.length ? (
        <div className="pt-empty">
          <strong>
            {issue
              ? 'Review the selected filters'
              : !results
                ? 'Choose a universe and scan for patterns'
                : busy
                  ? 'Checking completed bars…'
                  : skipped.length === results.checked.length
                    ? 'No usable histories'
                    : 'No recent matches'}
          </strong>
          <p>
            Scan up to 100 symbols from regular-session bars.{' '}
            {stage !== 'Emerging' && (
              <>Only confirmations in the last {config.within || '—'} bars count. </>
            )}
            {stage !== 'Completed' && (
              <>Emerging checks Classic shapes inside their boundaries on the latest closed bar. </>
            )}
            Adjust filters to review the same snapshot without another request.
          </p>
        </div>
      ) : (
        <div className="pt-body">
          <div className="pt-table">
            <table aria-label="Pattern results">
              <thead>
                <tr>
                  {headerKeys.map((k) => (
                    <th
                      key={k}
                      aria-sort={sort.key === k ? (sort.asc ? 'ascending' : 'descending') : 'none'}
                    >
                      <button
                        onClick={() =>
                          order({
                            key: k,
                            asc: sort.key === k ? !sort.asc : k !== 'close' && k !== 'count',
                          })
                        }
                      >
                        {columns[k]} {sort.key === k ? (sort.asc ? '▲' : '▼') : ''}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matches.map((m, i) => (
                  <tr
                    key={m.symbol}
                    data-active={m === current}
                    onClick={() => highlight(m.symbol)}
                    onDoubleClick={() => inspect(m.symbol)}
                    title={formatTime(closing(m).time, isIntraday(interval))}
                  >
                    <td>
                      <button
                        className="pt-symbol"
                        title={companyOf(m.symbol)}
                        aria-label={'Review ' + m.symbol + ' patterns'}
                        aria-pressed={m === current}
                        onKeyDown={(e) => navigate(e, i)}
                      >
                        {m.symbol}
                      </button>
                    </td>
                    <td>{age(m)}</td>
                    <td className={last(m).emerging ? 'pt-warn' : 'pt-' + id(m).direction}>
                      {id(m).name}
                    </td>
                    <td>{m.hits.length}</td>
                    <td>{unitPrice(closing(m).close)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PatternChart
            key={current.symbol + JSON.stringify([chosen, custom, config, direction, stage, filters])}
            guide={lineTints[guide]}
            match={current}
            interval={interval}
            inspect={() => inspect(current.symbol)}
          />
        </div>
      )}
      <div className="pt-footer">
        Bars ago counts from each symbol’s last completed sample. Patterns describe past prices. They do
        not predict returns.
      </div>
      {saving && (
        <SaveMatches
          symbols={saving}
          lists={lists}
          onSaveList={props.onSaveList}
          close={() => save(null)}
        />
      )}
    </section>
  )
}
