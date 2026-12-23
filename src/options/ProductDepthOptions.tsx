import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChartSpline, ChevronLeft, ChevronRight, Plus, RefreshCw, X } from 'lucide-react'
import type { ProductDepthProps } from './ProductDepth.tsx'
import { ProductDepthPlot, depthColors, depthNumber } from './ProductDepthPlot.tsx'
import { timestamp, unitPrice } from '../lib/format.ts'
import { dateLabel, strikeText } from './display.ts'
import { expirationTime } from './payoff.ts'
import {
  bookTime,
  depthAge,
  depthDates,
  depthLines,
  depthMetrics,
  depthSides,
  depthWindow,
  maxDepthDates,
  readDepth,
  type DepthSide,
  type DepthSnapshot,
  type DepthMetric,
} from './productDepth.ts'

const metrics = Object.keys(depthMetrics) as DepthMetric[]
const isPercent = (m: DepthMetric) => depthMetrics[m][1].startsWith('%')
function stamp(t: number | null, asOf: number, threshold = 900) {
  const issue = depthAge(t, asOf, threshold)
  if (!t || issue === 'Time unknown') return 'Time unknown'
  return timestamp(t) + (issue ? ' · ' + issue : '')
}
function oldest(times: (number | null)[]) {
  return times.length && times.every((t) => t !== null) ? Math.min(...times) : null
}
function Inspector({
  snapshot,
  asOf,
  lines,
  colors,
  upper,
  lower,
  index,
  strike,
  onOpenChain,
  symbol,
}: Pick<ProductDepthProps, 'asOf' | 'onOpenChain' | 'symbol'> & {
  snapshot: DepthSnapshot
  lines: ReturnType<typeof depthLines>
  colors: Record<string, string>
  upper: DepthMetric
  lower: DepthMetric
  index: number
  strike: number
}) {
  return (
    <aside className="tw-panel pd-inspector" aria-label="Inspected series">
      <h3>
        Strike {strikeText(strike)} <small>Upper / Lower</small>
      </h3>
      {snapshot.series.map((s) => (
        <div key={s.date} className="pd-series">
          <div className="pd-row">
            <strong style={{ color: colors[s.date] }}>{dateLabel(s.date)}</strong>
            {onOpenChain && (
              <button aria-label={'Open chain ' + s.date} onClick={() => onOpenChain(symbol, s.date)}>
                Chain <ArrowUpRight size={13} />
              </button>
            )}
          </div>
          <span className={depthAge(s.at, asOf) ? 'pd-warn' : ''}>Read {stamp(s.at, asOf)}</span>
          {!!s.ambiguous && (
            <div className="pd-warn">{s.ambiguous} ambiguous strike / side pairs omitted</div>
          )}
          {!s.rows.size && <div className="pd-warn">No unique contracts</div>}
          {lines
            .filter((l) => l.date === s.date)
            .map((l) => {
              const sample = l.samples[index]
              const contracts = sample.contracts
              const age = oldest(contracts.map(bookTime))
              const lastAge = oldest(contracts.map((c) => c.lastTime))
              const useLast = upper === 'last' || lower === 'last'
              const label = l.type === 'Out of the money' ? (contracts[0]?.type ?? 'OTM') : l.type
              return (
                <div key={l.type} className="pd-reading">
                  <div className="pd-values">
                    <b>
                      <i
                        style={{
                          borderTopColor: colors[s.date],
                          borderTopStyle: l.dashed ? 'dashed' : 'solid',
                        }}
                      />
                      {label}
                    </b>
                    <span>{depthNumber(sample.upper, isPercent(upper))}</span>
                    <span>{depthNumber(sample.lower, isPercent(lower))}</span>
                  </div>
                  {sample.issue ? (
                    <span className="pd-warn">{sample.issue}</span>
                  ) : (
                    <>
                      <div className={depthAge(age, asOf) ? 'pd-warn' : ''}>
                        Quote {stamp(age, asOf)}
                      </div>
                      {useLast && (
                        <div className={depthAge(lastAge, asOf) ? 'pd-warn' : ''}>
                          Trade {stamp(lastAge, asOf)}
                        </div>
                      )}
                      {(sample.upper === null || sample.lower === null) && (
                        <div className="pd-warn">Missing or invalid input</div>
                      )}
                    </>
                  )}
                </div>
              )
            })}
        </div>
      ))}
    </aside>
  )
}

