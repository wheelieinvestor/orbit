import { useChain, useExpirations } from '../lib/data.ts'
import { useDraftSource } from '../components/viewDocument.ts'
import { OptionPaper } from './OptionPaper.tsx'
import { Dialog } from '../components/Core.tsx'
import { loadSimulation, saveDraft, optionKey } from './draft.ts'
import { mixedExample, mixedExamples, supportsShares, sharesLabel } from './mixedRisk.ts'
import { TermLab } from './TermLab.tsx'
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { boards } from './contractLinks.ts'
import { ContractLinks } from './ChainLinkPanel.tsx'
import { CalendarDays, ChartSpline, Crosshair, Layers3, LoaderCircle, Sigma } from 'lucide-react'
import type { OptionContract, Quote, Source } from '../../shared/model.ts'
import {
  applyQuote,
  buildExample,
  closestStrike,
  EXAMPLES,
  MAX_LEGS,
  positive,
  seriesRows,
  type Example,
} from './chain.ts'
import {
  assumedTimeLabel,
  daysToExpiry,
  expirationTime,
  type Direction,
  type Leg,
  type Shares,
} from './payoff.ts'
import { dateLabel, ivText, price, timestamp } from './display.ts'
import { RiskPanel } from './RiskPanel.tsx'
import { OptionsAnalysis } from './OptionsAnalysis.tsx'
import { OptionTable } from './OptionTable.tsx'
import {
  loadSettings,
  saveSettings,
  strikeWindow,
  isCustom,
  type Settings,
  type StrikeWindow,
} from './chainLayout.ts'
import { ColumnControls, DateFinder, StrikeControls } from './ChainControls.tsx'
import { StrategyControls, StrategyTable } from './StrategyTable.tsx'
import type { Plan } from './strategyChain.ts'
import './options.css'
import './chain.css'
import './mixedRisk.css'

export interface OptionsWorkspaceProps {
  onOpenChain?: (symbol: string, date: string) => void
  analysisView?: 'Risk Profile' | 'Probability Analysis' | 'IV & skew'
  symbol: string
  quote: Quote | null
  expirations: string[]
  expiration: string
  onExpirationChange: (expiry: string) => void
  chain: OptionContract[] | null
  chainAt?: number
  loading?: boolean
  error?: string | null
  source?: Source
  asOf: number
}

export function OptionDesk({
  symbol,
  onOpenChain,
  quote,
  source,
  asOf,
  analysisView,
  expiration,
  onExpiration,
}: {
  analysisView?: 'Risk Profile' | 'Probability Analysis' | 'IV & skew'
  expiration?: string
  onExpiration?: (expiry: string) => void
  onOpenChain?: (symbol: string, date: string) => void
  symbol: string
  quote: Quote | null
  source: Source
  asOf: number
}) {
  const expiries = useExpirations(source, symbol)
  const [selected, choose] = useState<Record<string, string>>({})
  const dates = expiries.data?.data ?? []
  // Only default to the first listing when there is no explicit selection or handoff.
  const requested = expiration ?? selected[symbol] ?? dates[0]
  const expiry = requested && dates.includes(requested) ? requested : ''
  const chain = useChain(source, symbol, expiry)
  const error =
    expiries.error?.message ??
    chain.error?.message ??
    (requested && !expiry && expiries.isSuccess
      ? `${symbol} ${requested} is unavailable. ` +
        (dates.length ? 'Choose another expiration.' : 'No expirations are listed.')
      : null)
  return (
    <OptionsWorkspace
      onOpenChain={onOpenChain}
      symbol={symbol}
      quote={quote}
      source={source}
      asOf={asOf}
      expirations={dates}
      expiration={expiry}
      analysisView={analysisView}
      onExpirationChange={(v) => {
        choose((old) => ({ ...old, [symbol]: v }))
        onExpiration?.(v)
      }}
      chain={error ? null : (chain.data?.data ?? null)}
      chainAt={error ? undefined : chain.data?.at}
      loading={expiries.isLoading || chain.isLoading}
      error={error}
    />
  )
}

