import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  FileUp,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  ListPlus,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { compact, now, price, signed, time, timestamp, tone } from '../lib/format.ts'
import { useStored } from '../lib/store.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import {
  canEvaluate,
  columns,
  companyOf,
  coverage,
  emptyQuery,
  filterError,
  plainCount,
  stockLimit,
  initialSort,
  observe,
  parseScans,
  presets,
  scan,
  usesRatios,
  type DiscoveryProps,
  type Membership,
  type Query,
  type Row,
  type Saved,
  type SortKey,
} from './market.ts'
import { activeRule } from './criteria.ts'
import { ResultColumns } from './ResultColumns.tsx'
import { useResultColumns } from './useResultColumns.ts'
import { displayedColumns, type ResultScheme } from './resultColumns.ts'
import {
  stockMetric,
  stockFields,
  providerFields,
  fileFields,
  quoteFields,
  ratioFields,
  ratioField,
  type RatioField,
  type StockRow,
} from './stockMetrics.ts'
import {
  sizzleDefaults,
  sizzleFields,
  sizzleRanks,
  type SizzleField,
  type SizzleRank,
} from './sizzle.ts'
import { FundamentalFilters, useFundamentals } from './FundamentalFilters.tsx'
import { StockStudy, StudyCells, StudyCaption } from './StockStudy.tsx'
import { useStockStudy } from './useStockStudy.ts'
import type { Reading } from './stockStudies.ts'
import { studyEditor, studySettings } from './stockStudySettings.ts'
import { Histogram, RangeEditor } from './RangeEditor.tsx'
import { ScanAlerts } from './ScanAlerts.tsx'
import { relevantTimes } from './scanChanges.ts'
import { FileImport } from './FileImport.tsx'
import { OpenActions, Scope, Snapshot } from './Shared.tsx'

type Modal =
  | { type: 'query'; manual?: boolean; custom?: boolean }
  | { type: 'list'; symbols: string[]; count: number; study?: Reading[] }
  | { type: 'delete'; name: string }

function SaveDialog({
  action,
  onCancel,
  onConfirm,
  taken,
}: {
  action: Modal
  onCancel: () => void
  onConfirm: (name: string) => boolean
  taken: string[]
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState('')
  const [failed, setFailed] = useState(false)
  const remove = action.type === 'delete'
  const list = action.type === 'list'
  const duplicate = taken.some((s) => s.toLowerCase() === name.trim().toLowerCase())
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="dc-dialog"
      ref={dialog}
      onCancel={onCancel}
      aria-label={remove ? 'Delete scan' : list ? 'Save watchlist' : 'Save scan'}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!onConfirm(remove ? action.name : name.trim())) setFailed(true)
        }}
      >
        <h3>{remove ? 'Delete “' + action.name + '”?' : list ? 'Save current symbols' : 'Save scan'}</h3>
        <p>
          {remove
            ? 'The current results will remain on screen.'
            : list
              ? action.count > 50
                ? 'Only the first 50 of ' +
                  action.count +
                  ' matches, in the current sort order, will be saved.'
                : 'Save ' + action.symbols.length + ' symbols in their current order.'
              : action.manual
                ? 'Save the stock filters, list references, sort order and study settings' +
                  (action.custom ? ', including a copy of your formula' : '') +
                  (ephemeral ? ' for this page session only.' : ' in this browser.') +
                  ' Run the study after loading. Results, alerts and sharing are excluded.'
                : 'This saves your filters, source list and sort order. Results update when the scan is open.'}
          {list ? ' This list will not update with the scan.' : ''}
        </p>
        {!remove && (
          <input
            aria-label={list ? 'Watchlist name' : 'Scan name'}
            placeholder={list ? 'Watchlist name' : 'Scan name'}
            maxLength={36}
            value={name}
            onChange={(e) => {
              setName(e.target.value)
              setFailed(false)
            }}
            required
          />
        )}
        {(duplicate || failed) && (
          <div role="alert">
            {duplicate ? 'That name is already in use.' : 'Save failed. Check your list limit and name.'}
          </div>
        )}
        <div>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="submit"
            className={remove ? 'dc-danger' : 'dc-primary'}
            disabled={!remove && (!name.trim() || duplicate)}
          >
            {remove ? 'Delete' : list && action.count > 50 ? 'Save top 50' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  )
}

