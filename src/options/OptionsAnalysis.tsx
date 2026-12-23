import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Filter as FilterIcon } from 'lucide-react'
import type { DataResponse, OptionContract, Source } from '../../shared/model.ts'
import { Dialog } from '../components/Core.tsx'
import { chainOptions, client, get, marketUrl } from '../lib/data.ts'
import { createLeg, positive, type SeriesRow } from './chain.ts'
import { depthAge, prepareSeries } from './productDepth.ts'
import {
  breakevens,
  dateLabel,
  decimal,
  ivText,
  money,
  price,
  strikeText,
  timestamp,
} from './display.ts'
import {
  criteria,
  distribution,
  payoffOdds,
  scan,
  scanRows,
  seriesStats,
  type Filter,
  type Limits,
  type Rank,
  type ScanRow,
} from './analysis.ts'
import {
  assumedTimeLabel,
  expiryPnl,
  expirationTime,
  profile,
  YEAR_SECONDS,
  type Leg,
  type Shares,
} from './payoff.ts'
import { sharesLabel, mixedLabel } from './mixedRisk.ts'
import './analysis.css'

const StatisticsPanel = lazy(() => import('./StatisticsPanel.tsx'))
const pct = (n: number | null) => (n === null ? '—' : (n * 100).toFixed(1) + '%')
const integer = (n: number | null) => (n === null ? '—' : n.toLocaleString('en-US'))
const skewText = (n: number | null) => (n === null ? '—' : (n > 0 ? '+' : '') + n.toFixed(2) + ' pts')
const ranks: Record<Rank, string> = {
  volume: 'Volume',
  openInterest: 'Open interest',
  ratio: 'Vol / OI',
  iv: 'IV',
  delta: '|Delta|',
  spread: 'Spread %',
  strike: 'Strike',
  mid: 'Mid',
}
const defaults: Filter = {
  type: 'both',
  money: 'any',
  unusual: false,
  rank: 'volume',
  descending: true,
  limits: {},
}
const pageSize = 25
function Stats({ items }: { items: [string, string][] }) {
  return (
    <dl className="oa-stats">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Scanner({ entries, inspect }: { entries: ScanRow[]; inspect: (c: OptionContract) => void }) {
  const [filter, setFilter] = useState(defaults)
  const [show, setShow] = useState(false)
  const [page, setPage] = useState(0)
  const change = (next: Partial<Filter>) => {
    setFilter({ ...filter, ...next })
    setPage(0)
  }
  const limits = filter.limits
  const invalid =
    Object.values(limits).some((v) => !Number.isFinite(v) || v < 0) ||
    (limits.maxDelta ?? 1) > 1 ||
    (limits.minDelta ?? 0) > (limits.maxDelta ?? 1) ||
    (limits.fromStrike ?? 0) > (limits.toStrike ?? Infinity)
  const matches = useMemo(() => (invalid ? [] : scan(entries, filter)), [filter, entries, invalid])
  const last = Math.max(0, Math.ceil(matches.length / pageSize) - 1)
  const i = Math.min(page, last)
  const flashes = entries.filter((r) => r.unusual).length
  return (
    <>
      <div className="oa-tools">
        <select
          aria-label="Contract side"
          value={filter.type}
          onChange={(e) => change({ type: e.target.value as Filter['type'] })}
        >
          <option value="both">Calls + puts</option>
          <option value="call">Calls</option>
          <option value="put">Puts</option>
        </select>
        <select
          aria-label="Moneyness"
          value={filter.money}
          onChange={(e) => change({ money: e.target.value as Filter['money'] })}
        >
          <option value="any">All strikes</option>
          <option value="ITM">ITM</option>
          <option value="OTM">OTM</option>
          <option value="ATM">At spot</option>
        </select>
        <button
          className="oa-signal"
          aria-pressed={filter.unusual}
          onClick={() =>
            change({
              unusual: !filter.unusual,
              ...(!filter.unusual ? { rank: 'ratio', descending: true } : {}),
            })
          }
        >
          Unusual activity · {flashes}
        </button>
        <button aria-expanded={show} onClick={() => setShow(!show)}>
          <FilterIcon size={13} />
          Filters ({Object.keys(limits).length})
        </button>
        <button onClick={() => change(defaults)}>Reset</button>
        <span className="oa-space" />
        <select
          aria-label="Sort contracts by"
          value={filter.rank}
          onChange={(e) =>
            change({
              rank: e.target.value as Rank,
              descending: !['spread', 'strike'].includes(e.target.value),
            })
          }
        >
          {Object.entries(ranks).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
        <button
          aria-label="Reverse contract sort"
          onClick={() => change({ descending: !filter.descending })}
        >
          {filter.descending ? <ArrowDown size={14} /> : <ArrowUp size={14} />}
        </button>
      </div>
      {show && (
        <div className="oa-filter">
          {(Object.keys(criteria) as (keyof Limits)[]).map((k) => (
            <label key={k}>
              {criteria[k]}
              <input
                inputMode="decimal"
                type="number"
                step="any"
                min="0"
                value={limits[k] ?? ''}
                placeholder="Any"
                onChange={(e) => {
                  const next = { ...limits }
                  if (e.target.value === '') delete next[k]
                  else next[k] = Number(e.target.value)
                  change({ limits: next })
                }}
              />
            </label>
          ))}
        </div>
      )}
      <p className="oa-note">
        Unusual means at least 100 contracts traded and volume at least 2× reported open interest. This
        cannot identify buyers, sellers or new positions. Spread is a percentage of midpoint.
      </p>
      <div className="oa-pager">
        <b role="status">
          {matches.length} of {entries.length} contracts
        </b>
        <span>Select a strike to model one long contract at the ask.</span>
        <span className="oa-space" />
        <button aria-label="Previous contracts" disabled={!i} onClick={() => setPage(i - 1)}>
          <ChevronLeft size={14} />
        </button>
        {i + 1} / {last + 1}
        <button aria-label="Next contracts" disabled={i >= last} onClick={() => setPage(i + 1)}>
          <ChevronRight size={14} />
        </button>
      </div>
      {!matches.length ? (
        <p className="oa-empty">
          {invalid
            ? 'Check filters. Use nonnegative values, absolute deltas from 0 to 1 and increasing ranges.'
            : 'No matching contracts. Reset filters or select another expiration.'}
        </p>
      ) : (
        <div className="oa-grid">
          <table aria-label="Filtered contracts">
            <thead>
              <tr>
                {[
                  'Contract',
                  'Vol / OI',
                  'Volume',
                  'OI',
                  'Bid',
                  'Ask',
                  'Mid',
                  'Spread',
                  'IV',
                  'Delta',
                  'Theta',
                  'Ask time · ET',
                ].map((n) => (
                  <th scope="col" key={n}>
                    {n}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matches
                .slice(i * pageSize, (i + 1) * pageSize)
                .map(({ contract: c, mid, ratio, spread, unusual }) => {
                  const leg = createLeg(c, 'buy')
                  return (
                    <tr key={c.symbol}>
                      <th scope="row">
                        <button
                          disabled={!leg}
                          title={
                            leg
                              ? 'Analyze a simulated buy at the ask'
                              : 'An uncrossed positive ask is required'
                          }
                          onClick={() => inspect(c)}
                        >
                          {strikeText(c.strike)} {c.type === 'call' ? 'Call' : 'Put'}
                        </button>
                      </th>
                      <td className={unusual ? 'oa-hot' : ''}>
                        {ratio === null ? '—' : ratio.toFixed(2) + '×'}
                      </td>
                      <td>{integer(c.volume)}</td>
                      <td>{integer(c.openInterest)}</td>
                      <td>{price(c.bid)}</td>
                      <td>{price(c.ask)}</td>
                      <td>{price(mid)}</td>
                      <td>{spread === null ? '—' : spread.toFixed(1) + '%'}</td>
                      <td>{ivText(c.iv)}</td>
                      <td>{decimal(c.delta, 3)}</td>
                      <td>{decimal(c.theta, 3)}</td>
                      <td>{positive(c.askTime) ? timestamp(c.askTime).replace(' ET', '') : '—'}</td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function Skew({ rows, spot }: { rows: SeriesRow[]; spot: number | null }) {
  const { atm, call, put, skew } = seriesStats(rows, spot)
  const [strike, setStrike] = useState<number | null>(null)
  const [zoom, setZoom] = useState(true)
  const central = spot === null ? rows : rows.filter((r) => Math.abs(r.strike / spot - 1) <= 0.15)
  const points =
    zoom && central.length >= 3 && central.some((r) => positive(r.call?.iv) || positive(r.put?.iv))
      ? central
      : rows
  const selected =
    points.find((r) => r.strike === strike) ??
    points.find((r) => r.strike === atm) ??
    points[Math.floor(points.length / 2)]
  const vols = points.flatMap((r) => [r.call?.iv, r.put?.iv]).filter(positive)
  if (!selected || !vols.length) return <p className="oa-empty">No reported IV for this series.</p>
  const min = points[0].strike,
    max = points.at(-1)!.strike
  const [floor, top] = vols.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [Infinity, 0])
  const pad = Math.max(0.005, (top - floor) * 0.1)
  const lower = Math.max(0, floor - pad)
  const x = (v: number) => (max === min ? 50 : (100 * (v - min)) / (max - min))
  const y = (v: number) => (100 * (top + pad - v)) / (top + pad - lower)
  const inspect = (n: number) =>
    setStrike(points.reduce((a, b) => (Math.abs(b.strike - n) < Math.abs(a.strike - n) ? b : a)).strike)
  return (
    <>
      <Stats
        items={[
          ['25Δ put IV', ivText(put)],
          ['25Δ call IV', ivText(call)],
          ['Put − call', skewText(skew)],
          ['ATM strike', atm === null ? '—' : strikeText(atm)],
        ]}
      />
      <div className="oa-tools">
        <b>IV by strike</b>
        <span className="oa-call">Call {ivText(selected.call?.iv)}</span>
        <span className="oa-put">Put {ivText(selected.put?.iv)}</span>
        <span className="oa-space" />
        <label>
          Strike{' '}
          <select value={selected.strike} onChange={(e) => setStrike(Number(e.target.value))}>
            {points.map((r) => (
              <option key={r.strike}>{r.strike}</option>
            ))}
          </select>
        </label>
        <button
          onClick={() => setZoom(!zoom)}
          disabled={central.length < 3 || central.length === rows.length}
        >
          {zoom ? 'Full chain' : 'Near spot'}
        </button>
      </div>
      <div className="oa-plot">
        <svg
          role="img"
          aria-label="Call and put implied volatility by strike"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          onPointerMove={(e) => {
            if (e.pointerType === 'mouse' || e.buttons) {
              const b = e.currentTarget.getBoundingClientRect()
              inspect(min + ((max - min) * (e.clientX - b.left)) / b.width)
            }
          }}
          onPointerDown={(e) => {
            const b = e.currentTarget.getBoundingClientRect()
            inspect(min + ((max - min) * (e.clientX - b.left)) / b.width)
          }}
        >
          {[0, 25, 50, 75, 100].map((t) => (
            <path className="oa-rule" key={t} d={'M0 ' + t + 'H100'} />
          ))}
          {atm !== null && <path className="oa-guide" d={'M' + x(atm) + ' 0V100'} />}
          {(['call', 'put'] as const).map((side) => {
            let last = false
            const path = points
              .map((p) => {
                const v = p[side]?.iv
                if (!positive(v)) {
                  last = false
                  return ''
                }
                const cmd = last ? 'L' : 'M'
                last = true
                return cmd + x(p.strike) + ' ' + y(v) + 'h0'
              })
              .join('')
            return <path key={side} className={'oa-line oa-' + side} d={path} />
          })}
          <path className="oa-guide oa-marker" d={'M' + x(selected.strike) + ' 0V100'} />
        </svg>
        {[0, 25, 50, 75, 100].map((t) => (
          <span key={t} style={{ top: t + '%' }}>
            {pct(top + pad - ((top + pad - lower) * t) / 100)}
          </span>
        ))}
        <div>
          <b>{strikeText(min)}</b>
          <b>Strike {strikeText(selected.strike)}</b>
          <b>{strikeText(max)}</b>
        </div>
      </div>
      <p className="oa-note">
        25Δ IV interpolates between strikes bracketing 0.25 absolute delta. Missing observations leave
        gaps. The dotted line marks the nearest strike to spot.
      </p>
    </>
  )
}

function Probability({
  rows,
  spot,
  years,
  legs,
  shares,
  single,
  clear,
}: {
  rows: SeriesRow[]
  spot: number | null
  years: number
  legs: Leg[]
  shares: Shares | null
  single: Leg | null
  clear: () => void
}) {
  const [iv, setIv] = useState('')
  const [low, setLow] = useState('')
  const [high, setHigh] = useState('')
  const base = seriesStats(rows, spot).iv
  const model = distribution(spot, iv === '' ? base : Number(iv) / 100, years)
  const position = single ? [single] : legs
  const stock = single ? null : shares
  const a = low === '' ? (model?.at(-1) ?? 0) : Number(low)
  const b = high === '' ? (model?.at(1) ?? 0) : Number(high)
  const valid = model && Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b > a
  const odds = model ? payoffOdds(position, model, stock) : null
  const reset = () => {
    setIv('')
    setLow('')
    setHigh('')
  }
  return (
    <>
      <div className="oa-tools oa-prob">
        <label>
          Annual IV %
          <input
            type="number"
            step="any"
            min="0"
            inputMode="decimal"
            value={iv}
            placeholder={base ? (base * 100).toFixed(2) : 'Enter IV'}
            onChange={(e) => setIv(e.target.value)}
          />
        </label>
        <label>
          Lower price
          <input
            type="number"
            step="any"
            min="0"
            inputMode="decimal"
            value={low}
            placeholder={model ? price(model.at(-1)) : '—'}
            onChange={(e) => setLow(e.target.value)}
          />
        </label>
        <label>
          Upper price
          <input
            type="number"
            step="any"
            min="0"
            inputMode="decimal"
            value={high}
            placeholder={model ? price(model.at(1)) : '—'}
            onChange={(e) => setHigh(e.target.value)}
          />
        </label>
        <button onClick={reset}>Reset</button>
      </div>
      {!model ? (
        <p className="oa-empty">
          A positive spot, valid IV and time to expiration are required. Enter a custom IV if the chain
          has none.
        </p>
      ) : !valid ? (
        <p className="oa-empty">Enter two increasing, nonnegative prices.</p>
      ) : (
        <>
          <Stats
            items={[
              ['Below ' + money(a), pct(model.below(a))],
              ['Inside range', pct(model.below(b) - model.below(a))],
              ['Above ' + money(b), pct(1 - model.below(b))],
              ['Median price', money(model.median)],
            ]}
          />
          <div
            className="oa-dist"
            role="img"
            aria-label="Modeled terminal log-price distribution. Blue bars mark the selected range."
          >
            {Array.from({ length: 101 }, (_, i) => {
              const z = (i - 50) * 0.06,
                terminal = model.at(z)
              return (
                <i
                  key={i}
                  className={terminal >= a && terminal <= b ? 'oa-inside' : ''}
                  style={{ height: Math.exp(-0.5 * z * z) * 100 + '%' }}
                  title={money(terminal)}
                />
              )
            })}
          </div>
          <div className="oa-axis">
            {[-3, -2, -1, 0, 1, 2, 3].map((z) => (
              <span key={z}>
                {money(model.at(z))}
                <small>{z}σ</small>
              </span>
            ))}
          </div>
          <p className="oa-note">
            Expiry probabilities use a lognormal model with zero rates and dividends,{' '}
            {iv ? 'custom' : 'ATM'} IV of {pct(model.vol)} and {decimal(years * 365, 2)} calendar days.
            Blank bounds use ±1σ in log price. Estimates include both tails beyond the chart and do not
            predict future results.
          </p>
          {odds ? (
            <>
              <div className="oa-tools">
                <b>
                  {single
                    ? 'Simulated buy · ' +
                      strikeText(single.strike) +
                      ' ' +
                      single.type +
                      ' @ ' +
                      price(single.price)
                    : stock
                      ? mixedLabel(position, stock) + ' · ' + sharesLabel(stock)
                      : 'Simulated position · ' + legs.length + ' legs'}
                </b>
                {single && (
                  <button onClick={clear}>
                    {legs.length ? 'Use staged position' : 'Clear contract'}
                  </button>
                )}
              </div>
              <Stats
                items={[
                  ['Profit', pct(odds.gain)],
                  ['Loss', pct(odds.loss)],
                  ['Flat', pct(odds.flat)],
                  ['Mean expiry P/L', money(odds.mean)],
                ]}
              />
              <Stats
                items={[
                  ['P/L at lower', money(expiryPnl(position, a, stock))],
                  ['P/L at spot', money(expiryPnl(position, model.spot, stock))],
                  ['P/L at upper', money(expiryPnl(position, b, stock))],
                  ['Breakevens', breakevens(profile(position, stock).zeros)],
                ]}
              />
              <p className="oa-note">
                Before fees, exercise and assignment.{' '}
                {position.some((l) => l.assumedMultiplier) ? 'Unknown multipliers use 100×. ' : ''}All
                options use the same IV for probability estimates. Staged premiums stay fixed.
                {stock &&
                  ' Shares use the simulated entry. Cash dividends, financing and stock borrow costs are excluded.'}
              </p>
            </>
          ) : (
            <p className="oa-note">
              Choose a contract in the scanner or stage simulated legs in the chain for profit and loss
              probabilities.
            </p>
          )}
        </>
      )}
    </>
  )
}

interface Props {
  chainAt?: number
  ambiguous?: number
  initial?: 'Contract scan' | 'Statistics'
  rows: SeriesRow[]
  spot: number | null
  symbol: string
  expiration: string
  dates: string[]
  asOf: number
  source?: Source
  legs: Leg[]
  shares: Shares | null
  close: () => void
  embedded?: 'Probability' | 'IV & skew'
}
type Sample = { rows: SeriesRow[]; at?: number; ambiguous: number }
const tabs = ['Contract scan', 'Statistics', 'IV & skew', 'Probability'] as const
type Panel = (typeof tabs)[number]
export function OptionsAnalysis({
  chainAt,
  ambiguous = 0,
  initial = 'Contract scan',
  rows,
  spot,
  symbol,
  expiration,
  dates,
  asOf,
  source,
  legs,
  shares,
  close,
  embedded,
}: Props) {
  const [activePanel, setPanel] = useState<Panel>(initial)
  const panel = embedded ?? activePanel
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    body.current?.closest('dialog')?.scrollTo(0, 0)
  }, [panel])
  const [sample, setSample] = useState<Record<string, Sample>>({})
  const [selected, setSelected] = useState(expiration)
  const [single, setSingle] = useState<Leg | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  function cancel() {
    request.current?.abort()
    request.current = null
    setLoading(false)
  }
  useEffect(() => {
    function hide() {
      if (document.hidden) cancel()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      request.current?.abort()
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])
  const [candidate, setNext] = useState(
    () => dates.find((d) => d > expiration) ?? dates.find((d) => d !== expiration) ?? '',
  )
  const next =
    dates.includes(candidate) && candidate !== expiration
      ? candidate
      : (dates.find((d) => d !== expiration) ?? '')
  const snapshots: Record<string, Sample> = {
    ...sample,
    [expiration]: { rows, at: source === 'demo' ? asOf : chainAt, ambiguous },
  }
  const choices = Object.keys(snapshots).sort()
  const current = snapshots[selected]
  const series = current.rows
  const stats = useMemo(() => seriesStats(series, spot), [series, spot])
  const entries = useMemo(() => scanRows(series, spot), [series, spot])
  const years = (expirationTime(selected) - asOf) / YEAR_SECONDS
  const switchDate = (date: string) => {
    cancel()
    setSelected(date)
    setSingle(null)
  }
  async function compare() {
    if (!next || request.current || !source || next === expiration || document.hidden) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setError('')
    try {
      // First comparisons may reuse a fresh chain. A retry or explicit refresh
      // must read again without replacing or cancelling another panel's query.
      const query = chainOptions(source, symbol, next)
      const cache = client.getQueryState(query.queryKey)
      const age = Date.now() - (cache?.dataUpdatedAt ?? 0)
      const cached =
        !sample[next] &&
        !error &&
        cache?.status === 'success' &&
        !cache.isInvalidated &&
        age >= 0 &&
        typeof query.staleTime === 'number' &&
        age < query.staleTime
      const response = cached
        ? cache.data
        : await get<DataResponse<OptionContract[]>>(
            marketUrl(source, 'chain', { symbol, expiration: next }),
            controller.signal,
          )
      controller.signal.throwIfAborted()
      if (!response) throw Error()
      const result = prepareSeries(response, source, symbol, next)
      if (!result.rows.size || result.at < (sample[next]?.at ?? 0)) throw Error()
      setSample((old) => ({
        ...old,
        [next]: {
          rows: [...result.rows.values()],
          at: source === 'demo' ? asOf : result.at,
          ambiguous: result.ambiguous,
        },
      }))
      setNext(dates.find((d) => d !== next && !snapshots[d] && d > next) ?? next)
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof Error && /rate limit/i.test(e.message)
            ? 'Market data rate limit reached. Wait before refreshing. Previous snapshots are unchanged.'
            : 'Could not load this expiration. Previous snapshots are unchanged.',
        )
    } finally {
      if (request.current === controller) {
        request.current = null
        setLoading(false)
      }
    }
  }
  const active = selected === expiration
  const scope =
    source === 'demo' ? 'Demo' : active ? 'Selected chain' : 'Snapshot · ' + timestamp(current.at)
  const warning = source !== 'demo' ? depthAge(current.at, asOf) : ''
  const terms = choices.map((d) => ({ date: d, stats: seriesStats(snapshots[d].rows, spot) }))
  const highest = Math.max(...terms.map((t) => t.stats.iv ?? 0), 0.01)
  const content = (
    <div className="oa" ref={body}>
      <div className="oa-tools oa-title">
        <div role="group" aria-label="Options analysis view" hidden={!!embedded}>
          {tabs.map((t) => (
            <button
              key={t}
              onClick={() => {
                if (panel !== t) cancel()
                setPanel(t)
              }}
              aria-pressed={panel === t}
            >
              {t}
            </button>
          ))}
        </div>
        <span className="oa-space" />
        <b>{scope}</b>
        {warning && <span className="oa-hot">Chain · {warning}</span>}
        {choices.length > 1 ? (
          <select
            aria-label="Analysis expiration"
            value={selected}
            onChange={(e) => switchDate(e.target.value)}
          >
            {choices.map((d) => (
              <option value={d} key={d}>
                {dateLabel(d)}
              </option>
            ))}
          </select>
        ) : (
          <span>{dateLabel(selected)}</span>
        )}
      </div>
      <Stats
        items={[
          ['Underlying', price(spot)],
          ['ATM IV', ivText(stats.iv)],
          ['Put / call · reported', decimal(stats.putCall, 2)],
          [
            'Time to ' + assumedTimeLabel(selected),
            years > 0 ? decimal(years * 365, 2) + ' days' : 'Expired',
          ],
        ]}
      />
      {panel === 'Statistics' && (
        <Suspense
          fallback={
            <p role="status" className="oa-note">
              Opening statistics…
            </p>
          }
        >
          <StatisticsPanel
            rows={series}
            symbol={symbol}
            expiration={selected}
            source={source}
            asOf={asOf}
            readAt={current.at}
            excluded={current.ambiguous}
            iv={stats.iv}
            atm={stats.atm}
          />
        </Suspense>
      )}
      {!embedded && (
        <div hidden={panel !== 'Contract scan'}>
          <Scanner
            entries={entries}
            inspect={(c) => {
              setSingle(createLeg(c, 'buy'))
              setPanel('Probability')
            }}
          />
        </div>
      )}
      {panel === 'IV & skew' && (
        <>
          <Skew rows={series} spot={spot} />
          <div className="oa-tools">
            <b>Term structure</b>
            <span className="oa-space" />
            {next && source && (
              <>
                <select
                  aria-label="Compare expiration"
                  value={next}
                  onChange={(e) => {
                    setError('')
                    setNext(e.target.value)
                  }}
                  disabled={loading}
                >
                  {dates
                    .filter((d) => d !== expiration)
                    .map((d) => (
                      <option key={d} value={d}>
                        {dateLabel(d)}
                      </option>
                    ))}
                </select>
                {loading ? (
                  <button onClick={cancel}>Cancel comparison</button>
                ) : (
                  <button disabled={!sample[next] && choices.length >= 6} onClick={compare}>
                    {sample[next] ? 'Refresh date' : 'Compare date'}
                  </button>
                )}
              </>
            )}
          </div>
          {error && (
            <p role="alert" className="oa-hot">
              {error}
            </p>
          )}
          <div className="oa-grid oa-terms">
            <table aria-label="Volatility term structure">
              <thead>
                <tr>
                  <th scope="col">Expiration</th>
                  <th scope="col">ATM IV</th>
                  <th scope="col">25Δ skew</th>
                  <th scope="col">Put / call</th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                {terms.map(({ date, stats: t }) => (
                  <tr key={date}>
                    <th scope="row">
                      <button aria-pressed={selected === date} onClick={() => switchDate(date)}>
                        {dateLabel(date)}
                      </button>
                    </th>
                    <td>
                      <span
                        className="oa-meter"
                        style={{ width: ((t.iv ?? 0) * 100) / highest + '%' }}
                      />
                      {ivText(t.iv)}
                    </td>
                    <td>{skewText(t.skew)}</td>
                    <td>{decimal(t.putCall, 2)}</td>
                    <td>
                      {source === 'demo'
                        ? 'Demo'
                        : date === expiration
                          ? 'Selected chain'
                          : timestamp(snapshots[date].at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="oa-note">
            Compare up to six expirations. Each added date takes one snapshot and does not poll. Select a
            date in the table to inspect it using the current underlying price. Volume ratios include
            reported values only.
          </p>
        </>
      )}
      {panel === 'Probability' && (
        <Probability
          key={selected}
          rows={series}
          spot={spot}
          years={years}
          legs={active ? legs : []}
          shares={active ? shares : null}
          single={single}
          clear={() => setSingle(null)}
        />
      )}
    </div>
  )
  return embedded ? (
    <section className="desk-analysis" aria-label={embedded}>
      {content}
    </section>
  ) : (
    <Dialog wide title={'Options analysis · ' + symbol} close={close}>
      {content}
    </Dialog>
  )
}
