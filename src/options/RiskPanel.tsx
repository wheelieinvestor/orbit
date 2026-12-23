import { useMemo, useState, type ReactNode } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import type { OptionContract } from '../../shared/model.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { createLeg, MAX_ENTRY, MAX_QUANTITY, positive, sameSeries } from './chain.ts'
import {
  assumedTimeLabel,
  profile,
  YEAR_SECONDS,
  expirationTime,
  type Leg,
  type Scenario,
  type Shares,
} from './payoff.ts'
import { ShareScenario } from './ShareScenario.tsx'
import { sharesLabel, supportsShares } from './mixedRisk.ts'
import { Dialog } from '../components/Core.tsx'
import { breakevens, dayLabel, ivText, money, price, strikeText, timestamp } from './display.ts'
import { PriceSlices } from './PriceSlices.tsx'
import { PayoffPlot } from './PayoffPlot.tsx'

interface Props {
  live?: ReactNode
  legs: Leg[]
  setLegs: (legs: Leg[]) => void
  shares: Shares | null
  setShares: (shares: Shares | null) => void
  asOf: number
  spot: number | null
  expiration: string
  contracts: Map<string, OptionContract>
  expanded: boolean
  onExpand: () => void
  compact: boolean
  symbol: string
  canRefresh: boolean
  initialRate: number
}

interface NumericProps {
  value: number
  onCommit: (n: number) => void
  integer?: boolean
  label: string
  max: number
}

function Numeric({ value, onCommit, integer, label, max }: NumericProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const valid = (n: number) =>
    positive(n) &&
    n <= max &&
    (integer ? Number.isInteger(n) : n >= 0.001 && Math.abs(n * 1000 - Math.round(n * 1000)) < 0.000001)
  const invalid = draft !== null && !valid(Number(draft))
  return (
    <input
      type="number"
      step={integer ? 1 : 0.001}
      min={integer ? 1 : 0.001}
      max={max}
      inputMode={integer ? 'numeric' : 'decimal'}
      className={integer ? 'op-qty' : 'op-leg-price'}
      aria-label={label}
      aria-invalid={invalid}
      title={
        invalid
          ? 'Enter a positive ' +
            (integer ? 'whole number' : 'premium with up to 3 decimals') +
            ' up to ' +
            max
          : label
      }
      value={draft ?? (integer ? value : price(value))}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => {
        if (draft !== null && valid(Number(draft)) && Number(draft) !== value) onCommit(Number(draft))
        setDraft(null)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setDraft(null)
          e.stopPropagation()
        }
      }}
    />
  )
}

function dateString(time: number, asOf: number) {
  if (time <= asOf) return 'Now'
  if (tradingDay(time) === tradingDay(asOf))
    return (
      new Date(time * 1000).toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'America/New_York',
      }) + ' ET'
    )
  return dayLabel(time)
}