const empty: OptionContract[] = []
const examples = Object.keys(EXAMPLES) as Example[]
function Series({
  analysisView,
  onOpenChain,
  symbol,
  quote,
  expirations,
  expiration,
  onExpirationChange,
  chain,
  chainAt,
  loading,
  error,
  source,
  asOf,
  draftKey,
  width,
  height,
  settings,
  setSettings,
  range,
  setRange,
  plan,
  setPlan,
}: OptionsWorkspaceProps & {
  draftKey: string
  width: number
  height: number
  settings: Settings
  setSettings: (next: Settings) => void
  range: StrikeWindow
  setRange: (next: StrikeWindow) => void
  plan: Plan | null
  setPlan: (next: Plan | null) => void
}) {
  const draftSource = useDraftSource(source ?? 'local')
  const board = boards[source ?? 'demo']
  const links = useSyncExternalStore(board.subscribe, board.current, board.current)
  const small = width < 735 || height < 520
  const phone = small && width <= 1024
  const short = phone && width >= 535 && height < 385
  const tight = short || (width < 535 && height < 486)
  const [showExamples, chooseExample] = useState(false)
  const [{ legs, shares }, setDraft] = useState(() => loadSimulation(draftKey, symbol))
  const [full, setFull] = useState(analysisView === 'Risk Profile')
  const [centerRequest, center] = useState(0)
  const [mobileRisk, setMobileRisk] = useState(analysisView === 'Risk Profile')
  const [info, setInfo] = useState(false)
  const [term, showTerm] = useState(false)
  const [lab, showLab] = useState(false)
  const [analysis, setAnalysis] = useState<'Contract scan' | 'Statistics' | null>(null)
  const validDates = useMemo(
    () => [...new Set(expirations.filter((d) => Number.isFinite(expirationTime(d))))].sort(),
    [expirations],
  )
  const active = validDates.includes(expiration)
  const spot = quote?.symbol === symbol && positive(quote.last) ? quote.last : null
  const { rows, ambiguous } = useMemo(
    () => seriesRows(active ? (chain ?? empty) : empty, symbol, expiration),
    [active, chain, symbol, expiration],
  )
  const bySymbol = useMemo(() => {
    const map = new Map<string, OptionContract>()
    for (const r of rows) {
      if (r.call) map.set(r.call.symbol, r.call)
      if (r.put) map.set(r.put.symbol, r.put)
    }
    return map
  }, [rows])
  const strikeIndex = closestStrike(rows, spot)
  const nearest = spot !== null ? rows[strikeIndex] : undefined
  const atmIv = [nearest?.call?.iv, nearest?.put?.iv].filter(positive)
  const iv = atmIv.length ? atmIv.reduce((sum, v) => sum + v, 0) / atmIv.length : null
  const { shown, reason } = strikeWindow(
    rows,
    strikeIndex,
    range,
    spot,
    iv,
    expirationTime(expiration) - asOf,
  )
  const ended = active && asOf >= expirationTime(expiration)
  const canRefresh = !error && !ended && active && rows.length > 0
  const hasLegs = legs.length > 0
  const offerExamples = !plan && !reason && !hasLegs && canRefresh
  const presetButtons = offerExamples && (
    <div className={'op-presets' + (supportsShares(symbol) ? ' op-mixed-examples' : '')}>
      {examples.map((name) => {
        const sample = nearest ? buildExample(rows, strikeIndex, name) : null
        const description = sample
          ? sample.map((l) => l.side + ' ' + l.strike + ' ' + l.type).join(', ')
          : 'Required strikes or quotes unavailable'
        return (
          <button
            key={name}
            type="button"
            aria-label={name}
            disabled={!sample}
            title={sample ? 'Simulate ' + description : description}
            onClick={() => {
              if (!sample) return
              chooseExample(false)
              setLegs(sample)
              if (small) setMobileRisk(true)
            }}
          >
            {name}
            {showExamples && <small>{description}</small>}
          </button>
        )
      })}
      {supportsShares(symbol) &&
        mixedExamples.map((name) => {
          const sample = mixedExample(nearest, symbol, spot, name, asOf)
          const leg = sample?.legs[0]
          const hint =
            sample && leg
              ? sharesLabel(sample.shares) +
                ' · ' +
                leg.side +
                ' ' +
                leg.strike +
                ' ' +
                leg.type +
                ' · Model only'
              : 'Requires a spot price and a quoted 100-share contract'
          return (
            <button
              key={name}
              type="button"
              aria-label={name}
              disabled={!sample}
              title={hint}
              onClick={() => {
                if (!sample) return
                chooseExample(false)
                setLegs(sample.legs, sample.shares)
                if (small) setMobileRisk(true)
              }}
            >
              {name}
              {showExamples && <small>{hint}</small>}
            </button>
          )
        })}
    </div>
  )
  const contracts = legs.reduce((total, l) => total + l.quantity, 0)
  const riskOnly = hasLegs && (small ? mobileRisk : full)
  const showRisk = hasLegs && (!small || mobileRisk)
  const missing = !active || !rows.length
  const loadingEmpty = loading && missing
  const hasOld = useMemo(
    () =>
      rows.some((r) =>
        [r.call, r.put].some(
          (c) => c && [c.askTime, c.bidTime].some((v) => positive(v) && asOf - v > 900),
        ),
      ),
    [rows, asOf],
  )
  const invalidDraft = hasLegs && !Number.isFinite(expirationTime(expiration))
  const setLegs = (next: Leg[], stock: Shares | null = shares) => {
    const nextShares = next.length ? stock : null
    setDraft({ legs: next, shares: nextShares })
    saveDraft(draftKey, next, nextShares)
    if (!next.length) {
      setFull(false)
      setMobileRisk(false)
    }
  }
  const select = (c: OptionContract, side: Direction) => {
    if (
      !canRefresh ||
      bySymbol.get(c.symbol) !== c ||
      c.expiration !== expiration ||
      c.underlying !== symbol
    )
      return

    const next = applyQuote(legs, c, side)
    if (next) {
      setLegs(next)
      if (analysisView === 'Risk Profile' && next.length) {
        setMobileRisk(true)
        setFull(true)
      }
    }
  }
  if (analysisView && analysisView !== 'Risk Profile' && active && !error && rows.length) {
    return (
      <div className="orbit-option-analysis">
        <div className="op-toolbar">
          <div className="op-market">
            <b>{symbol}</b>
            <span>{price(spot)}</span>
          </div>
          <label className="op-date">
            <CalendarDays size={14} />
            <select
              aria-label="Expiration"
              value={expiration}
              onChange={(e) => onExpirationChange(e.target.value)}
            >
              {validDates.map((d) => (
                <option key={d} value={d}>
                  {width < 620 || short ? d : dateLabel(d) + ' · ' + daysToExpiry(d, asOf) + ' DTE'}
                </option>
              ))}
            </select>
          </label>
          <span className="op-spacer" />
          <span className="op-paper">
            {shares ? 'Mixed' : hasLegs ? legs.length + ' legs' : 'Underlying'}
          </span>
        </div>
        <OptionsAnalysis
          embedded={analysisView === 'IV & skew' ? 'IV & skew' : 'Probability'}
          chainAt={chainAt}
          ambiguous={ambiguous}
          rows={rows}
          symbol={symbol}
          spot={spot}
          legs={legs}
          shares={shares}
          expiration={expiration}
          dates={validDates}
          asOf={asOf}
          source={source}
          close={() => {}}
        />
      </div>
    )
  }
  const emptyMessage =
    error ||
    (loadingEmpty
      ? 'Loading contracts for ' + symbol + '…'
      : !validDates.length
        ? 'No listed expirations available for ' + symbol + '.'
        : !active
          ? 'Choose an expiration to view contracts.'
          : 'No matching contracts for ' + symbol + ' on ' + dateLabel(expiration) + '.')
  return (
    <div
      className={
        'op-inner' +
        (riskOnly ? ' op-only' : '') +
        (phone ? ' op-small' : '') +
        (short ? ' op-short' : '')
      }
    >
      {analysisView === 'Risk Profile' && !hasLegs && (
        <div className="orbit-risk-intro">
          Select an ask to simulate buying or a bid to simulate selling. The risk profile opens when you
          add a leg.
        </div>
      )}
      <div className="op-toolbar">
        <div className="op-market">
          <b>{symbol}</b>
          <span
            title={
              quote?.symbol === symbol
                ? quote.closeDate
                  ? 'Session close · ' + quote.closeDate
                  : timestamp(quote.lastTime)
                : 'Underlying price unavailable'
            }
          >
            {price(spot)}
          </span>
        </div>
        <div className="op-date">
          <DateFinder dates={validDates} active={expiration} asOf={asOf} pick={onExpirationChange} />
          <select
            aria-label="Expiration"
            value={active ? expiration : ''}
            disabled={!validDates.length}
            onChange={(e) => onExpirationChange(e.target.value)}
          >
            {!active && (
              <option value="" disabled>
                {loading ? 'Loading…' : 'Expiration'}
              </option>
            )}
            {validDates.map((d) => (
              <option value={d} key={d}>
                {width < 620 || short ? d : dateLabel(d) + ' · ' + daysToExpiry(d, asOf) + ' DTE'}
              </option>
            ))}
          </select>
        </div>
        <span className="op-iv" title="Mean of the available implied volatilities at the nearest strike">
          ATM IV <b>{ivText(iv)}</b>
        </span>
        <div className="op-spacer" />
        {loading && !missing && (
          <LoaderCircle size={13} className="op-loading" aria-label="Refreshing chain" />
        )}
        <button
          className="op-analyze"
          aria-label="Analyze options"
          title="Scan contracts, view statistics, compare IV and model expiry probabilities"
          disabled={!active || missing || !!error}
          onClick={() => setAnalysis('Contract scan')}
        >
          {short && width < 660 ? <Sigma size={15} /> : 'Analyze'}
        </button>
        {source && !(phone && riskOnly) && (
          <button
            className="op-analyze op-dates"
            aria-label="Compare option expirations"
            disabled={!canRefresh || !!shares}
            title={
              shares
                ? 'Remove shares to use the options-only spread lab'
                : 'Add contracts across dates and compare risk'
            }
            onClick={() => showTerm(true)}
          >
            {small ? <Layers3 size={14} /> : <CalendarDays size={14} />}
            {!small && ' Spread lab'}
          </button>
        )}
        {term && source && !shares && (
          <TermLab
            source={source}
            symbol={symbol}
            spot={spot}
            asOf={asOf}
            initial={legs.map((l) => ({ ...l, expiration }))}
            startDate={expiration}
            close={() => showTerm(false)}
            onApply={(date, next) => {
              if (date === expiration) setLegs(next)
              else {
                saveDraft(optionKey(draftSource, symbol, date), next)
                onExpirationChange(date)
              }
              showTerm(false)
              if (small) setMobileRisk(true)
            }}
          />
        )}
        {small && hasLegs && (
          <button
            className="op-mobile-toggle"
            aria-label={mobileRisk ? 'Chain' : 'Risk (' + legs.length + ')'}
            onClick={() => setMobileRisk(!mobileRisk)}
          >
            {mobileRisk ? <Layers3 size={13} /> : <ChartSpline size={13} />}
            {(!short || width >= 660 || riskOnly) &&
              (mobileRisk ? 'Chain' : 'Risk (' + legs.length + ')')}
          </button>
        )}
        {!riskOnly && (
          <div className="op-table-tools">
            <StrategyControls plan={plan} setPlan={setPlan} />
            {!plan && <ColumnControls settings={settings} onChange={setSettings} />}
            <StrikeControls
              range={range}
              onChange={(next) => {
                setRange(next)
                center((n) => n + 1)
              }}
            />
            <button
              className="op-recenter"
              disabled={!nearest || !shown.length}
              onClick={() => center((n) => n + 1)}
              title="Center nearest strike"
              aria-label="Center nearest strike"
            >
              <Crosshair size={14} /> ATM
            </button>
          </div>
        )}
      </div>
      {!riskOnly && links.selected !== undefined && (
        <ContractLinks
          board={board}
          targets={links.targets}
          symbol={symbol}
          date={expiration}
          contracts={bySymbol}
          spot={spot}
          asOf={asOf}
          ready={canRefresh}
          source={source ?? 'demo'}
          dates={validDates}
          onDate={onExpirationChange}
          onOpenChain={onOpenChain}
          replacing={hasLegs}
          replacingShares={!!shares}
          onStage={(leg) => {
            setLegs([leg], null)
            setPlan(null)
            if (small) setMobileRisk(true)
            if (analysisView === 'Risk Profile') setFull(true)
          }}
        />
      )}
      {!missing && (error || ended || ambiguous > 0) && (
        <div className="op-warning" role="status">
          {error
            ? 'Snapshot held · ' + error
            : ended
              ? 'Past the assumed ' + assumedTimeLabel(expiration) + ' expiration. New entries disabled.'
              : ambiguous + ' ambiguous strike sides omitted.'}
        </div>
      )}
      {!riskOnly &&
        (missing ? (
          <div className="op-empty" role="status">
            {loadingEmpty ? <LoaderCircle className="op-loading" size={21} /> : <Layers3 size={23} />}
            <span>{emptyMessage}</span>
          </div>
        ) : (
          <>
            {reason ? (
              <div className="op-empty" role="status">
                {reason}
                <button className="op-active" onClick={() => setRange({ kind: 'count', value: 0 })}>
                  Show all strikes
                </button>
              </div>
            ) : plan ? (
              <StrategyTable
                rows={rows}
                shown={shown}
                plan={plan}
                atm={nearest?.strike ?? null}
                symbol={symbol}
                centerRequest={centerRequest}
                canStage={canRefresh}
                asOf={asOf}
                replacing={hasLegs}
                replacingShares={!!shares}
                compact={phone}
                onStage={(next) => {
                  setLegs(next, null)
                  setPlan(null)
                  if (small) setMobileRisk(true)
                  if (analysisView === 'Risk Profile') setFull(true)
                }}
              />
            ) : (
              <OptionTable
                source={source}
                rows={shown}
                atm={nearest?.strike ?? null}
                spot={spot}
                settings={settings}
                width={width}
                legs={legs}
                onSelect={select}
                targets={links.targets}
                onSend={(n, c) => {
                  if (canRefresh && bySymbol.get(c.symbol) === c) board.send(n, c)
                }}
                centerRequest={centerRequest}
                disabled={!canRefresh}
                compact={phone}
                heightKey={phone ? Number(short) : Number(showRisk)}
                asOf={asOf}
              />
            )}
            <div className="op-table-status">
              {!plan && (
                <span className="op-key">
                  <i /> ITM
                </span>
              )}
              {phone && hasLegs ? (
                <span aria-live="polite">
                  {contracts} {contracts === 1 ? 'contract' : 'contracts'}
                </span>
              ) : (
                <span className="op-count">
                  {shown.length} / {rows.length} strikes
                </span>
              )}
              {hasOld && (
                <span
                  className="op-older"
                  title="A small amber dot marks quotes more than 15 minutes behind the workspace clock."
                >
                  ● &gt;15m
                </span>
              )}
              <div className="op-spacer" />
              {tight && offerExamples && (
                <button
                  className="op-book"
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => chooseExample(true)}
                >
                  Examples
                </button>
              )}
              {width >= 820 && !short && (
                <button
                  className="op-book"
                  type="button"
                  aria-haspopup="dialog"
                  disabled={!active || missing || !!error}
                  onClick={() => setAnalysis('Statistics')}
                >
                  Today’s options statistics
                </button>
              )}
              {shares ? (
                <span
                  className="op-mixed-only"
                  title="Remove the share leg to use the options-only paper ticket"
                >
                  Model only
                </span>
              ) : (
                <button className="op-book" onClick={() => showLab(true)}>
                  Paper &amp; test
                </button>
              )}
              {plan ? (
                <span className="oc-advice">Select net cost to review</span>
              ) : legs.length >= MAX_LEGS ? (
                <strong>{MAX_LEGS}-leg limit</strong>
              ) : width < 535 && settings.view !== 'Quotes' && !isCustom(settings.view) ? (
                <span className="oc-advice">Select strike for details</span>
              ) : (
                <span className="op-instruction">
                  <b>Bid</b> to sell · <b>Ask</b> to buy
                </span>
              )}
              <button
                aria-expanded={info}
                onClick={() => setInfo(!info)}
                className="op-table-help"
                aria-label="How option simulations work"
              >
                ?
              </button>
            </div>
            {info && (
              <div className="op-help">
                {
                  <>
                    {plan ? (
                      <>
                        Each step is one listed strike. The filter limits anchors, so wings can fall
                        outside it. Plus signs buy at the ask, minus signs sell at the bid. Net cost is
                        for the entire strategy. DR means debit and CR means credit. Matching two-sided
                        quotes, equal wings and known multipliers are required.{' '}
                      </>
                    ) : (
                      <>
                        Select a strike for the full call and put comparison. Select the same side again
                        to add a contract at the staged price. The opposite side flips the leg. Long
                        breakeven uses the ask before fees. Extrinsic is midpoint minus intrinsic.{' '}
                      </>
                    )}
                    Dots mark older quote times. A dash indicates an unavailable value. Chain clicks only
                    stage a simulation.
                  </>
                }
              </div>
            )}
            {showExamples && (
              <Dialog title={symbol + ' · Strategy examples'} close={() => chooseExample(false)}>
                <div className="modal-body op-example-picker">
                  <p>
                    Choose a simulated position for {expiration}. Examples that include shares are
                    analysis only.
                  </p>
                  {presetButtons || (
                    <p role="status">Quotes changed. Close and check the selected chain.</p>
                  )}
                </div>
              </Dialog>
            )}
            {!tight && offerExamples && !showExamples && (
              <div className="op-examples">
                <div className="op-example-heading">
                  <ChartSpline size={16} />
                  <b>Simulate</b>
                  <span>Build an example from current quotes</span>
                </div>
                {presetButtons}
              </div>
            )}
          </>
        ))}
      {analysis && (
        <OptionsAnalysis
          close={() => setAnalysis(null)}
          initial={analysis}
          chainAt={chainAt}
          ambiguous={ambiguous}
          rows={rows}
          spot={spot}
          symbol={symbol}
          expiration={expiration}
          dates={validDates}
          source={source}
          asOf={asOf}
          legs={legs}
          shares={shares}
        />
      )}
      {lab && !shares && (
        <OptionPaper
          source={source ?? 'demo'}
          legs={legs}
          symbol={symbol}
          spot={spot}
          expiry={expiration}
          at={asOf}
          ready={canRefresh}
          contracts={bySymbol}
          close={() => showLab(false)}
        />
      )}
      {hasLegs && !invalidDraft && (
        <div hidden={!showRisk} className="op-panel-slot">
          <RiskPanel
            legs={legs}
            setLegs={setLegs}
            shares={shares}
            setShares={(stock) => setLegs(legs, stock)}
            asOf={asOf}
            spot={spot}
            expiration={expiration}
            contracts={bySymbol}
            expanded={riskOnly}
            onExpand={() => setFull(!full)}
            compact={small}
            symbol={symbol}
            canRefresh={canRefresh}
            initialRate={source === 'demo' ? 4 : 0}
          />
        </div>
      )}
    </div>
  )
}

