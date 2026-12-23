import { useMemo, useState, useLayoutEffect, useRef, useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import {
  difference,
  movePercent,
  surprise,
  type Announcement,
  type CashFlow,
  type CompanyBlock,
  type CompanyResponse,
  type DailyMove,
  type FiscalPeriod,
  type Income,
} from '../../shared/company.ts'
import type { Quote, Source } from '../../shared/model.ts'
import { indices, names } from '../../shared/symbols.ts'
import { get } from '../lib/data.ts'
import { compact, price, signed, timestamp, tone, unitPrice } from '../lib/format.ts'
import { groupOf } from '../discovery/market.ts'
import { sampleLabels } from '../discovery/industry.ts'
import { rememberProfile } from '../discovery/useIndustries.ts'
import { Valuation } from '../research/Valuation.tsx'
import './company.css'

type Props = { source: Source; symbol: string; view: 'Fundamentals' | 'Earnings'; quote?: Quote }
type Value = number | null
const number = (n: Value) => (n === null ? '—' : n.toLocaleString('en-US', { maximumFractionDigits: 4 }))
const pct = (n: Value) => (n === null ? '—' : price(n) + '%')
const ready = <T,>(data: T): CompanyBlock<T> => ({ status: 'ready', data })
const shortYear = (year: number) => String(year).slice(-2)
function label(p: FiscalPeriod) {
  return p.quarter ? 'Q' + p.quarter + ' ’' + shortYear(p.year) : 'FY ' + p.year
}
function dateLabel(day: string) {
  return new Date(day).toLocaleDateString('en-US', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
const message = (b: CompanyBlock<unknown>) =>
  b.status === 'restricted'
    ? 'This feed needs additional Aries permissions.'
    : b.status === 'unavailable'
      ? 'Feed unavailable. Try refreshing.'
      : 'No matching data for this period.'

// An explicit sample set keeps stocks, funds and unknown symbols distinct. No live
// quote or provider result is used to generate these illustrative financials.
function sample(symbol: string): CompanyResponse | undefined {
  const group = groupOf(symbol)
  if (!Object.hasOwn(names, symbol) || ['Funds', 'Sector ETFs', 'Other', 'Indices'].includes(group))
    return
  const seed = [...symbol].reduce((sum, c) => sum + c.charCodeAt(0), 0)
  const income: Income[] = [],
    cash: CashFlow[] = [],
    earnings: Announcement[] = []
  const moves: Record<string, DailyMove> = {}
  const add = (year: number, quarter: number | null, index: number) => {
    const period = year + ['-12-31', '-03-31', '-06-30', '-09-30', '-12-31'][quarter ?? 0]
    const filed = new Date(Date.parse(period) + 35 * 86400000).toISOString().slice(0, 10)
    const revenue = Math.round((13 + (seed % 17)) * (1 + index * 0.07) * 1e9) * (quarter ? 1 : 4)
    const net = Math.round(revenue * (0.17 + 0.044 * Math.sin(index + seed)))
    const dilutedShares = (1 + (seed % 10)) * 1e9
    const p = { year, quarter, period, filed }
    const dilutedEPS = +(net / dilutedShares).toFixed(2)
    income.push({
      ...p,
      revenue,
      gross: revenue * 0.54,
      operating: net * 1.2,
      net,
      ebitda: net * 1.36,
      research: revenue * 0.14,
      dilutedEPS,
      dilutedShares,
    })
    cash.push({
      ...p,
      operatingCash: net * 1.19,
      capex: -net * 0.15,
      investing: -net * 0.23,
      financing: -net * 0.8,
      change: net * 0.16,
      dividends: -net * 0.12,
    })
    if (!quarter) return
    const date = [
      '2024-11-05',
      '2025-02-04',
      '2025-05-06',
      '2025-08-05',
      '2025-11-04',
      '2026-02-04',
      '2026-05-05',
      '2026-08-04',
      '2026-11-03',
    ][index]
    const surprise = Math.sin(seed + index * 1.6) * 0.09 + 0.035
    earnings.unshift({
      date,
      year,
      quarter,
      session: 'After close',
      eps: dilutedEPS,
      epsEstimate: +(dilutedEPS * (1 - surprise)).toFixed(2),
      revenue,
      revenueEstimate: Math.round(revenue * (1 - surprise * 0.35)),
    })
    if (index > 4) {
      const prior = 76 + (seed % 75) + index * 4
      moves[date] = {
        from: date,
        to: new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10),
        prior,
        close: +(prior * (1 + Math.sin(index * 2.9 + seed) * 0.05)).toFixed(2),
      }
    }
  }
  for (let i = 0; i < 9; i++) add(2024 + Math.floor((i + 2) / 4), ((i + 2) % 4) + 1, i)
  for (let year = 2020; year <= 2025; year++) add(year, null, year - 2020)
  earnings.unshift({
    date: '2027-02-03',
    year: 2026,
    quarter: 4,
    session: 'After close',
    eps: null,
    epsEstimate: earnings[0].epsEstimate,
    revenue: null,
    revenueEstimate: earnings[0].revenueEstimate,
  })
  return {
    source: 'demo',
    symbol,
    today: '2026-12-17',
    checked: Date.parse('2026-12-17T20:42:00Z') / 1000,
    profile: ready({
      name: names[symbol],
      sector: sampleLabels.get(symbol)?.sector ?? '',
      industry: sampleLabels.get(symbol)?.industry ?? '',
      description: 'These sample filings, estimates and price moves are fictional.',
      location: '',
      employees: null,
      ipo: '',
      currency: 'USD',
      estimateCurrency: 'USD',
      exchange: '',
    }),
    metrics: ready({ low: 46 + (seed % 38), high: 220 + (seed % 82), beta: 0.74 + (seed % 130) / 100 }),
    income: ready(income.reverse()),
    cash: ready(cash.reverse()),
    earnings: ready(earnings),
    moves: ready(moves),
  }
}

type Point = { key: string; name: string; actual: Value; estimate?: Value }
function Trend({
  points,
  selected,
  select,
  format,
  series,
}: {
  points: Point[]
  selected: string
  select: (key: string) => void
  format: (n: Value) => string
  series: string
}) {
  const values = points
    .flatMap((p) => [p.actual, p.estimate])
    .filter((v): v is number => typeof v === 'number')
  const viewport = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = viewport.current
    const chosen = box?.querySelector<HTMLElement>('button[aria-pressed="true"]')
    if (!box || !chosen) return
    const frame = box.getBoundingClientRect()
    const item = chosen.getBoundingClientRect()
    if (item.right > frame.right) box.scrollLeft += item.right - frame.right
    else if (item.left < frame.left) box.scrollLeft -= frame.left - item.left
  }, [selected, series, values.length])
  if (!values.length) return <p className="co-note">No values available for {series}.</p>
  const high = Math.max(0, ...values),
    low = Math.min(0, ...values),
    range = high - low || 1,
    zero = (-low / range) * 100
  const bar = (v: Value | undefined, kind: string) =>
    v == null ? null : (
      <span
        className={kind}
        style={{
          bottom: zero + (Math.min(0, v) / range) * 100 + '%',
          height: Math.max(1, (Math.abs(v) / range) * 100) + '%',
        }}
      />
    )
  return (
    <div ref={viewport} className="co-trend" role="group" aria-label={series + ' by period'}>
      {points.map((p) => {
        const desc =
          p.name +
          ' · ' +
          series +
          ' ' +
          format(p.actual) +
          (p.estimate !== undefined ? ' · Estimate ' + format(p.estimate) : '')
        return (
          <button
            key={p.key}
            type="button"
            title={desc}
            aria-label={desc}
            aria-pressed={selected === p.key}
            onClick={() => select(p.key)}
          >
            <b>{format(p.actual)}</b>
            <span className="co-bars">
              <i style={{ bottom: zero + '%' }} />
              {bar(p.actual, 'co-actual')}
              {bar(p.estimate, 'co-estimate')}
            </span>
            <span>{p.name}</span>
          </button>
        )
      })}
    </div>
  )
}

