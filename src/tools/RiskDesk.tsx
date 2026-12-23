import { Fragment, useState } from 'react'
import type { PaperBook } from '../broker/index.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import { indices } from '../../shared/symbols.ts'
import { money, price, signed, timestamp, tone, unitPrice, valid } from '../lib/format.ts'
import { exposure, paperHoldings, sandbox, groupRisk, type RiskRow, type RiskGroup } from './risk.ts'
import { useBeta, BetaControls } from './useBeta.tsx'
import { completedSession } from '../../shared/sessions.ts'
import { now } from '../lib/format.ts'
import { marketName, type Source } from '../../shared/model.ts'
import '../components/paperRisk.css'

type Props = DiscoveryProps & { book: PaperBook; portfolio: boolean }
const rate = (n: number | null) => (valid(n) ? price(100 * n) + '%' : '—')
const pnl = (n: number | null) => <span className={tone(n)}>{money(n)}</span>
function number(text: string, low: number, high: number) {
  const n = Number(text)
  return text.trim() && valid(n) && n >= low && n <= high ? n : NaN
}

export function RiskDesk(props: Props) {
  return <RiskView key={props.source + String(props.portfolio)} {...props} />
}

function RiskView({ book, lists, source, quotes, error, asOf, closeDate }: Props) {
  const [mode, select] = useState(book.positions.some((p) => p.quantity !== 0) ? 'paper' : 'sandbox')
  const [name, choose] = useState(lists[0]?.name)
  const [budget, setBudget] = useState('10000')
  const [weights, setWeights] = useState(new Map<string, string>())
  const [shock, setShock] = useState('-5')
  const [one, focus] = useState('')
  const [move, setMove] = useState('-20')
  const hypothetical = mode === 'sandbox'
  const list = lists.find((l) => l.name === name) ?? lists[0]
  const symbols = [...new Set(list?.symbols ?? [])].filter((s) => !indices.has(s))
  const amount = number(budget, 1, 1e9)
  const draft = hypothetical
    ? sandbox(symbols, quotes, amount, new Map([...weights].map(([s, w]) => [s, number(w, 0, 1000)])))
    : null
  const at = source === 'demo' ? asOf : now()
  const positions = hypothetical
    ? (draft?.positions ?? [])
    : book.source === source
      ? paperHoldings(book, quotes, at)
      : []
  const cash = hypothetical ? draft?.reserve : book.cash
  const all = number(shock, -100, 1000)
  const override =
    one && positions.some((p) => p.symbol === one && valid(p.marketValue))
      ? { symbol: one, shock: number(move, -100, 1000) }
      : undefined
  const ok = valid(all) && (!override || valid(override.shock))
  const r = exposure(positions, ok ? all : 0, ok ? override : undefined)
  const delta = ok ? r.move : null
  const basis = hypothetical ? amount : valid(cash) ? cash + r.net : null
  const equity = valid(basis) && r.missing.length === 0 ? basis : null
  const partial = r.missing.length > 0
  const scenario = valid(equity) && valid(delta) ? equity + delta : null
  const ladder = [-30, -20, -10, -5, 5, 10, 20, 30]
  const key = mode + '/' + (hypothetical ? list?.name : '')
  const metrics = [
    ['Gross positions', money(r.gross)],
    ['Net positions', money(r.net)],
    ['Cash', money(cash)],
    ...(hypothetical
      ? []
      : [
          ['Day P/L', pnl(r.day)],
          ['Open P/L', pnl(r.open)],
        ]),
    ['Scenario P/L', pnl(delta)],
    ['Equity change', valid(delta) && equity && equity > 0 ? signed((delta * 100) / equity, '%') : '—'],
    ['After shock', money(scenario)],
    ['Top 3 share', rate(r.topThree)],
    ['Effective names', price(r.effective)],
  ] as const
  return (
    <div className="tw-page" aria-label="Portfolio risk analysis">
      <div className="tw-actions">
        {['sandbox', 'paper'].map((id, i) => (
          <button
            key={id}
            aria-pressed={mode === id}
            onClick={() => {
              select(id)
              focus('')
            }}
          >
            {['Watchlist what-if', 'Paper positions'][i]}
          </button>
        ))}
        <span className="tw-badge">
          {marketName(source)} · Simulated · {closeDate ? 'Close ' + closeDate : timestamp(asOf || null)}
        </span>
      </div>
      {hypothetical && (
        <>
          <div className="tw-actions">
            <label>
              Watchlist
              <select
                style={{ maxWidth: 180 }}
                value={list?.name ?? ''}
                onChange={(e) => {
                  choose(e.target.value)
                  setWeights(new Map())
                  focus('')
                }}
              >
                {lists.map((l) => (
                  <option key={l.name}>{l.name}</option>
                ))}
              </select>
            </label>
            <label>
              Budget ($)
              <input
                type="number"
                min={1}
                max={1e9}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
              />
            </label>
            <button onClick={() => setWeights(new Map())}>Equal weights</button>
          </div>
          <details className="tw-panel">
            <summary>
              Edit weights · {symbols.length} symbols{' '}
              <small>{weights.size ? 'Custom' : 'Equal dollars'}</small>
            </summary>
            <p className="tw-note">
              Weights are relative. Use 2 for double a unit weight or 0 to exclude. Fractional shares
              rebalance at each refresh. Index symbols are excluded.
            </p>
            <div className="tw-actions">
              {symbols.map((s) => (
                <label key={s}>
                  {s}
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    step="any"
                    value={weights.get(s) ?? '1'}
                    onChange={(e) => setWeights(new Map(weights).set(s, e.target.value))}
                  />
                </label>
              ))}
            </div>
          </details>
          {!draft && (
            <p className="tw-error">
              {symbols.length
                ? 'Set a budget of $1–$1B and weights between 0 and 1,000. Keep at least one weight above zero.'
                : 'Choose a watchlist with at least one non-index symbol.'}
            </p>
          )}
          {!!draft?.missing.length && (
            <p className="tw-note">
              <strong>{money(draft.reserve)} held in cash</strong> · No usable quotes for{' '}
              {draft.missing.join(', ')}.
            </p>
          )}
        </>
      )}
      {error && <p className="tw-error">Quote refresh failed. Available marks may be stale.</p>}
      {partial && (
        <p className="tw-note">
          <strong>
            Partial coverage · {r.rows.length}/{positions.length} positions.
          </strong>{' '}
          All exposure, P/L and concentration figures exclude unpriced positions ({r.missing.join(', ')}
          ). Account projections are unavailable.
        </p>
      )}
      {!positions.length && (hypothetical ? draft : true) && (
        <p className="tw-note">
          {hypothetical
            ? 'Waiting for usable quotes.'
            : 'No open positions. Try Watchlist what-if to model a basket.'}
        </p>
      )}
      {!!r.rows.length && (
        <>
          <div className="tw-actions">
            <label>
              All prices (%)
              <input
                type="number"
                min={-100}
                max={1000}
                step="any"
                value={shock}
                onChange={(e) => setShock(e.target.value)}
              />
            </label>
            <label>
              Override
              <select
                style={{ maxWidth: 150 }}
                value={override?.symbol ?? ''}
                onChange={(e) => focus(e.target.value)}
              >
                <option value="">None</option>
                {r.allocations.map((a) => (
                  <option key={a.symbol}>{a.symbol}</option>
                ))}
              </select>
            </label>
            {override && (
              <label>
                Move (%)
                <input
                  type="number"
                  min={-100}
                  max={1000}
                  step="any"
                  value={move}
                  onChange={(e) => setMove(e.target.value)}
                />
              </label>
            )}
            <button
              onClick={() => {
                setShock('-5')
                setMove('-20')
                focus('')
              }}
            >
              Reset shock
            </button>
          </div>
          {!ok && <p className="tw-error">Enter a price move between −100% and +1,000%.</p>}
          <div className="tw-stats">
            {metrics.map(([label, value]) => (
              <div key={String(label)} style={{ overflowWrap: 'anywhere' }}>
                <small>{label}</small>
                {value}
              </div>
            ))}
          </div>
          <p className="tw-note">
            Shocks apply to each instrument’s own price, including option premiums. An override replaces
            the common move for one symbol. Cash stays fixed. This scenario ignores fees, margin and
            changes in underlying sensitivities.
          </p>
          {!hypothetical && (
            <p className="tw-note">
              Day and open P/L cover marked, open names only. Day P/L includes this session’s fills,
              including partial exits. Missing values leave the corresponding total blank.
            </p>
          )}
          <BetaPanel
            key={JSON.stringify([
              key,
              at > 0 ? completedSession(at) : '',
              r.rows.map((p) => p.symbol + '|' + p.type).sort(),
            ])}
            rows={r.rows}
            source={source}
            at={at}
            partial={partial}
            stale={!!error}
          />
          <ScenarioTable key={key} rows={r.rows} ok={ok} hypothetical={hypothetical} focus={focus} />
          <div className="tw-body">
            <section className="tw-panel">
              <h3>
                Concentration <small>Share of gross value</small>
              </h3>
              <div className="tw-scroll" style={{ maxHeight: 275 }}>
                <table className="tw-table" aria-label="Symbol concentration">
                  <thead>
                    <tr>
                      <th>Override</th>
                      <th>Exposure</th>
                      <th>Weight</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.allocations.map((a) => (
                      <tr key={a.symbol}>
                        <td>
                          <button onClick={() => focus(a.symbol)}>{a.symbol}</button>
                        </td>
                        <td>{money(a.value)}</td>
                        <td>
                          {r.gross ? rate(a.weight) : '—'}
                          <div className="tw-graph">
                            <i style={{ width: a.weight * 100 + '%' }} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="tw-note">
                Choose a symbol to stress it individually. Effective names is the reciprocal of the sum
                of squared gross weights, excluding cash. Contracts count separately from their
                underlying.
              </p>
            </section>
            <section className="tw-panel">
              <h3>
                Parallel shock ladder <small>All instruments · No override</small>
              </h3>
              <div className="tw-scroll">
                <table className="tw-table" aria-label="Parallel stress test">
                  <thead>
                    <tr>
                      <th>Apply</th>
                      <th>P/L</th>
                      <th>After shock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ladder.map((percent) => {
                      const d = (percent * r.net) / 100
                      return (
                        <tr key={percent}>
                          <td>
                            <button
                              onClick={() => {
                                setShock(String(percent))
                                focus('')
                              }}
                            >
                              {percent > 0 ? '+' : ''}
                              {percent}%
                            </button>
                          </td>
                          <td>{pnl(d)}</td>
                          <td>{money(valid(equity) ? equity + d : null)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  )
}

type SortField =
  | 'symbol'
  | 'move'
  | 'pnl'
  | 'value'
  | 'quantity'
  | 'last'
  | 'dayPnl'
  | 'openPnl'
  | 'type'
  | 'gross'
  | 'after'
function rank(p: RiskRow, field: SortField) {
  return field === 'gross' ? Math.abs(p.value) : field === 'after' ? p.value + p.pnl : p[field]
}
function ScenarioTable({
  rows,
  ok,
  hypothetical,
  focus,
}: {
  rows: RiskRow[]
  ok: boolean
  hypothetical: boolean
  focus: (s: string) => void
}) {
  const [group, choose] = useState<RiskGroup | 'none'>('none')
  const [collapsed, toggle] = useState(new Set<string>())
  const [sort, change] = useState<{ field: SortField; dir: number }>({ field: 'gross', dir: -1 })
  const cols: [SortField, string][] = [
    ['symbol', 'Symbol'],
    ['value', 'Value'],
    ['gross', 'Gross'],
    ['move', 'Move'],
    ['pnl', 'Scenario P/L'],
    ['after', 'Stressed value'],
  ]
  if (!hypothetical) cols.push(['dayPnl', 'Day P/L'], ['openPnl', 'Open P/L'])
  cols.push(['quantity', 'Units'], ['last', 'Last'], ['type', 'Type'])
  const sorted = [...rows].sort((a, b) => {
    const x = rank(a, sort.field),
      y = rank(b, sort.field)
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1
    return x === y ? 0 : (x < y ? -1 : 1) * sort.dir
  })
  const buckets =
    group === 'none'
      ? [{ name: '', items: sorted, gross: 0, net: 0, move: null, day: null, open: null }]
      : groupRisk(sorted, group)
  return (
    <section className="tw-panel risk-positions">
      <h3>
        Scenario by position <small>{rows.length} marked</small>
      </h3>
      <div className="tw-actions">
        <label>
          Group by{' '}
          <select
            value={group}
            onChange={(e) => {
              choose(e.target.value as RiskGroup | 'none')
              toggle(new Set())
            }}
          >
            <option value="none">Individual symbols</option>
            <option value="underlying">Underlying</option>
            <option value="category">Market category</option>
            <option value="type">Instrument type</option>
          </select>
        </label>
        {group !== 'none' && (
          <>
            <button onClick={() => toggle(new Set(buckets.map((b) => b.name)))}>Collapse all</button>
            <button onClick={() => toggle(new Set())}>Expand all</button>
          </>
        )}
        <span className="tw-badge">Choose a symbol to override its move</span>
      </div>
      {group === 'category' && (
        <p className="tw-note">
          Curated workstation categories. Funds remain separate from holdings. Unclassified names appear
          under Other.
        </p>
      )}
      {group === 'underlying' && (
        <p className="tw-note">
          Groups standard option symbols with their stock. All values use marked premiums or stock value.
          No delta adjustment is applied.
        </p>
      )}
      <div className="tw-scroll">
        <table className="tw-table" aria-label="Scenario by position">
          <thead>
            <tr>
              {cols.map(([field, label]) => (
                <th
                  key={field}
                  aria-sort={
                    sort.field === field ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined
                  }
                >
                  <button
                    aria-label={'Sort by ' + label}
                    onClick={() =>
                      change({
                        field,
                        dir:
                          sort.field === field
                            ? -sort.dir
                            : field === 'symbol' || field === 'type'
                              ? 1
                              : -1,
                      })
                    }
                  >
                    {label}
                    {sort.field === field ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {buckets.map((b) => (
              <Fragment key={b.name}>
                {b.name && (
                  <tr className="risk-group">
                    <td>
                      <button
                        aria-expanded={!collapsed.has(b.name)}
                        onClick={() => {
                          const next = new Set(collapsed)
                          if (!next.delete(b.name)) next.add(b.name)
                          toggle(next)
                        }}
                      >
                        {collapsed.has(b.name) ? '▸' : '▾'} {b.name} · {b.items.length}
                      </button>
                    </td>
                    <td>{money(b.net)}</td>
                    <td>{money(b.gross)}</td>
                    <td>—</td>
                    <td>{pnl(ok ? b.move : null)}</td>
                    <td>{money(ok && valid(b.move) ? b.net + b.move : null)}</td>
                    {!hypothetical && (
                      <>
                        <td>{pnl(b.day)}</td>
                        <td>{pnl(b.open)}</td>
                      </>
                    )}
                    <td colSpan={3} />
                  </tr>
                )}
                {!collapsed.has(b.name) &&
                  b.items.map((p, i) => (
                    <tr key={p.symbol + i}>
                      <td>
                        <button onClick={() => focus(p.symbol)}>{p.symbol}</button>
                      </td>
                      <td>{money(p.value)}</td>
                      <td>{money(Math.abs(p.value))}</td>
                      <td>{ok ? signed(p.move, '%') : '—'}</td>
                      <td>{pnl(ok ? p.pnl : null)}</td>
                      <td>{money(ok ? p.value + p.pnl : null)}</td>
                      {!hypothetical && (
                        <>
                          <td>{pnl(p.dayPnl)}</td>
                          <td>{pnl(p.openPnl)}</td>
                        </>
                      )}
                      <td>{unitPrice(p.quantity)}</td>
                      <td>{money(p.last)}</td>
                      <td>{p.type}</td>
                    </tr>
                  ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function BetaPanel({
  source,
  rows,
  at,
  partial,
  stale,
}: {
  source: Source
  rows: RiskRow[]
  at: number
  partial: boolean
  stale: boolean
}) {
  const state = useBeta(rows, source, at, stale)
  const { benchmark, length, snapshot, result } = state
  const ready = result && result.covered === rows.length && !partial && !stale
  return (
    <section className="tw-panel risk-beta" aria-label="Beta weighting">
      <h3>
        Beta weighting{' '}
        <small>{source === 'demo' ? 'Simulated returns' : 'Daily returns'} · Completed sessions</small>
      </h3>
      <BetaControls state={state} />
      <p className="tw-note">
        Requests daily prices for the benchmark and up to 29 other stock or ETF symbols by gross value.{' '}
        {source === 'aries' && 'Only symbols go to the market history service. '}Requires the latest
        completed close and at least {Math.ceil(length * 0.8)} of {length} matching daily returns.
        Options and unknown instruments are excluded.
      </p>
      {result && snapshot && (
        <>
          <div className="risk-summary">
            <div>
              <small>
                {benchmark} close · {snapshot.dates.at(-1)}
              </small>
              {money(result.close)}
            </div>
            <div>
              <small>
                Covered · {result.covered}/{rows.length} marked
              </small>
              {rate(result.coverage)} of gross
            </div>
            <div>
              <small>{benchmark} equivalent shares</small>
              {ready ? signed(result.shares) : '—'}
            </div>
            <div>
              <small>Beta-weighted value</small>
              {money(ready ? result.dollars : null)}
            </div>
            <div>
              <small>If {benchmark} rises 1%</small>
              {pnl(ready && valid(result.dollars) ? result.dollars / 100 : null)}
            </div>
          </div>
          {!ready && (
            <p className="tw-note">
              <strong>Incomplete coverage.</strong> Totals require all positions to be marked and
              modeled.
            </p>
          )}
          <div className="tw-scroll">
            <table className="tw-table" aria-label="Beta weighted exposure">
              <thead>
                <tr>
                  {[
                    'Symbol',
                    'Beta',
                    benchmark + ' shares',
                    'Weighted $',
                    'Value',
                    'Pairs',
                    'R²',
                    'Coverage',
                  ].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.details.map((p, i) => (
                  <tr key={p.symbol + i}>
                    <td>{p.symbol}</td>
                    <td>{price(p.beta)}</td>
                    <td>{signed(p.shares)}</td>
                    <td>{money(p.dollars)}</td>
                    <td>{money(p.value)}</td>
                    <td>
                      {p.n}/{length}
                    </td>
                    <td>{rate(p.r2)}</td>
                    <td>{p.reason || 'Matched'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="tw-note">
            From {snapshot.dates[0]} through {snapshot.dates.at(-1)}. Each pair uses the same two
            adjacent session dates. Beta estimates a position’s sensitivity to {benchmark}. R² measures
            how much of its past variation the fit explains. Equivalent shares use current signed value ×
            beta ÷ the benchmark close. The 1% estimate is linear and ignores fees, dividends and changes
            in sensitivity.
          </p>
        </>
      )}
    </section>
  )
}