const defaults = Object.keys(columns) as (keyof Row)[]
const column = (key: SortKey) =>
  Object.hasOwn(columns, key)
    ? columns[key as keyof Row]
    : stockFields[key as keyof typeof stockFields].label
function stockScheme(kind: 'provider' | 'file' | 'sizzle'): ResultScheme<SortKey> {
  const catalog = kind === 'provider' ? providerFields : kind === 'sizzle' ? fileFields : quoteFields
  const basic = defaults.filter((key) => key !== 'symbol')
  const fields = [...new Set<SortKey>([...basic, ...(Object.keys(catalog) as SortKey[])])]
  const presets: ResultScheme<SortKey>['presets'] = [
    {
      name: 'Standard',
      columns:
        kind === 'sizzle'
          ? ['last', ...(Object.keys(sizzleFields) as SizzleField[]), ...basic.slice(1)]
          : basic,
    },
    { name: 'Day range', columns: ['last', 'open', 'low', 'high', 'location', 'pct', 'volume'] },
    {
      name: 'Liquidity',
      columns: ['bid', 'bidSize', 'ask', 'askSize', 'spread', 'mark', 'volume', 'imbalance'],
    },
  ]
  if (kind === 'provider')
    presets.push({
      name: 'Financials',
      columns: ['last', 'marketCap', 'earningsPerShare', 'freeCashFlow', 'averageVolume'],
    })
  if (kind === 'sizzle')
    presets.push({
      name: 'Option activity',
      columns: ['last', 'sizzle', 'callSizzle', 'putSizzle', 'optionTotal', 'optionMean'],
    })
  return { fields, presets, nameOf: column }
}
const stockSchemes = {
  provider: stockScheme('provider'),
  file: stockScheme('file'),
  sizzle: stockScheme('sizzle'),
}
const metricFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })
const ratioFormat = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 9 })
const criteria = [
  { metric: 'last', name: 'Price ($)', fields: ['priceMin', 'priceMax'] },
  { metric: 'pct', name: 'Day change (%)', fields: ['pctMin', 'pctMax'] },
  { metric: 'volume', name: 'Volume (shares)', fields: ['volMin'] },
  { metric: 'spread', name: 'Spread (%)', fields: ['spreadMax'] },
] as const

function valueFor(row: Row, field: SortKey) {
  switch (field) {
    case 'pct':
      return signed(row.pct, '%')
    case 'delta':
      return signed(row.delta)
    case 'volume':
      return compact(row.volume)
    case 'lastTime':
      return time(row.lastTime)
    case 'spread':
      return row.spread == null ? '—' : row.spread.toFixed(3) + '%'
    case 'symbol':
      return row.symbol
    default: {
      if (field === 'last' || field === 'bid' || field === 'ask') return price(row[field])
      const metric = stockMetric(row, field)
      if (
        metric !== null &&
        ((ratioField(field) && !ratioFields[field].whole) ||
          field === 'sizzle' ||
          field === 'putSizzle' ||
          field === 'callSizzle')
      )
        return ratioFormat.format(metric)
      return metric === null ? '—' : metricFormat.format(metric)
    }
  }
}

export function Scanner(props: DiscoveryProps) {
  return <ScanBody key={props.source} {...props} />
}