function Overview({ data }: { data: CompanyResponse }) {
  const p = data.profile.data,
    m = data.metrics.data
  return (
    <div className="co-overview">
      <div>
        <strong>{p?.name ?? data.symbol}</strong>
        <span>{p ? [p.sector, p.industry].filter(Boolean).join(' · ') : message(data.profile)}</span>
        {p && (
          <details>
            <summary>Company profile</summary>
            <p>{p.description || 'Description unavailable.'}</p>
            <p>
              {[
                p.exchange,
                p.location,
                p.ipo && 'IPO ' + p.ipo,
                p.employees && number(p.employees) + ' employees',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </details>
        )}
      </div>
      {m ? (
        <div className="co-metrics">
          <span>
            52-week range
            <b>
              {price(m.low)} – {price(m.high)}
            </b>
          </span>
          <span>
            Beta<b>{price(m.beta)}</b>
          </span>
        </div>
      ) : (
        <small>Metrics · {message(data.metrics)}</small>
      )}
    </div>
  )
}
type Column = { period: FiscalPeriod; income?: Income; cash?: CashFlow }
function columns(data: CompanyResponse, annual: boolean) {
  const map = new Map<string, Column>()
  for (const rows of [data.income.data ?? [], data.cash.data ?? []]) {
    for (const item of rows) {
      if ((item.quarter === null) !== annual) continue
      const key = label(item)
      // Keep the primary period's dates when the provider supplies an
      // unmatched cash-flow statement for the same fiscal quarter.
      if (map.has(key) && map.get(key)?.period.period !== item.period) continue
      const col = map.get(key) ?? { period: item }
      if ('revenue' in item) col.income = item
      else col.cash = item
      map.set(key, col)
    }
  }
  return [...map.values()].sort((a, b) => b.period.period.localeCompare(a.period.period)).slice(0, 8)
}
const margin = (n: Value, r: Value) => (n !== null && r !== null && r > 0 ? (100 * n) / r : null)
const moneyFields = [
  ['Revenue', (c: Column) => c.income?.revenue],
  ['Gross profit', (c: Column) => c.income?.gross],
  ['Operating income', (c: Column) => c.income?.operating],
  ['Net income', (c: Column) => c.income?.net],
  ['EBITDA', (c: Column) => c.income?.ebitda],
  ['R&D', (c: Column) => c.income?.research],
  ['Diluted EPS', (c: Column) => c.income?.dilutedEPS, unitPrice],
  ['Diluted shares', (c: Column) => c.income?.dilutedShares],
  ['Gross margin', (c: Column) => margin(c.income?.gross ?? null, c.income?.revenue ?? null), pct],
  ['Net margin', (c: Column) => margin(c.income?.net ?? null, c.income?.revenue ?? null), pct],
  ['Operating cash', (c: Column) => c.cash?.operatingCash],
  ['Capex', (c: Column) => c.cash?.capex],
  ['Investing cash', (c: Column) => c.cash?.investing],
  ['Financing cash', (c: Column) => c.cash?.financing],
  ['Dividends', (c: Column) => c.cash?.dividends],
  ['Cash change', (c: Column) => c.cash?.change],
] as const satisfies readonly (readonly [
  string,
  (col: Column) => Value | undefined,
  ((n: Value) => string)?,
])[]
function Financials({ data, quote }: { data: CompanyResponse; quote?: Quote }) {
  const [model, showModel] = useState(false)
  const [annual, change] = useState(false),
    [period, pick] = useState(''),
    [index, plot] = useState(0)
  const cols = columns(data, annual)
  const [name, read, format = compact] = moneyFields[index]
  const selected = cols.find(({ period: p }) => label(p) === period) ?? cols[0]
  const chosen = selected ? label(selected.period) : ''
  const value = selected ? (read(selected) ?? null) : null
  const lastYear =
    selected &&
    cols.find(
      ({ period: p }) => p.year === selected.period.year - 1 && p.quarter === selected.period.quarter,
    )
  const prior = lastYear ? (read(lastYear) ?? null) : null
  const growth = surprise(value, prior)
  return (
    <>
      <Overview data={data} />
      {model && <Valuation data={data} quote={quote} close={() => showModel(false)} />}
      <section>
        <header>
          <h3>By the numbers</h3>
          <button type="button" onClick={() => showModel(true)}>
            Valuation model
          </button>
          <div role="group" aria-label="Reporting period">
            {[false, true].map((v) => (
              <button
                key={String(v)}
                type="button"
                aria-pressed={v === annual}
                onClick={() => {
                  change(v)
                  pick('')
                }}
              >
                {v ? 'Annual' : 'Quarterly'}
              </button>
            ))}
          </div>
          <select aria-label="Chart metric" value={index} onChange={(e) => plot(Number(e.target.value))}>
            {moneyFields.map(([label], i) => (
              <option key={label} value={i}>
                {label}
              </option>
            ))}
          </select>
        </header>
        {data.income.status !== 'ready' && <p className="co-note">Income · {message(data.income)}</p>}
        {data.cash.status !== 'ready' && <p className="co-note">Cash flow · {message(data.cash)}</p>}
        {selected ? (
          <>
            <div className="co-focus">
              <span>
                {chosen} · {name} <b>{format(value)}</b>
              </span>
              {growth !== null && prior !== null && prior > 0 && format !== pct && (
                <span>
                  Year over year <b className={tone(growth)}>{signed(growth, '%')}</b>
                </span>
              )}
              <span>
                Period ended <b>{selected.period.period}</b>
              </span>
            </div>
            <Trend
              series={name}
              points={cols
                .slice()
                .reverse()
                .map((c) => ({ key: label(c.period), name: label(c.period), actual: read(c) ?? null }))}
              selected={chosen}
              select={pick}
              format={format}
            />
            <div className="co-scroll" tabIndex={0} role="region" aria-label="Financial statements">
              <table>
                <thead>
                  <tr>
                    <th scope="col">
                      Metric {data.profile.data?.currency && '· ' + data.profile.data.currency}
                    </th>
                    {cols.map((c) => (
                      <th scope="col" key={label(c.period)} data-picked={chosen === label(c.period)}>
                        <button onClick={() => pick(label(c.period))}>{label(c.period)}</button>
                        <small>{c.period.period}</small>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {moneyFields.map(([title, get, fmt = compact], i) => (
                    <tr key={title} data-picked={index === i}>
                      <th scope="row">
                        <button onClick={() => plot(i)} aria-pressed={i === index}>
                          {title}
                        </button>
                      </th>
                      {cols.map((c) => (
                        <td
                          key={label(c.period)}
                          title={number(get(c) ?? null)}
                          data-picked={chosen === label(c.period)}
                        >
                          {fmt(get(c) ?? null)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="co-note">
              Select a metric or period to update the chart.{' '}
              {selected.income && 'Income filed ' + selected.income.filed + '. '}
              {selected.cash && 'Cash flow filed ' + selected.cash.filed + '.'}
            </p>
          </>
        ) : (
          <p className="co-note">No {annual ? 'annual' : 'quarterly'} financial statements available.</p>
        )}
      </section>
    </>
  )
}

const reported = (e: Announcement) => e.eps !== null || e.revenue !== null
function Earnings({ data }: { data: CompanyResponse }) {
  const [revenue, change] = useState(false),
    [picked, choose] = useState('')
  const events = data.earnings.data ?? []
  const history = events.filter(reported).slice(0, 8)
  const next = events.filter((e) => !reported(e) && e.date >= data.today).at(-1)
  const selected = history.find((e) => e.date === picked) ?? history[0]
  const label = revenue ? 'Revenue' : 'EPS'
  const fmt = revenue ? compact : unitPrice
  const actual = (e: Announcement) => (revenue ? e.revenue : e.eps)
  const estimate = (e: Announcement) => (revenue ? e.revenueEstimate : e.epsEstimate)
  const comparisons = history
    .map((e) => difference(actual(e), estimate(e)))
    .filter((n): n is number => n !== null)
  const deltas = history
    .map((e) => movePercent(data.moves.data?.[e.date]))
    .filter((n): n is number => n !== null)
  const reaction = selected ? data.moves.data?.[selected.date] : undefined
  const delta = selected ? difference(actual(selected), estimate(selected)) : null
  const deltaPct = selected ? surprise(actual(selected), estimate(selected)) : null
  return (
    <section>
      <header>
        <h3>
          Earnings history{' '}
          {data.profile.data?.estimateCurrency && '· ' + data.profile.data.estimateCurrency}
        </h3>
        <div role="group" aria-label="Earnings metric">
          {[false, true].map((v) => (
            <button key={String(v)} type="button" aria-pressed={v === revenue} onClick={() => change(v)}>
              {v ? 'Revenue' : 'EPS'}
            </button>
          ))}
        </div>
      </header>
      {data.earnings.status !== 'ready' ? (
        <p className="co-note">{message(data.earnings)}</p>
      ) : (
        <>
          <div className="co-kpi">
            <span>
              Next release<b>{next ? dateLabel(next.date) : 'Unscheduled'}</b>
              <small>{next ? next.session : 'Next 120 days'}</small>
            </span>
            <span>
              Next {label} estimate<b>{next ? fmt(estimate(next)) : '—'}</b>
              <small>{next?.quarter ? 'Q' + next.quarter + ' ' + (next.year ?? '') : 'Calendar'}</small>
            </span>
            <span>
              Above estimate
              <b>
                {comparisons.length
                  ? comparisons.filter((n) => n > 0).length + ' of ' + comparisons.length
                  : '—'}
              </b>
              <small>Matched reports</small>
            </span>
            <span>
              Avg. absolute move
              <b>
                {deltas.length
                  ? pct(deltas.reduce((sum, n) => sum + Math.abs(n), 0) / deltas.length)
                  : '—'}
              </b>
              <small>
                {deltas.length} matched {deltas.length === 1 ? 'close' : 'closes'}
              </small>
            </span>
          </div>
          {selected ? (
            <>
              <div className="co-focus">
                <span>{dateLabel(selected.date)}</span>
                <span className="co-key">
                  Reported <b>{fmt(actual(selected))}</b>
                </span>
                <span className="co-key estimate">
                  Estimated <b>{fmt(estimate(selected))}</b>
                </span>
                <span>
                  Surprise{' '}
                  <b className={tone(delta)}>
                    {delta === null ? '—' : (delta > 0 ? '+' : '') + fmt(delta)}{' '}
                    {deltaPct !== null && '(' + signed(deltaPct, '%') + ')'}
                  </b>
                </span>
              </div>
              <Trend
                series={label}
                points={history
                  .slice()
                  .reverse()
                  .map((e) => ({
                    key: e.date,
                    name:
                      e.quarter && e.year
                        ? 'Q' + e.quarter + ' ’' + shortYear(e.year)
                        : e.date.slice(2, 7),
                    actual: actual(e),
                    estimate: estimate(e),
                  }))}
                selected={selected.date}
                select={choose}
                format={fmt}
              />
              <div className="co-scroll" tabIndex={0} role="region" aria-label="Reported earnings">
                <table>
                  <thead>
                    <tr>
                      {[
                        'Release date',
                        'Timing',
                        'EPS est.',
                        'Reported EPS',
                        'EPS surprise',
                        'Rev. est.',
                        'Revenue',
                        'Rev. surprise',
                        '1D move',
                      ].map((name) => (
                        <th scope="col" key={name}>
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {history.map((e) => {
                      const eps = surprise(e.eps, e.epsEstimate),
                        rev = surprise(e.revenue, e.revenueEstimate),
                        move = movePercent(data.moves.data?.[e.date])
                      return (
                        <tr key={e.date} data-picked={selected.date === e.date}>
                          <th scope="row">
                            <button
                              aria-pressed={selected.date === e.date}
                              onClick={() => choose(e.date)}
                            >
                              {e.date}
                            </button>
                          </th>
                          <td>{e.session}</td>
                          <td>{unitPrice(e.epsEstimate)}</td>
                          <td>{unitPrice(e.eps)}</td>
                          <td className={tone(eps)}>{signed(eps, '%')}</td>
                          <td>{compact(e.revenueEstimate)}</td>
                          <td>{compact(e.revenue)}</td>
                          <td className={tone(rev)}>{signed(rev, '%')}</td>
                          <td className={tone(move)}>{signed(move, '%')}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="co-note">
                {reaction ? (
                  <>
                    Split-adjusted close {reaction.from} · {price(reaction.prior)} → {reaction.to} ·{' '}
                    {price(reaction.close)}{' '}
                    <b className={tone(movePercent(reaction))}>{signed(movePercent(reaction), '%')}</b>
                  </>
                ) : data.moves.status === 'restricted' ? (
                  'Price history needs additional Aries permissions.'
                ) : (
                  'No matched pair of completed closes for this release.'
                )}
              </p>
              <p className="co-note">
                After-close releases use the next trading session. Other confirmed times use the release
                session. A move can reflect other events.
              </p>
            </>
          ) : (
            <p className="co-note">No reported results in this window.</p>
          )}
        </>
      )}
    </section>
  )
}
export function Company({ source, symbol, view, quote }: Props) {
  const demo = useMemo(() => (source === 'demo' ? sample(symbol) : undefined), [source, symbol])
  const enabled = source === 'aries' && !indices.has(symbol)
  const query = useQuery({
    queryKey: ['market', source, 'company', symbol],
    enabled,
    staleTime: 600000,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const reply = await get<CompanyResponse>('company?symbol=' + encodeURIComponent(symbol), signal)
      if (reply.source !== 'aries' || reply.symbol !== symbol || !Number.isFinite(reply.checked))
        throw Error('Company data did not match the selected symbol.')
      return reply
    },
  })
  const data = source === 'demo' ? demo : query.data
  const cache = useQueryClient()
  useEffect(() => {
    const profile = data?.profile.data
    if (source === 'aries' && data?.source === 'aries' && data.symbol === symbol && profile)
      rememberProfile(cache, symbol, profile)
  }, [source, data, symbol, cache])
  return (
    <div className="co-root" aria-label={symbol + ' ' + view}>
      <header>
        <h2>
          {symbol} · {view}
        </h2>
        <small>
          {source === 'demo'
            ? 'Simulated · Illustrative figures'
            : data
              ? 'Aries · ' + timestamp(data.checked)
              : 'Aries'}
        </small>
        {enabled && (
          <button type="button" disabled={query.isFetching} onClick={() => void query.refetch()}>
            <RefreshCw size={12} />
            {query.isFetching ? 'Loading…' : 'Refresh'}
          </button>
        )}
      </header>
      {query.isError && enabled && (
        <p className="co-note co-error" role="alert">
          {data && 'Showing earlier results. '}
          {query.error.message}
        </p>
      )}
      {data ? (
        <div className="co-body" key={symbol + source}>
          {view === 'Fundamentals' ? <Financials data={data} quote={quote} /> : <Earnings data={data} />}
        </div>
      ) : !enabled ? (
        <p className="co-note">
          {source === 'demo'
            ? 'No sample company data for this symbol. Choose a stock such as NVDA or AAPL.'
            : 'Company financials are unavailable for indices. Select a stock.'}
        </p>
      ) : (
        !query.isError && (
          <p role="status" className="co-note">
            Loading company data…
          </p>
        )
      )}
    </div>
  )
}