export function RiskPanel({
  live,
  legs,
  setLegs,
  shares,
  setShares,
  asOf,
  spot,
  expiration,
  contracts,
  expanded,
  onExpand,
  compact,
  symbol,
  canRefresh,
  initialRate,
}: Props) {
  const [t, setTime] = useState(0)
  const [shift, setShift] = useState(0)
  const [flat, setFlat] = useState(false)
  const [flatVol, setFlatVol] = useState(30)
  const [rate, setRate] = useState(initialRate)
  const [dividends, setDividends] = useState(0)
  const [advanced, setAdvanced] = useState(false)
  const [details, setDetails] = useState(false)
  const [graph, setGraph] = useState(false)
  const [clear, setClear] = useState(false)
  const summary = useMemo(() => profile(legs, shares), [legs, shares])
  const effectiveExpiry = expirationTime(expiration)
  const timeRemaining = Math.max(0, effectiveExpiry - asOf)
  const scenarioTime = asOf + (timeRemaining * t) / 100
  const missingIv = legs.some((l) => !positive(l.iv))
  const needsFlat = missingIv && !flat
  const flatOnly = flat || missingIv
  const usingDefault = legs.some((l) => l.assumedMultiplier)
  const nonstandard = legs.some((l) => l.multiplier !== 100)
  const floor = !flatOnly && legs.some((l) => (l.iv ?? 0) + shift / 100 < 0)
  const scenario = useMemo<Scenario>(
    () => ({
      years: Math.max(0, effectiveExpiry - scenarioTime) / YEAR_SECONDS,
      ivShift: flatOnly ? 0 : shift / 100,
      flatIv: flatOnly ? flatVol / 100 : null,
      rate: rate / 100,
      yieldRate: dividends / 100,
    }),
    [effectiveExpiry, scenarioTime, flatOnly, shift, flatVol, rate, dividends],
  )
  const date = scenario.years === 0 ? 'Expiry' : dateString(scenarioTime, asOf)
  const breakeven = breakevens(summary.zeros)
  const reprice = (leg: Leg, flip = false) => {
    const current = contracts.get(leg.symbol)
    const side = flip ? (leg.side === 'buy' ? 'sell' : 'buy') : leg.side
    if (
      !canRefresh ||
      !current ||
      current.underlying !== symbol ||
      current.expiration !== expiration ||
      !sameSeries(leg, current)
    )
      return null
    const clock = side === 'buy' ? current.askTime : current.bidTime
    if (positive(clock) && clock > asOf + 5) return null
    return createLeg(current, side, leg.quantity)
  }
  const changedTerms = legs.some((l) => {
    const current = contracts.get(l.symbol)
    return current && !sameSeries(l, current)
  })
  const refreshed = legs.map((l) => reprice(l))
  const refreshable = refreshed.every((l): l is Leg => l !== null)
  const update = (id: string, values: Partial<Leg>) =>
    setLegs(legs.map((l) => (l.symbol === id ? { ...l, ...values } : l)))
  const reset = () => {
    setTime(0)
    setShift(0)
    setRate(initialRate)
    setDividends(0)
    setFlat(false)
    setFlatVol(30)
  }
  return (
    <section
      className={'op-risk' + (expanded ? ' op-risk-full' : '')}
      aria-label="Simulated options risk"
    >
      <div className="op-risk-head">
        <b>Risk profile</b>
        <span className="op-paper">{shares ? 'Mixed' : 'Simulation'}</span>
        <span className="op-risk-underlying">
          {symbol} · {expiration} · {legs.length} {legs.length === 1 ? 'leg' : 'legs'}
          {shares && ' + shares'}
        </span>
        <div className="op-spacer" />
        {clear ? (
          <div className="op-confirm">
            <button className="op-destructive" onClick={() => setLegs([])}>
              Clear legs
            </button>
            <button onClick={() => setClear(false)}>Cancel</button>
          </div>
        ) : (
          <>
            <button
              title="Reset all entry premiums and IVs to the available bid or ask snapshot"
              className="op-refresh"
              disabled={!refreshable}
              onClick={() => {
                if (refreshable) setLegs(refreshed)
              }}
            >
              <RotateCcw size={12} /> Reprice
            </button>
            <button
              className="op-icon"
              title="Clear all simulated legs"
              aria-label="Clear simulated legs"
              onClick={() => setClear(true)}
            >
              <Trash2 size={14} />
            </button>
          </>
        )}
        {!compact && (
          <button
            className="op-icon"
            title={expanded ? 'Show chain' : 'Expand risk profile'}
            aria-label={expanded ? 'Show chain' : 'Expand risk profile'}
            onClick={() => {
              setAdvanced(false)
              setDetails(false)
              onExpand()
            }}
          >
            {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>
        )}
      </div>
      <dl className="op-measures">
        <div>
          <dt>
            {summary.outlay > 1e-7 ? 'Net debit' : summary.outlay < -1e-7 ? 'Net credit' : 'Net cost'}
          </dt>
          <dd>{money(Math.abs(summary.outlay))}</dd>
        </div>
        <div>
          <dt>Max profit</dt>
          <dd className="op-up">{money(summary.maxGain)}</dd>
        </div>
        <div>
          <dt>Max loss</dt>
          <dd className="op-down">{money(summary.maxLoss)}</dd>
        </div>
        <div>
          <dt>Breakeven at expiry</dt>
          <dd title={breakeven}>{breakeven}</dd>
        </div>
      </dl>
      <div className="op-risk-body">
        <div className="op-position">
          {live}
          {supportsShares(symbol) && (
            <ShareScenario symbol={symbol} spot={spot} legs={legs} shares={shares} change={setShares} />
          )}
          <div className="op-legs">
            <div className="op-leg op-leg-labels">
              <span>Side</span>
              <span>Qty</span>
              <span>Strike</span>
              <span>Entry</span>
              <span>IV</span>
              <span />
            </div>
            {legs.map((l) => {
              const newSide = reprice(l, true)
              const info =
                l.symbol +
                ' · ' +
                timestamp(l.quotedAt) +
                ' · ' +
                l.multiplier +
                ' multiplier' +
                (l.assumedMultiplier ? ' assumed' : '')
              const id = strikeText(l.strike) + ' ' + l.type
              return (
                <div className="op-leg" key={l.symbol}>
                  <button
                    className={'op-leg-side ' + (l.side === 'buy' ? 'op-up' : 'op-down')}
                    aria-label={'Flip ' + id + ' to ' + (l.side === 'buy' ? 'sell' : 'buy')}
                    title={
                      newSide
                        ? 'Flip to ' + newSide.side + ' at ' + price(newSide.price)
                        : 'Opposite quote unavailable'
                    }
                    disabled={!newSide}
                    onClick={() => {
                      if (newSide) update(l.symbol, newSide)
                    }}
                  >
                    {l.side === 'buy' ? 'Buy' : 'Sell'}
                  </button>
                  <Numeric
                    value={l.quantity}
                    label={'Quantity for ' + id}
                    integer
                    max={MAX_QUANTITY}
                    onCommit={(quantity) => update(l.symbol, { quantity })}
                  />
                  <span className="op-strike-leg" title={info}>
                    {strikeText(l.strike)} {l.type === 'put' ? 'P' : 'C'}
                  </span>
                  <Numeric
                    value={l.price}
                    label={'Entry price for ' + id}
                    max={MAX_ENTRY}
                    onCommit={(entry) => update(l.symbol, { price: entry, quotedAt: null })}
                  />
                  <span className="op-leg-iv" title={info}>
                    {ivText(l.iv)}
                  </span>
                  <button
                    className="op-icon op-remove"
                    aria-label={'Remove ' + id}
                    title="Remove leg"
                    onClick={() => setLegs(legs.filter((x) => x.symbol !== l.symbol))}
                  >
                    <X size={13} />
                  </button>
                </div>
              )
            })}
          </div>
          <div className="op-controls">
            <label title={'Scenario date · ' + timestamp(scenarioTime)}>
              <span>Time</span>
              <input
                aria-label="Time toward expiration"
                type="range"
                min={0}
                max={100}
                value={t}
                disabled={timeRemaining === 0}
                onChange={(e) => setTime(Number(e.target.value))}
              />
              <output>{date}</output>
            </label>
            <label>
              <span>{flatOnly ? 'Flat IV' : 'IV shift'}</span>
              {flatOnly ? (
                <input
                  aria-label="Flat implied volatility"
                  type="range"
                  min={1}
                  max={250}
                  step={1}
                  value={flatVol}
                  onChange={(e) => setFlatVol(Number(e.target.value))}
                />
              ) : (
                <input
                  aria-label="Implied volatility shift"
                  type="range"
                  min={-50}
                  max={50}
                  value={shift}
                  onChange={(e) => setShift(Number(e.target.value))}
                />
              )}
              <output>{flatOnly ? flatVol + '%' : (shift > 0 ? '+' : '') + shift + ' pts'}</output>
            </label>
          </div>
          {advanced && (
            <div className="op-advanced">
              <div>
                <label>
                  <input
                    type="checkbox"
                    checked={flatOnly}
                    disabled={missingIv}
                    onChange={(e) => setFlat(e.target.checked)}
                  />{' '}
                  Flat IV
                </label>
                <button onClick={reset}>Reset model</button>
              </div>
              <div className="op-controls">
                <label>
                  <span>Rate</span>
                  <input
                    aria-label="Risk-free interest rate"
                    type="range"
                    min={-2}
                    max={15}
                    step={0.25}
                    value={rate}
                    onChange={(e) => setRate(+e.target.value)}
                  />
                  <output>{rate}%</output>
                </label>
                <label>
                  <span>Yield</span>
                  <input
                    aria-label="Dividend yield"
                    type="range"
                    min={0}
                    max={20}
                    step={0.25}
                    value={dividends}
                    onChange={(e) => setDividends(+e.target.value)}
                  />
                  <output>{dividends}%</output>
                </label>
              </div>
            </div>
          )}
          {expanded && positive(spot) && (
            <PriceSlices
              legs={legs}
              shares={shares}
              zeros={summary.zeros}
              spot={spot}
              scenario={scenario}
              date={date}
              compact={compact}
            />
          )}
        </div>
        <PayoffPlot
          legs={legs}
          shares={shares}
          spot={spot}
          summary={summary}
          scenario={scenario}
          date={date}
          expand={() => setGraph(true)}
        />
      </div>
      {graph && (
        <Dialog wide title={symbol + ' · Simulated P/L'} close={() => setGraph(false)}>
          <div className="op-workspace op-payoff-focus">
            <div className="op-payoff-position">
              {expiration} · {legs.length} option {legs.length === 1 ? 'leg' : 'legs'}
              {shares && ' · ' + sharesLabel(shares)}
            </div>
            <PayoffPlot
              focusGraph
              legs={legs}
              shares={shares}
              spot={spot}
              summary={summary}
              scenario={scenario}
              date={date}
            />
          </div>
        </Dialog>
      )}
      <div className="op-risk-foot">
        <button
          className={advanced ? 'op-active' : ''}
          aria-pressed={advanced}
          onClick={() => {
            if (!expanded) onExpand()
            setAdvanced(!advanced)
          }}
        >
          <SlidersHorizontal size={12} /> Model
        </button>
        <span className="op-terms">
          {nonstandard ? (
            <strong>Nonstandard multiplier · Review terms</strong>
          ) : usingDefault ? (
            <strong>100× assumed</strong>
          ) : (
            '100×'
          )}
          {needsFlat && <strong> · IV missing, using {flatVol}%</strong>}
          {floor && <strong> · IV floored at zero</strong>}
          {!refreshable && (
            <strong> · Reprice unavailable{changedTerms ? ' · Contract terms changed' : ''}</strong>
          )}
          <span>
            {' '}
            · {rate}% rate · {dividends}% yield · Excludes fees
          </span>
        </span>
        <button
          aria-expanded={details}
          onClick={() => {
            if (!expanded) onExpand()
            setDetails(!details)
          }}
        >
          Assumptions {details ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
        </button>
      </div>
      {details && (
        <div className="op-disclosure">
          <b>Hypothetical P/L in USD.</b> Expiration uses intrinsic value across all nonnegative prices.
          {shares &&
            ' Shares contribute their signed count times the price change from the fixed entry. Net cost includes the stock. The yield setting affects option prices only. Cash dividends, stock financing, borrow and margin are excluded.'}
          The dashed line uses European Black–Scholes–Merton pricing, 365 days per year and an assumed{' '}
          {assumedTimeLabel(expiration)} expiration. Quotes and IVs stay fixed until repriced. Adjusted
          deliverables, AM settlement, exercise, assignment, commissions and slippage are excluded.
          Verify actual contract terms before relying on any scenario.
          <div>
            {legs.map((leg) => (
              <span key={leg.symbol}>
                {leg.symbol} · {leg.multiplier}×{leg.assumedMultiplier ? ' assumed' : ''} ·{' '}
                {leg.quotedAt ? timestamp(leg.quotedAt) : 'Manual or untimed entry'}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