function ScanBody(props: DiscoveryProps) {
  const { quotes, universe, lists, onSelect, onOpen, asOf, source } = props
  const [session, persist, failed] = useStored('scans.' + source, parseScans)
  const [missingStudy, missing] = useState(session.manual === '')
  const lastStudy = session.saved.find((item) => item.name === session.manual)?.study
  const [snapshot, loadSnapshot] = useState<StockRow[] | null>(null)
  const optionWindow = snapshot?.[0]?.optionWindow
  const [rank, setRank] = useState<SizzleRank | null>(null)
  const [importing, setImporting] = useState(false)
  const [local, edit] = useState(() => parseScans(null))
  const [page, go] = useState(0)
  const { query, sort, saved } = snapshot ? local : session
  const store: typeof persist = (action) => {
    if (snapshot) {
      edit(action)
      go(0)
    } else persist(action)
  }
  const dataKind = optionWindow ? 'sizzle' : snapshot ? 'file' : 'provider'
  const display = useResultColumns('stock.' + dataKind + '.' + source, stockSchemes[dataKind])
  const quickFields = criteria.filter((c) => c.fields.some((k) => query[k] !== '')).map((c) => c.metric)
  const keys: SortKey[] = display.columns
    ? [
        'symbol',
        ...displayedColumns<SortKey>(
          display.columns,
          [
            ...quickFields,
            ...query.rules.map((r) => r.field),
            ...(optionWindow && rank ? [rank] : []),
            sort.key,
          ],
          display.scheme.fields,
        ),
      ]
    : [
        ...new Set<SortKey>([
          'symbol',
          'last',
          ...(optionWindow ? sizzleRanks : []),
          ...query.rules.map((r) => r.field),
          ...(Object.hasOwn(columns, sort.key) ? [] : [sort.key]),
          ...(optionWindow ? (Object.keys(sizzleFields) as SizzleField[]) : []),
          ...defaults,
        ]),
      ]
  const selected = snapshot ? '' : props.selected
  const loading = !snapshot && props.loading
  const error = snapshot ? null : props.error
  const useClose = !snapshot && Array.from(quotes.values()).some((q) => q.closeDate)
  const [action, setAction] = useState<Modal | null>(null)
  const [showFilters, setShowFilters] = useState<boolean | null>(null)
  const expanded = showFilters ?? !props.phone
  const [status, setStatus] = useState('')
  const [history, setHistory] = useState<Membership | null>(null)
  const switchSource = (next: Row[] | null) => {
    study.restore(!next && lastStudy ? studyEditor(lastStudy) : null)
    missing(!next && session.manual === '')
    setRank(null)
    loadSnapshot(next)
    setImporting(false)
    setStatus('')
    setHistory(null)
    edit(parseScans(null))
    go(0)
  }
  const {
    rows: priced,
    total,
    missingList,
  } = useMemo(
    () =>
      snapshot
        ? { rows: snapshot, total: snapshot.length, missingList: false }
        : coverage({ quotes, universe, lists }, query.scope, query.intersect, query.exclude),
    [quotes, universe, lists, query.scope, query.intersect, query.exclude, snapshot],
  )
  const withRatios = !snapshot && keys.some(ratioField)
  const ratios = useFundamentals(source, priced, query, withRatios)
  const rows = ratios.rows
  const message = missingStudy
    ? 'Previous study unavailable or unsaved. Load a scan, add a study or reset filters.'
    : missingList
      ? 'This watchlist is unavailable. Select a different universe.'
      : filterError(query)
  const baseMatches = useMemo(() => {
    if (missingStudy) return []
    if (!rank || !optionWindow) return scan(rows, query, sort)
    // Header sorts should only reorder the leaders, not replace their membership.
    const leaders = scan(rows, query, { key: rank, asc: false })
      .filter((row) => stockMetric(row, rank) !== null)
      .slice(0, 10)
    return scan(leaders, query, sort)
  }, [rows, query, sort, rank, optionWindow, missingStudy])
  const key = JSON.stringify(query)
  const roomForStudy = plainCount(query) + query.rules.length < stockLimit
  const scopeMembers = (name: string) =>
    name ? [...(lists.find((list) => list.name === name)?.symbols ?? [])].sort() : null
  const study = useStockStudy({
    initial: lastStudy ? studyEditor(lastStudy) : undefined,
    source,
    asOf,
    expanded,
    scope: snapshot
      ? ''
      : JSON.stringify([
          key,
          scopeMembers(query.scope) ?? [...universe].sort(),
          scopeMembers(query.intersect),
          scopeMembers(query.exclude),
          priced.map((r) => r.symbol).sort(),
          usesRatios(query) && [ratios.selected, ratios.snapshot.at, ratios.snapshot.checked],
        ]),
    symbols: snapshot ? [] : baseMatches.map((r) => r.symbol),
    blocked:
      snapshot || importing
        ? 'Study filters require the regular scan.'
        : !roomForStudy
          ? 'Remove a stock condition to make room for the study.'
          : error ||
            message ||
            (loading
              ? 'Waiting for quotes.'
              : ratios.loading
                ? 'Waiting for fundamentals.'
                : usesRatios(query) && !baseMatches.length && (!ratios.measured || ratios.error)
                  ? 'Load fundamentals before running this study.'
                  : ''),
  })
  const { active: hasStudy, filtered, readings } = study
  // A quote can add or remove a candidate while the watchlist dialog is
  // open. Do not offer to save a snapshot the scanner has already discarded.
  if (action?.type === 'list' && action.study && action.study !== study.results) {
    setAction(null)
    setStatus('Candidates changed. Rerun the study before saving.')
  }
  const matches = useMemo(
    () => (filtered ? baseMatches.filter((row) => readings.get(row.symbol)?.match) : baseMatches),
    [baseMatches, filtered, readings],
  )
  const pages = Math.ceil(matches.length / 100)
  const shown = snapshot ? matches.slice(page * 100, page * 100 + 100) : matches
  const settings = study.config ? studySettings(study.config) : undefined
  const current = JSON.stringify({ query, sort, study: settings })
  const active = !missingStudy
    ? saved.find(
        (item) => JSON.stringify({ query: item.query, sort: item.sort, study: item.study }) === current,
      )
    : undefined
  const preset = presets.find(
    (item) =>
      JSON.stringify({ query: { ...item.query, scope: query.scope }, sort: item.sort }) === current,
  )
  const scanId = missingStudy
    ? ''
    : active
      ? 'saved:' + active.name
      : preset
        ? 'preset:' + preset.name
        : ''
  // Only a reference to an explicitly saved definition can outlive this
  // editor. An empty reference gates the stock-only results on return, so
  // losing an unsaved or damaged study never silently broadens the search.
  const manual = hasStudy ? (active?.name ?? '') : undefined
  useLayoutEffect(() => {
    if (!snapshot && !missingStudy && session.manual !== manual) persist((old) => ({ ...old, manual }))
  }, [snapshot, missingStudy, session.manual, manual, persist])
  const saveIssue =
    message ||
    study.validation ||
    (hasStudy && !roomForStudy ? 'Remove a stock condition to make room for the study.' : '')
  const count =
    plainCount(query) +
    query.rules.filter(activeRule).length +
    Number(!!query.intersect) +
    Number(!!query.exclude) +
    Number(hasStudy)
  const update = (patch: Partial<Query>) => {
    store((old) => {
      const next = { ...old.query, ...patch }
      if (
        patch.rules &&
        !display.columns?.some(ratioField) &&
        !patch.rules.some((r) => ratioField(r.field))
      ) {
        next.ratioDate = ''
        return { ...old, query: next, sort: ratioField(old.sort.key) ? initialSort : old.sort }
      }
      return { ...old, query: next }
    })
    setStatus('')
  }
  const apply = ({ query, sort, study: definition }: Pick<Saved, 'query' | 'sort' | 'study'>) => {
    study.restore(definition ? studyEditor(definition) : null)
    missing(false)
    setRank(null)
    store((old) => ({ ...old, query, sort }))
    setStatus('')
    if (query.rules.length || query.intersect || query.exclude || definition) setShowFilters(true)
  }
  function sortBy(k: SortKey) {
    store((old) => ({
      ...old,
      sort: { key: k, asc: old.sort.key === k ? !old.sort.asc : k === 'symbol' },
    }))
    setStatus('')
  }
  useEffect(() => {
    const reset = () => setHistory(null)
    document.addEventListener('visibilitychange', reset)
    return () => document.removeEventListener('visibilitychange', reset)
  }, [])
  useEffect(() => {
    if (snapshot) return
    if (
      document.hidden ||
      hasStudy ||
      usesRatios(query) ||
      error ||
      message ||
      !asOf ||
      loading ||
      (source !== 'demo' && Math.abs(now() - asOf) > 90)
    ) {
      setHistory(null)
      return
    }
    const times = new Map<string, number[]>()
    for (const row of rows) {
      if (!canEvaluate(row, query)) continue
      const stamps = relevantTimes(quotes.get(row.symbol)!, query, asOf)
      if (stamps) times.set(row.symbol, stamps)
    }
    setHistory((old) =>
      observe(
        old,
        key,
        asOf,
        [...times.keys()],
        matches.filter((row) => times.has(row.symbol)).map((row) => row.symbol),
        times,
      ),
    )
  }, [key, asOf, rows, matches, message, error, query, loading, snapshot, quotes, source, hasStudy])
  const entered = history?.rule === key && !error && !hasStudy ? history.entered : null
  const selectionInView = matches.some((row) => row.symbol === selected)
  const newlyMatched = matches.filter((row) => entered?.has(row.symbol)).length
  const selectRow = (e: KeyboardEvent<HTMLTableRowElement>, row: Row, index: number) => {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === 'Enter') onOpen(row.symbol, 'Charts')
    else if (e.key === ' ') onSelect(row.symbol)
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const next = index + (e.key === 'ArrowDown' ? 1 : -1)
      if (matches[next]) {
        onSelect(matches[next].symbol)
        const element = e.currentTarget.parentElement?.children[next] as HTMLElement
        element?.focus({ preventScroll: true })
        element?.scrollIntoView({ block: 'nearest' })
      }
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const confirm = (name: string) => {
    if (!action || !name) return false
    if (action.type === 'list') {
      if (!props.onSaveList(name, action.symbols)) return false
      setStatus('Saved ' + action.symbols.length + ' symbols to ' + name)
    } else if (action.type === 'delete') {
      store((old) => ({ ...old, saved: old.saved.filter((item) => item.name !== name) }))
      setStatus('Removed ' + name)
    } else {
      if (
        saved.length >= 24 ||
        saveIssue ||
        active ||
        !!action.manual !== hasStudy ||
        saved.some((item) => item.name.toLowerCase() === name.toLowerCase())
      )
        return false
      const item = { name, query, sort, ...(settings ? { study: settings } : {}) }
      store((old) => ({ ...old, saved: [...old.saved, item] }))
      setStatus('Saved scan · ' + name)
    }
    setAction(null)
    return true
  }
  return (
    <section
      className="dc-root sc-stock"
      aria-label="Stock scanner"
      data-file={snapshot ? true : undefined}
    >
      <div
        className="dc-header"
        onKeyDown={(event) => {
          if (
            event.key === 'Enter' &&
            !event.nativeEvent.isComposing &&
            event.target instanceof HTMLInputElement &&
            props.phone
          )
            event.target.blur()
        }}
      >
        <div className="dc-top">
          {snapshot ? (
            <button
              className="dc-danger"
              aria-label="Clear CSV snapshot"
              onClick={() => switchSource(null)}
            >
              <X size={14} />
              Clear CSV
            </button>
          ) : (
            <Scope {...props} scope={query.scope} onScope={(scope) => update({ scope })} />
          )}
          <select
            aria-label="Load scan"
            value={scanId}
            onChange={(e) => {
              const id = e.target.value
              const item = [...presets, ...saved].find(
                (entry) => (presets.includes(entry) ? 'preset:' : 'saved:') + entry.name === id,
              )
              if (item)
                apply(
                  id.startsWith('preset:')
                    ? { ...item, query: { ...item.query, scope: query.scope } }
                    : item,
                )
            }}
          >
            <option value="" disabled>
              Custom scan
            </option>
            <optgroup label="Presets">
              {presets.map((item) => (
                <option key={item.name} value={'preset:' + item.name}>
                  {item.name}
                </option>
              ))}
            </optgroup>
            {saved.length > 0 && (
              <optgroup label="Saved scans">
                {saved.map((item) => (
                  <option key={item.name} value={'saved:' + item.name}>
                    {item.name}
                    {item.study ? ' · Manual study' : ''}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {!snapshot && (
            <>
              {active && (
                <button
                  type="button"
                  className="dc-icon dc-danger"
                  aria-label="Delete saved scan"
                  title="Delete saved scan"
                  onClick={() => setAction({ type: 'delete', name: active.name })}
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button
                type="button"
                aria-label="Save scan"
                title={
                  saveIssue ||
                  (active
                    ? 'Already saved as ' + active.name
                    : saved.length >= 24
                      ? '24 scans saved · Delete one to add another'
                      : hasStudy
                        ? 'Save as a manual study scan'
                        : 'Save scan')
                }
                disabled={!!saveIssue || !!active || saved.length >= 24}
                onClick={() =>
                  setAction({ type: 'query', manual: hasStudy, custom: settings?.kind === 'custom' })
                }
              >
                <Bookmark size={14} />
                <span className="dc-wide">Save scan</span>
              </button>
              <span className="dc-flex" />
              <button
                type="button"
                className="dc-primary"
                aria-label="Save results as watchlist"
                title={
                  hasStudy && !study.ready
                    ? 'Finish the study and show matches to save a watchlist.'
                    : 'Save results as watchlist'
                }
                disabled={
                  !matches.length || !!message || !!error || loading || (hasStudy && !study.ready)
                }
                onClick={() =>
                  setAction({
                    type: 'list',
                    study: hasStudy ? study.results : undefined,
                    symbols: matches.slice(0, 50).map((row) => row.symbol),
                    count: matches.length,
                  })
                }
              >
                <ListPlus size={15} />
                <span className="dc-wide">Save watchlist</span>
              </button>
            </>
          )}
          <button
            type="button"
            title="Import CSV snapshot"
            aria-label="Import CSV snapshot"
            onClick={() => setImporting(true)}
          >
            <FileUp size={14} />
            <span>CSV</span>
          </button>
        </div>
        {optionWindow && (
          <section className="sc-fundamentals" aria-label="Imported Sizzle Index">
            <div>
              <strong>CSV · Sizzle Index</strong>
              <button
                type="button"
                className="dc-primary"
                onClick={() => {
                  apply(sizzleDefaults(emptyQuery))
                  setRank('sizzle')
                }}
              >
                Top 10 Sizzle
              </button>
              <label>
                Rank
                <select
                  aria-label="Sizzle ranking"
                  value={rank ?? ''}
                  onChange={(e) => {
                    const next = e.target.value as SizzleRank | ''
                    setRank(next || null)
                    go(0)
                    if (next) store((old) => ({ ...old, sort: { key: next, asc: false } }))
                  }}
                >
                  <option value="">All matches</option>
                  {sizzleRanks.map((k) => (
                    <option key={k} value={k}>
                      Top 10 · {sizzleFields[k].label}
                    </option>
                  ))}
                </select>
              </label>
              <span>
                Static · {timestamp(optionWindow.asOf)} · {optionWindow.dates[5]} through{' '}
                {optionWindow.dates[0]}
              </span>
            </div>
            <p>
              Session contracts ÷ prior five-session average. Missing counts or a zero average leave a
              blank. Top 10 defaults require $5 last, 100,000 shares and $35M market cap. Edit limits in
              Filters.
            </p>
          </section>
        )}
        <div className="dc-bar">
          <button
            type="button"
            className="dc-filters"
            aria-expanded={expanded}
            onClick={() => setShowFilters(!expanded)}
          >
            {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            <SlidersHorizontal size={13} />
            Filters{count > 0 ? ' (' + count + ')' : ''}
          </button>
          <button
            type="button"
            className="dc-reset"
            title="Reset filters"
            aria-label="Reset filters"
            onClick={() => apply({ query: { ...emptyQuery, scope: query.scope }, sort: initialSort })}
          >
            <RotateCcw size={13} />
            <span className="dc-wide">Reset</span>
          </button>
          <ResultColumns
            name="Stock Hacker"
            model={display}
            info={
              snapshot
                ? 'Symbol, active filters and the current sort stay visible.'
                : 'Symbol, filters and sort stay visible. Use Filters → Load fundamentals for dated ratios.'
            }
          />
          <span className="dc-flex" />
          <label className="dc-search">
            <Search size={14} />
            <input
              value={query.search}
              maxLength={64}
              enterKeyHint="search"
              spellCheck={false}
              autoCorrect="off"
              placeholder={props.phone ? 'Search' : 'Find symbol or name'}
              aria-label="Find symbol or name"
              onChange={(e) => update({ search: e.target.value })}
            />
            {query.search && (
              <button type="button" aria-label="Clear search" onClick={() => update({ search: '' })}>
                <X size={12} />
              </button>
            )}
          </label>
        </div>
        {expanded && (
          <>
            <div className="dc-criteria">
              {criteria.map((item) => (
                <div
                  key={item.name}
                  className="dc-criterion"
                  title={
                    item.name === 'Spread (%)' ? 'Bid-ask difference divided by midpoint' : undefined
                  }
                >
                  <span>{item.name}</span>
                  <div>
                    {item.fields.map((k) => {
                      const label = k.endsWith('Min') ? 'Min' : 'Max'
                      return (
                        <input
                          key={k}
                          value={query[k]}
                          placeholder={label}
                          maxLength={20}
                          inputMode={k.startsWith('pct') ? 'text' : 'decimal'}
                          enterKeyHint="done"
                          aria-label={label + ' ' + item.name}
                          onChange={(e) => update({ [k]: e.target.value.trim() })}
                        />
                      )
                    })}
                  </div>
                  <Histogram
                    rows={rows}
                    read={(r) => stockMetric(r, item.metric)}
                    label={item.name}
                    min={item.metric === 'spread' ? '' : query[item.fields[0]]}
                    max={item.metric === 'volume' ? '' : query[item.fields.at(-1)!]}
                    select={(bounds) =>
                      update(
                        Object.fromEntries(
                          item.fields.map((k) => [k, k.endsWith('Min') ? bounds.min : bounds.max]),
                        ),
                      )
                    }
                  />
                </div>
              ))}
            </div>
            {!snapshot && (
              <div className="sc-sets">
                {(['intersect', 'exclude'] as const).map((field) => (
                  <label key={field}>
                    {field === 'intersect' ? 'Intersect with' : 'Exclude'}
                    <select value={query[field]} onChange={(e) => update({ [field]: e.target.value })}>
                      <option value="">No list</option>
                      {query[field] && !lists.some((l) => l.name === query[field]) && (
                        <option disabled value={query[field]}>
                          Missing · {query[field]}
                        </option>
                      )}
                      {lists.map((l) => (
                        <option key={l.name} value={l.name}>
                          {l.name} ({l.symbols.length})
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                {!hasStudy && (
                  <button
                    type="button"
                    aria-label="Add Study filter"
                    onClick={() => {
                      study.add()
                      missing(false)
                      setStatus('')
                    }}
                    disabled={!roomForStudy}
                  >
                    <Plus size={13} />
                    Study
                  </button>
                )}
                <span className="sc-explain">
                  Each histogram counts its own matches before other filters.
                </span>
              </div>
            )}
            <RangeEditor
              label="Stock conditions"
              fields={optionWindow ? fileFields : snapshot ? quoteFields : providerFields}
              extra={
                optionWindow
                  ? { label: 'Sizzle', fields: Object.keys(sizzleFields) as SizzleField[] }
                  : snapshot
                    ? undefined
                    : { label: 'Fundamental', fields: Object.keys(ratioFields) as RatioField[] }
              }
              measure={stockMetric}
              rows={rows}
              limit={stockLimit - plainCount(query) - Number(hasStudy)}
              rules={query.rules}
              update={(rules) => update({ rules })}
            />
            {withRatios && (
              <FundamentalFilters
                result={ratios}
                date={query.ratioDate}
                pick={(ratioDate) => update({ ratioDate })}
              />
            )}
            {hasStudy && <StockStudy model={study} />}
          </>
        )}
        {hasStudy && !expanded && <StudyCaption model={study} expand={() => setShowFilters(true)} />}
        {withRatios && !expanded && (
          <button type="button" className="sc-ratio-caption" onClick={() => setShowFilters(true)}>
            {ratios.loading
              ? 'Loading ratios…'
              : ratios.snapshot.checked
                ? (ratios.selected || 'Ratios') +
                  ' · ' +
                  ratios.measured +
                  ' / ' +
                  ratios.total +
                  ' complete · Edit filters'
                : 'Show filters to load fundamentals'}
          </button>
        )}
      </div>
      {!snapshot && (
        <ScanAlerts
          feed={props}
          saved={saved}
          change={(name, alert) =>
            persist((old) => ({
              ...old,
              saved: old.saved.map((s) =>
                s.name === name && !s.study && !usesRatios(s.query) ? { ...s, alert } : s,
              ),
            }))
          }
          apply={apply}
        />
      )}
      <div className="dc-results">
        <strong>
          {matches.length}{' '}
          {hasStudy && !filtered
            ? matches.length === 1
              ? 'candidate'
              : 'candidates'
            : matches.length === 1
              ? 'match'
              : 'matches'}
        </strong>
        {filtered && study.next > 0 && <span>Partial study</span>}
        {newlyMatched > 0 && <span className="dc-new">{newlyMatched} new</span>}
        {status &&
          (!status.startsWith('Saved scan · ') ||
            (!failed && status === 'Saved scan · ' + active?.name)) && (
            <span className="dc-notice" role="status">
              {status}
            </span>
          )}
        <span className="dc-flex" />
        {snapshot ? (
          <div className="dc-status">
            <strong>Local CSV · {total} rows · Static</strong>
            {pages > 1 && (
              <>
                <button
                  disabled={!page}
                  aria-label="Previous snapshot page"
                  onClick={() => go(page - 1)}
                >
                  <ChevronLeft size={14} />
                </button>
                {page + 1} / {pages}
                <button
                  disabled={page === pages - 1}
                  aria-label="Next snapshot page"
                  onClick={() => go(page + 1)}
                >
                  <ChevronRight size={14} />
                </button>
              </>
            )}
          </div>
        ) : (
          <Snapshot {...props} covered={rows.length} total={total} failed={failed} />
        )}
      </div>
      {message || !matches.length ? (
        <div className="dc-empty" role="status">
          {message ||
            (filtered
              ? 'No study matches in the checked symbols. Choose Show all candidates to inspect values.'
              : '') ||
            (loading
              ? 'Loading quotes…'
              : error ||
                (usesRatios(query) && !ratios.measured
                  ? ratios.loading
                    ? 'Loading fundamentals…'
                    : ratios.error ||
                      (!ratios.total
                        ? 'No covered companies in this selection.'
                        : !ratios.snapshot.checked
                          ? 'Load fundamentals to check these filters.'
                          : 'No complete observations for these filters on this date.')
                  : '') ||
                (!total
                  ? 'This list is empty.'
                  : !rows.length
                    ? 'No covered quotes with last prices.'
                    : 'No symbols match the active filters.'))}
          {missingStudy && (
            <button type="button" onClick={() => missing(false)}>
              Use stock filters only
            </button>
          )}
        </div>
      ) : (
        <div className="dc-table" key={snapshot ? JSON.stringify([page, current]) : 'main'}>
          <table aria-label="Scan results">
            <thead>
              <tr>
                {keys.map((k) => (
                  <Fragment key={k}>
                    <th aria-sort={sort.key === k ? (sort.asc ? 'ascending' : 'descending') : 'none'}>
                      <button
                        type="button"
                        title={k === 'spread' ? 'Bid-ask difference as percent of midpoint' : column(k)}
                        onClick={() => sortBy(k)}
                      >
                        {useClose && k === 'last'
                          ? 'Close'
                          : useClose && k === 'lastTime'
                            ? 'Session'
                            : column(k)}
                        {sort.key === k && (sort.asc ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                      </button>
                    </th>
                    {k === 'symbol' && !!readings.size && (
                      <>
                        <th>Study value</th>
                        <th>Study result</th>
                        <th>Last bar</th>
                        <th>First bar</th>
                      </>
                    )}
                  </Fragment>
                ))}
                {!snapshot && <th>Open</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((row, index) => {
                const isNew = entered?.get(row.symbol)
                return (
                  <tr
                    key={row.symbol}
                    tabIndex={
                      snapshot
                        ? undefined
                        : selected === row.symbol || (!selectionInView && index === 0)
                          ? 0
                          : -1
                    }
                    aria-selected={snapshot ? undefined : row.symbol === selected}
                    onClick={snapshot ? undefined : () => onSelect(row.symbol)}
                    onDoubleClick={
                      snapshot
                        ? undefined
                        : (e) => {
                            if (!(e.target as HTMLElement).closest('button'))
                              onOpen(row.symbol, 'Charts')
                          }
                    }
                    onKeyDown={snapshot ? undefined : (e) => selectRow(e, row, index)}
                  >
                    {keys.map((k) => (
                      <Fragment key={k}>
                        <td
                          className={k === 'pct' || k === 'delta' ? 'dc-' + tone(row[k]) : undefined}
                          title={
                            k === 'symbol'
                              ? companyOf(row.symbol)
                              : k === 'lastTime'
                                ? snapshot
                                  ? timestamp(row.lastTime)
                                  : (quotes.get(row.symbol)?.closeDate ?? timestamp(row.lastTime))
                                : k === 'volume'
                                  ? row.volume?.toLocaleString('en-US')
                                  : undefined
                          }
                        >
                          {k === 'lastTime' && useClose
                            ? quotes.get(row.symbol)?.closeDate
                            : valueFor(row, k)}
                          {k === 'symbol' && isNew && (
                            <small title={'Entered at ' + timestamp(isNew)}>NEW</small>
                          )}
                        </td>
                        {k === 'symbol' && !!readings.size && study.config && (
                          <StudyCells reading={readings.get(row.symbol)} config={study.config} />
                        )}
                      </Fragment>
                    ))}
                    {!snapshot && (
                      <td>
                        <OpenActions symbol={row.symbol} onOpen={onOpen} />
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {importing && <FileImport cancel={() => setImporting(false)} accept={switchSource} />}
      {action && (
        <SaveDialog
          action={action}
          taken={action.type === 'list' ? lists.map((l) => l.name) : saved.map((s) => s.name)}
          onCancel={() => setAction(null)}
          onConfirm={confirm}
        />
      )}
    </section>
  )
}
