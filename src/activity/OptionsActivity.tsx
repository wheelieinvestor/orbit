import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ListFilter, RefreshCw } from 'lucide-react'
import {
  activityIssue,
  activityKinds,
  activityPageLimit,
  activitySymbolLimit,
  activityParams,
  sameActivity,
  type ActivitySelection,
  type OptionActivity,
  type OptionPrint,
} from '../../shared/activity.ts'
import type { DataResponse } from '../../shared/model.ts'
import { client, get, marketUrl } from '../lib/data.ts'
import { compact, money, now, timestamp, tradingDay, unitPrice } from '../lib/format.ts'
import { PrintDetails, type ActivityProps } from './PrintDetails.tsx'
import {
  activityTotals,
  columns,
  contractLabel,
  dte,
  emptyFilters,
  invalidFilters,
  ratio,
  visibleRows,
  type Column,
  type Sort,
} from './model.ts'
import { Grouped } from './Grouped.tsx'
import './activity.css'

const entries = Object.entries(columns) as [Column, string][]
const phoneKeys: Column[] = ['symbol', 'contract', 'size', 'price', 'value', 'clock', 'kind']
const compactEntries = [
  ...phoneKeys.map((k) => [k, columns[k]] as [Column, string]),
  ...entries.filter(([k]) => !phoneKeys.includes(k)),
]
const single = (symbol: string): ActivitySelection => ({
  feed: 'board',
  symbols: [symbol],
  from: '',
  to: '',
  page: 0,
})
const count = (v: number | null) => v?.toLocaleString('en-US') ?? '—'
function cell(p: OptionPrint, k: Column) {
  switch (k) {
    case 'clock':
      return p.day.slice(5).replace('-', '/') + '/' + p.day.slice(2, 4) + ' ' + p.time
    case 'contract':
      return <span className={'oa-' + p.contract.right}>{contractLabel(p)}</span>
    case 'bid':
    case 'ask':
    case 'price':
    case 'spot':
      return unitPrice(p[k])
    case 'value':
      return money(p.value)
    case 'ratio':
      return ratio(p)?.toFixed(2) ?? '—'
    case 'dte':
      return dte(p)
    case 'size':
    case 'volume':
    case 'interest':
    case 'trades':
      return count(p[k])
    default:
      return p[k] ?? '—'
  }
}
function Tape({
  rows,
  sort,
  order,
  inspect,
  unusual,
  phone,
}: {
  phone: boolean
  rows: OptionPrint[]
  sort: Sort
  order: (s: Sort) => void
  inspect: (p: OptionPrint) => void
  unusual: boolean
}) {
  const [active, select] = useState(0)
  const body = useRef<HTMLTableSectionElement>(null)
  const shown = (phone ? compactEntries : entries).filter(
    ([k]) => !unusual || !['execution', 'volume', 'interest', 'ratio', 'trades', 'venue'].includes(k),
  )
  return (
    <div className="oa-scroll" tabIndex={0} aria-label="Scroll activity table">
      <table aria-label="Options activity prints">
        <thead>
          <tr>
            {shown.map(([k, title]) => (
              <th
                key={k}
                aria-sort={sort.field === k ? (sort.ascending ? 'ascending' : 'descending') : undefined}
              >
                <button
                  onClick={() =>
                    order({
                      field: k,
                      ascending:
                        sort.field === k
                          ? !sort.ascending
                          : ['symbol', 'contract', 'kind', 'venue', 'execution'].includes(k),
                    })
                  }
                >
                  {k === 'price' && unusual ? 'Avg price' : title}
                  {sort.field === k &&
                    (sort.ascending ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody ref={body}>
          {rows.map((p, i) => (
            <tr key={i} onClick={() => inspect(p)}>
              {shown.map(([k]) => (
                <td key={k}>
                  {k === 'symbol' ? (
                    <button
                      tabIndex={i === Math.min(active, rows.length - 1) ? 0 : -1}
                      onFocus={() => select(i)}
                      aria-label={'Inspect ' + p.contract.code + ' at ' + p.time}
                      onKeyDown={(e) => {
                        if (!['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
                        e.preventDefault()
                        const next =
                          e.key === 'Home'
                            ? 0
                            : e.key === 'End'
                              ? rows.length - 1
                              : i + (e.key === 'ArrowDown' ? 1 : -1)
                        body.current?.rows[next]?.querySelector('button')?.focus()
                      }}
                    >
                      {p.symbol}
                    </button>
                  ) : (
                    cell(p, k)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function OptionsActivity(props: ActivityProps) {
  return <Desk {...props} key={props.source + ':' + props.selected} />
}
function Desk({
  source,
  selected,
  phone,
  lists,
  onOpen,
  onOpenChain,
  onOpenContracts,
  asOf,
}: ActivityProps) {
  const demo = source === 'demo'
  const today = tradingDay(demo && asOf ? asOf : now())
  const [scope, setScope] = useState('symbol')
  const [custom, setCustom] = useState(selected)
  const [from, chooseFrom] = useState('')
  const [to, chooseTo] = useState('')
  const [expand, showFilters] = useState(false)
  const [filters, filter] = useState(emptyFilters)
  const [sort, order] = useState<Sort>({ field: 'clock', ascending: false })
  const [detail, inspect] = useState<OptionPrint | null>(null)
  const [request, load] = useState<ActivitySelection | null>(() => (demo ? single(selected) : null))
  const [paused, pause] = useState(false)
  const [grouped, groupBy] = useState(false)
  const [contract, drill] = useState<string | null>(null)
  const delayed = scope === 'unusual'
  const group = lists.find((list) => 'list:' + list.name === scope)
  const symbols =
    scope === 'all'
      ? []
      : scope === 'custom'
        ? custom
            .trim()
            .toUpperCase()
            .split(/[,\s]+/)
            .filter(Boolean)
        : (group?.symbols ?? [selected])
  const draft: ActivitySelection = {
    feed: delayed ? 'unusual' : 'board',
    symbols,
    from: delayed ? '' : from,
    to: delayed ? '' : to,
    page: 0,
  }
  const issue =
    scope !== 'all' && (!symbols.length || (scope.startsWith('list:') && !group))
      ? 'Choose tickers or a non-empty list.'
      : activityIssue(draft, today)
  const changed = !request || !sameActivity({ ...request, page: 0 }, draft)
  const path = marketUrl(source, 'options-activity', activityParams(request ?? single(selected)))
  const query = useQuery({
    queryKey: ['activity', source, path],
    enabled: !!request,
    retry: false,
    staleTime: demo ? Infinity : 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const response = await get<DataResponse<OptionActivity>>(path, signal)
      if (
        !request ||
        response?.source !== source ||
        !Number.isFinite(response.at) ||
        !Array.isArray(response.data?.prints) ||
        !response.data.selection ||
        !sameActivity(response.data.selection, request)
      )
        throw Error('The activity response did not match the requested source or tickers.')
      return response
    },
  })
  const busy = query.isFetching
  const cancel = () => {
    void client.cancelQueries({ queryKey: ['activity', source, path], exact: true })
    load(null)
    pause(true)
  }
  useEffect(() => {
    function stop() {
      if (!demo && busy) {
        void client.cancelQueries({ queryKey: ['activity', source, path], exact: true })
        load(null)
        pause(true)
      }
    }
    const hidden = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('aries:disconnect', stop)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('aries:disconnect', stop)
    }
  }, [busy, demo, path, source])
  const submit = (page: number) => {
    if (busy || issue || document.hidden) return
    pause(false)
    inspect(null)
    drill(null)
    const plan = { ...draft, page }
    if (request && sameActivity(request, plan)) void query.refetch()
    else load(plan)
  }
  const data = busy || changed || query.error ? null : query.data?.data
  const matches = data ? visibleRows(data.prints, filters, sort) : []
  const shown =
    grouped && contract ? matches.filter((p) => p.symbol + '|' + p.contract.code === contract) : matches
  const tape = (
    <Tape
      key={path}
      rows={shown}
      order={order}
      sort={sort}
      inspect={inspect}
      unusual={delayed}
      phone={phone}
    />
  )
  const totals = activityTotals(shown)
  const invalid = invalidFilters(filters)
  const selectedFilters = Object.entries(filters).filter(
    ([k, v]) => v !== emptyFilters[k as keyof typeof filters],
  ).length
  const controls = expand || !!from || !!to
  return (
    <section className="oa" aria-label="Options activity">
      <form
        className="oa-bar"
        onSubmit={(e) => {
          e.preventDefault()
          submit(changed ? 0 : (request?.page ?? 0))
        }}
      >
        <select
          aria-label="Activity scope"
          disabled={busy}
          value={scope}
          onChange={(e) => {
            setScope(e.target.value)
            if (e.target.value === 'unusual') {
              filter({ ...filters, execution: 'All', minRatio: '' })
              order({ field: 'clock', ascending: false })
            }
          }}
        >
          <option value="symbol">{selected} · Activity</option>
          <option value="unusual">{selected} · Unusual (delayed)</option>
          <option value="all">All tickers</option>
          <option value="custom">Custom list</option>
          {lists.map((list) => (
            <option
              key={list.name}
              value={'list:' + list.name}
              disabled={list.symbols.length > activitySymbolLimit || !list.symbols.length}
            >
              {list.name} · {list.symbols.length}
            </option>
          ))}
        </select>
        {scope === 'custom' && (
          <input
            aria-label="Activity tickers"
            placeholder="NVDA, AAPL"
            maxLength={350}
            disabled={busy}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
        )}
        {busy ? (
          <button
            key="stop"
            type="button"
            onClick={(e) => {
              e.preventDefault()
              cancel()
            }}
          >
            Stop
          </button>
        ) : (
          <button disabled={!!issue} className="oa-load" type="submit">
            <RefreshCw size={12} />
            {changed ? 'Load' : 'Refresh'}
          </button>
        )}
        <button
          type="button"
          aria-expanded={expand}
          aria-label="Activity filters"
          onClick={() => showFilters(!expand)}
        >
          <ListFilter size={14} />
          Filters{selectedFilters ? ' · ' + selectedFilters : ''}
        </button>
        <button
          type="button"
          aria-pressed={grouped}
          onClick={() => {
            drill(null)
            groupBy(!grouped)
          }}
        >
          By contract
        </button>
        <span className="oa-source">
          {demo
            ? 'Simulated · Dec 17, 2026'
            : delayed
              ? 'Aries · Delayed · ET'
              : 'Aries · May be delayed · Provider time'}
        </span>
      </form>
      {controls && !delayed && (
        <div className="oa-range">
          <span>Request dates</span>
          <label>
            From
            <input
              type="date"
              max={today}
              value={from}
              disabled={busy}
              onChange={(e) => chooseFrom(e.target.value)}
            />
          </label>
          <label>
            To
            <input
              type="date"
              max={today}
              value={to}
              disabled={busy}
              onChange={(e) => chooseTo(e.target.value)}
            />
          </label>
          <button
            disabled={busy || (!from && !to)}
            onClick={() => {
              chooseFrom('')
              chooseTo('')
            }}
          >
            Latest
          </button>
        </div>
      )}
      {expand && (
        <div className="oa-filters">
          <label>
            Find
            <input
              maxLength={24}
              placeholder="Ticker or OCC"
              value={filters.symbol}
              onChange={(e) => filter({ ...filters, symbol: e.target.value })}
            />
          </label>
          {(['right', 'kind', 'execution'] as const).map((k) =>
            k === 'execution' && delayed ? null : (
              <label key={k}>
                {k === 'right' ? 'Right' : k === 'kind' ? 'Activity' : 'Est. execution'}
                <select value={filters[k]} onChange={(e) => filter({ ...filters, [k]: e.target.value })}>
                  {[
                    'All',
                    ...(k === 'right'
                      ? ['Call', 'Put']
                      : k === 'kind'
                        ? activityKinds
                        : ['Bid', 'Ask', 'Mid']),
                  ].map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </label>
            ),
          )}
          {(['minSize', 'minValue', 'minRatio', 'maxDte'] as const).map((k) =>
            k === 'minRatio' && delayed ? null : (
              <label key={k}>
                {
                  {
                    minSize: 'Min contracts',
                    minValue: 'Min value ($)',
                    minRatio: 'Min vol / OI',
                    maxDte: 'Max DTE',
                  }[k]
                }
                <input
                  placeholder="Any"
                  maxLength={14}
                  inputMode={k === 'minSize' || k === 'maxDte' ? 'numeric' : 'decimal'}
                  value={filters[k]}
                  onChange={(e) => filter({ ...filters, [k]: e.target.value })}
                />
              </label>
            ),
          )}
          <button onClick={() => filter(emptyFilters)}>Clear filters</button>
        </div>
      )}
      {!!issue && (
        <p className="oa-note" role="alert">
          {issue}
        </p>
      )}
      {!issue && invalid && (
        <p className="oa-note" role="alert">
          Use positive numbers or zero. Contract counts and days must be whole numbers.
        </p>
      )}
      {!issue && !busy && changed && (
        <p className="oa-note" role="status">
          {paused ? 'Activity stopped. ' : ''}Select Load for{' '}
          {delayed ? 'delayed trades in ' + selected : 'up to 100 activity records per page'}. Each
          request reads one page.
        </p>
      )}
      {!changed && query.error && !busy && (
        <p className="oa-note" role="alert">
          {query.error.message}
        </p>
      )}
      {busy && (
        <p className="oa-note" role="status">
          Loading options activity…
        </p>
      )}
      {data && request && (
        <>
          <div className="oa-metrics" aria-label="Filtered page totals">
            <span>
              Showing{' '}
              <b>
                {shown.length} / {data.prints.length}
              </b>
            </span>
            <span>
              Call size <b className="oa-Call">{count(totals.calls)}</b>
            </span>
            <span>
              Put size <b className="oa-Put">{count(totals.puts)}</b>
            </span>
            <span>
              Put / call <b>{totals.ratio?.toFixed(2) ?? '—'}</b>
            </span>
            <span title={money(totals.value)}>
              Reported value <b>{totals.value === null ? '—' : '$' + compact(totals.value)}</b>
              {totals.count !== shown.length ? ' (' + totals.count + ' priced)' : ''}
            </span>
          </div>
          {data.skipped > 0 && (
            <p className="oa-note" role="status">
              {data.skipped} invalid or duplicate records omitted.
            </p>
          )}
          {grouped && contract && (
            <div className="oa-metrics">
              <button onClick={() => drill(null)}>Back to contracts</button>
              <span>{contract.split('|')[1]}</span>
            </div>
          )}
          {shown.length ? (
            grouped && !contract ? (
              <Grouped rows={shown} open={drill} />
            ) : (
              tape
            )
          ) : !invalid ? (
            <p className="oa-note" role="status">
              {data.prints.length
                ? 'No prints match these filters.'
                : 'No activity returned for this selection.'}
            </p>
          ) : null}
          <div className="oa-foot">
            {!delayed && (
              <div className="oa-pages">
                <button
                  aria-label="Previous activity page"
                  disabled={!request.page}
                  onClick={() => submit(request.page - 1)}
                >
                  <ChevronLeft size={14} />
                </button>
                Page {request.page + 1}
                <button
                  aria-label="Next activity page"
                  disabled={!data.more || request.page + 1 >= activityPageLimit}
                  onClick={() => submit(request.page + 1)}
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
            <span>
              {delayed && data.more
                ? 'Partial first page. '
                : request.page + 1 === activityPageLimit && data.more
                  ? 'Page limit reached. Narrow the dates. '
                  : ''}
              Totals cover visible prints on this page.{' '}
              {demo ? 'Simulated times in ET.' : 'Read ' + timestamp(query.data?.at) + '.'}
            </span>
          </div>
        </>
      )}
      {detail && (
        <PrintDetails
          print={detail}
          unusual={delayed}
          source={source}
          onOpen={onOpen}
          onOpenContracts={onOpenContracts}
          onOpenChain={onOpenChain}
          asOf={asOf || query.data?.at || 0}
          close={() => inspect(null)}
        />
      )}
    </section>
  )
}