function Charts({
  snapshot,
  asOf,
  onOpenChain,
  symbol,
  colors,
}: Pick<ProductDepthProps, 'asOf' | 'onOpenChain' | 'symbol'> & {
  snapshot: DepthSnapshot | null
  colors: Record<string, string>
}) {
  const [count, setCount] = useState(21)
  const [center, setCenter] = useState<number | null>(null)
  const [strike, pick] = useState<number | null>(null)
  const [side, setSide] = useState<DepthSide>('All')
  const [upper, top] = useState<DepthMetric>('mark')
  const [lower, bottom] = useState<DepthMetric>('delta')
  const spot = snapshot?.spot ?? null
  const { strikes, all, nearest } = useMemo(
    () => depthWindow(snapshot?.series ?? [], center ?? spot, count),
    [snapshot, center, spot, count],
  )
  const index =
    strike !== null && strikes.includes(strike) ? strikes.indexOf(strike) : strikes.indexOf(nearest)
  const lines = useMemo(
    () => (snapshot ? depthLines(snapshot, strikes, side, upper, lower) : []),
    [snapshot, strikes, side, upper, lower],
  )
  if (!snapshot) return null
  const { spotTime, closeDate } = snapshot
  const books = lines.flatMap((l) => l.samples.flatMap((p) => p.contracts))
  const ageWarnings = books.filter((c) => !!depthAge(bookTime(c), asOf)).length
  if (!strikes.length)
    return (
      <p role="status" className="tw-note">
        No contracts returned for these expirations. Choose another date.
      </p>
    )
  function inspect(i: number) {
    pick(strikes[i])
  }
  function chart(which: 'upper' | 'lower') {
    const metric = which === 'upper' ? upper : lower
    const name = which === 'upper' ? 'Upper' : 'Lower'
    const curves = lines.map((l) => ({
      label: l.date + ' ' + l.type,
      color: colors[l.date],
      dashed: l.dashed,
      values: l.samples.map((p) => p[which]),
    }))
    const covered = curves.reduce((total, l) => total + l.values.filter((v) => v !== null).length, 0)
    return (
      <div className="tw-panel pd-chart">
        <div className="pd-band">
          <label>
            {name}
            <select
              aria-label={name}
              value={metric}
              onChange={(e) => (which === 'upper' ? top : bottom)(e.target.value as DepthMetric)}
            >
              {metrics.map((m) => (
                <option key={m} value={m}>
                  {depthMetrics[m][0]}
                </option>
              ))}
            </select>
          </label>
          <span>{depthMetrics[metric][1]}</span>
          <span className="pd-count">
            {covered} / {curves.length * strikes.length} points
          </span>
        </div>
        <ProductDepthPlot
          title={name + ' · ' + depthMetrics[metric][0]}
          axis={strikes}
          labels={strikes.map(strikeText)}
          curves={curves}
          cursor={index}
          inspect={inspect}
          percent={isPercent(metric)}
          spot={spot}
          split={side === 'Out of the money'}
        />
        <div className="pd-mobile-values">
          {curves.map((c, i) => (
            <span key={c.label} style={{ color: c.color }}>
              {lines[i].date.slice(5)} {side === 'All' && (c.dashed ? 'P ' : 'C ')}
              <b>{depthNumber(c.values[index], isPercent(metric))}</b>
            </span>
          ))}
        </div>
      </div>
    )
  }
  return (
    <>
      <div className="pd-toolbar">
        <label>
          Show
          <select
            aria-label="Option side"
            value={side}
            onChange={(e) => setSide(e.target.value as DepthSide)}
          >
            {depthSides.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Strikes
          <select aria-label="Strikes" value={count} onChange={(e) => setCount(Number(e.target.value))}>
            {[9, 15, 21, 41, 81, 161].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label>
          Center
          <select
            aria-label="Center strike"
            value={center === null ? '' : nearest}
            onChange={(e) => {
              setCenter(Number(e.target.value) || null)
              pick(null)
            }}
          >
            <option value="">{spot === null ? 'Middle' : 'Nearest spot'}</option>
            {all.map((r) => (
              <option key={r.strike} value={r.strike}>
                {strikeText(r.strike)}
              </option>
            ))}
          </select>
        </label>
        <div className="pd-pager">
          <button aria-label="Previous strike" disabled={index <= 0} onClick={() => inspect(index - 1)}>
            <ChevronLeft size={14} />
          </button>
          <strong>Strike {strikeText(strikes[index])}</strong>
          <button
            aria-label="Next strike"
            disabled={index >= strikes.length - 1}
            onClick={() => inspect(index + 1)}
          >
            <ChevronRight size={14} />
          </button>
        </div>
      </div>
      <div className="pd-caption">
        <b>
          {closeDate ? 'Close ' + closeDate : 'Spot'} {unitPrice(spot)}
        </b>
        <span className={depthAge(spotTime, asOf, 90) ? 'pd-warn' : ''}>
          {stamp(spotTime, asOf, 90)}
        </span>
        <span>
          {strikes.length} of {all.length} strikes
        </span>
        {side === 'All' && <span>Calls solid · Puts dashed</span>}
        {side === 'Out of the money' && <span>Puts below spot · Calls above</span>}
        {side === 'Average' && <span>Mean of paired calls and puts</span>}
        {ageWarnings > 0 && (
          <span className="pd-warn">{ageWarnings} older or unverified quote times</span>
        )}
      </div>
      {spot === null && (
        <p role="status" className="tw-note pd-warn">
          No underlying price. OTM selection, intrinsic, extrinsic and modeled values need spot.
        </p>
      )}
      {[upper, lower].some((m) => depthMetrics[m][0].endsWith('· model')) && (
        <p className="tw-note pd-warn">
          European model · 0% rate and yield · Contract IV held constant · Estimated probabilities, no
          forecast
        </p>
      )}
      <div className="pd-grid">
        <div className="pd-plots">
          {chart('upper')}
          {chart('lower')}
        </div>
        <Inspector
          strike={strikes[index]}
          {...{ snapshot, asOf, lines, colors, upper, lower, index, onOpenChain, symbol }}
        />
      </div>
    </>
  )
}

export function ProductDepthOptions({ source, symbol, asOf, quote, onOpenChain }: ProductDepthProps) {
  const [dates, list] = useState<string[]>([])
  const [selected, select] = useState<string[]>([])
  const [colors, paint] = useState<Record<string, string>>({})
  const [snapshot, replace] = useState<DepthSnapshot | null>(null)
  const [error, fail] = useState('')
  const [pending, wait] = useState('')
  const [controls, toggle] = useState(false)
  const request = useRef<AbortController | null>(null)
  const available = dates.filter((d) => expirationTime(d) > asOf)
  const ready = selected.filter((d) => available.includes(d))
  const expired = ready.length !== selected.length
  const remaining = available.filter((d) => !ready.includes(d))
  function cancel() {
    request.current?.abort()
    request.current = null
    wait('')
  }
  useEffect(() => {
    function clear() {
      cancel()
      replace(null)
      fail('')
    }
    function hide() {
      if (!document.hidden) return
      cancel()
      if (source !== 'demo') clear()
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('aries:disconnect', clear)
    return () => {
      request.current?.abort()
      request.current = null
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('aries:disconnect', clear)
    }
  }, [source])
  function choose(next: string[]) {
    fail('')
    replace(null)
    const sorted = [...next].sort()
    select(sorted)
    paint((old) => {
      const palette: Record<string, string> = {}
      for (const d of sorted) if (old[d]) palette[d] = old[d]
      for (const d of sorted)
        palette[d] ??= depthColors.find((c) => !Object.values(palette).includes(c))!
      return palette
    })
  }
  async function load(reset: boolean) {
    if (request.current || document.hidden) return
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    replace(null)
    fail('')
    wait('Checking expirations…')
    try {
      const options = await depthDates(source, symbol, asOf, signal)
      signal.throwIfAborted()
      list(options)
      const wanted = reset ? options.slice(0, 2) : ready.filter((d) => options.includes(d))
      choose(wanted)
      if (!options.length) {
        fail('No unexpired series listed for ' + symbol + '.')
        return
      }
      if (!reset && wanted.length !== selected.length) {
        fail('An expiration is no longer listed. Choose the series to load.')
        return
      }
      wait('Loading ' + wanted.length + (wanted.length === 1 ? ' chain…' : ' chains…'))
      const result = await readDepth(source, symbol, quote, asOf, options, wanted, signal)
      signal.throwIfAborted()
      toggle(false)
      replace(result)
    } catch (e) {
      if (!signal.aborted)
        fail(
          e instanceof Error && /rate limit/i.test(e.message)
            ? 'Market data rate limit reached. Wait before refreshing.'
            : 'Could not verify the full snapshot. Check market access or choose another expiration.',
        )
    } finally {
      if (request.current === controller) {
        request.current = null
        wait('')
      }
    }
  }
  const loaded =
    snapshot && !expired && snapshot.series.map((s) => s.date).join() === ready.join() ? snapshot : null
  const first = !dates.length || !available.length
  return (
    <div className="pd-options" data-compact={!!loaded && !controls}>
      {loaded && (
        <div className="pd-mobile-controls">
          <button aria-expanded={controls} onClick={() => toggle(!controls)}>
            Series &amp; strikes
          </button>
          <span>
            {symbol} · {ready.length} {ready.length === 1 ? 'expiry' : 'expiries'}
          </span>
        </div>
      )}
      <div className="pd-toolbar">
        <strong>{symbol}</strong>
        {ready.map((d) => (
          <span key={d} className="pd-chip">
            <input
              type="color"
              aria-label={'Color ' + d}
              value={colors[d]}
              onChange={(e) => paint({ ...colors, [d]: e.target.value })}
            />
            {dateLabel(d)}
            <button
              disabled={!!pending}
              aria-label={'Remove ' + d}
              onClick={() => choose(ready.filter((x) => x !== d))}
            >
              <X size={13} />
            </button>
          </span>
        ))}
        {!first && ready.length < maxDepthDates && !!remaining.length && (
          <label>
            <Plus size={13} />
            <select
              disabled={!!pending}
              aria-label="Add expiration"
              value=""
              onChange={(e) => choose([...ready, e.target.value])}
            >
              <option disabled value="">
                Add expiration
              </option>
              {remaining.map((d) => (
                <option value={d} key={d}>
                  {dateLabel(d)}
                </option>
              ))}
            </select>
          </label>
        )}
        {pending ? (
          <>
            <span role="status">{pending}</span>
            <button onClick={cancel}>Cancel</button>
          </>
        ) : (
          <button className="tw-primary" onClick={() => void load(first || expired || !ready.length)}>
            {loaded ? <RefreshCw size={13} /> : <ChartSpline size={14} />}
            {first
              ? 'Load depth'
              : loaded
                ? 'Refresh depth'
                : expired || !ready.length
                  ? 'Load nearest'
                  : 'Load series'}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="tw-note pd-warn">
          {error}
        </p>
      )}
      {expired && (
        <p role="status" className="tw-note pd-warn">
          An expiration passed its assumed close. Reload the listed series.
        </p>
      )}
      <Charts {...{ asOf, onOpenChain, symbol, colors }} snapshot={loaded} />
      {!loaded && !pending && (
        <div className="pd-empty">
          <ChartSpline size={30} />
          <h3>{first ? 'Compare option series by strike' : 'Choose up to three expirations'}</h3>
          <p>
            {first
              ? 'Load the nearest two listed expirations for ' +
                symbol +
                '. Change the underlying in the symbol bar.'
              : 'Load your selection together to compare quotes, volatility and sensitivities.'}
          </p>
          <p>
            Manual snapshots only. Each load checks the list, then reads one chain per selected date.
          </p>
        </div>
      )}
      <details className="pd-help">
        <summary>Reading the curves, units and estimates</summary>
        <p>
          Move across either plot, tap a point or use arrow keys, Home and End. Both plots share the
          strike. The green guide marks the frozen underlying price.
        </p>
        <p>
          Mark is the bid/ask midpoint, including zero bids. Missing or crossed quotes leave gaps.
          Premium is in dollars per share or index point before any multiplier. Extrinsic value can be
          negative when quotes and spot differ in time.
        </p>
        <p>
          IV is annualized. Delta and gamma use a $1 underlying move. Theta uses a day. Vega and modeled
          rho use one percentage point. Chain Greeks use these display conventions without provider
          rescaling. Average requires both sides with the same option root and matching known
          multipliers.
        </p>
        <p>
          Read times differ from quote and trade times. Paired values show the older time. Warnings start
          at 15 minutes for chains and option quotes, 90 seconds for spot. IV, Greeks, open interest and
          volume may update separately. Data may be delayed.
        </p>
        <p>
          Orbit estimates theoretical price, rho and probabilities using fixed contract IV, zero interest
          and dividends, 365 days per year and assumed equity session close. Touch uses continuous paths
          until expiry. Early exercise, gaps and special settlement are excluded.
        </p>
      </details>
    </div>
  )
}