export function OptionsWorkspace(props: OptionsWorkspaceProps) {
  const host = useRef<HTMLDivElement>(null)
  const [{ width, height }, setSize] = useState({ width: 1050, height: 750 })
  const [settings, setSettings] = useState(loadSettings)
  const [range, setRange] = useState<StrikeWindow>({ kind: 'count', value: 30 })
  const [plan, setPlan] = useState<Plan | null>(null)
  useLayoutEffect(() => {
    const el = host.current
    if (!el) return
    const { ResizeObserver } = el.ownerDocument.defaultView ?? window
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.floor(entry.contentRect.width),
        h = Math.floor(entry.contentRect.height)
      if (w > 0 && h > 0) setSize({ width: w, height: h })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const draftSource = useDraftSource(props.source ?? 'local')
  const draftKey = optionKey(draftSource, props.symbol, props.expiration)
  return (
    <div className="op-workspace" ref={host}>
      <Series
        key={draftKey + (props.analysisView ?? '')}
        draftKey={draftKey}
        width={width}
        height={height}
        settings={settings}
        setSettings={(next) => {
          setSettings(next)
          saveSettings(next)
        }}
        range={range}
        setRange={setRange}
        plan={plan}
        setPlan={setPlan}
        {...props}
      />
    </div>
  )
}
