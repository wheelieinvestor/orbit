import { useEffect, useRef, useState, type ReactNode } from 'react'
import { History, X } from 'lucide-react'
import type { Source } from '../../shared/model.ts'
import {
  bases,
  parseSeries,
  priorDay,
  type Basis,
  type Direction,
  type HistoryDay,
  type HistoryResponse,
  type Series,
} from '../../shared/optionHistory.ts'
import { get } from '../lib/data.ts'
import { money, timestamp, tone, unitPrice } from '../lib/format.ts'
import {
  clockDay,
  compareStrategy,
  demoStart,
  historyLeg,
  legIssue,
  legLimit,
  readHistoryStrategy,
  strategyIssue,
  type HistoryLeg,
  type LegResult,
} from './historyStrategy.ts'
import './historyStrategy.css'

export interface LegPicker {
  legs: HistoryLeg[]
  add: (code: string, direction: Direction, multiplier?: number | null) => void
  busy: boolean
}
export function AddHistoryLeg({
  picker,
  series,
  multiplier,
}: {
  picker: LegPicker
  series: Series
  multiplier?: number | null
}) {
  const already = picker.legs.findIndex((l) => l.code === series.code)
  const issue =
    already !== -1
      ? 'Already in leg ' + (already + 1) + '. Change quantity there.'
      : picker.legs.length >= legLimit
        ? 'Remove a leg before adding another.'
        : ''
  return (
    <div className="oh-contract">
      <strong>
        {series.expiry} · {unitPrice(series.strike)} {series.right}
      </strong>
      <code>{series.code}</code>
      {(['Long', 'Short'] as const).map((side) => (
        <button
          type="button"
          key={side}
          className="oh-primary"
          disabled={!!issue || picker.busy}
          onClick={() => picker.add(series.code, side, multiplier)}
        >
          Add {side.toLowerCase()}
        </button>
      ))}
      {issue && <span role="status">{issue}</span>}
    </div>
  )
}

type Fields = Pick<HistoryLeg, 'direction' | 'quantity' | 'multiplier' | 'fee' | 'from' | 'to' | 'basis'>
function LegEditor({
  leg,
  index,
  source,
  busy,
  row,
  result,
  update,
  remove,
  renderDay,
}: {
  leg: HistoryLeg
  index: number
  source: Source
  busy: boolean
  row?: LegResult
  result?: HistoryResponse
  update: (patch: Partial<Fields>) => void
  remove: () => void
  renderDay: (day: HistoryDay) => ReactNode
}) {
  const series = parseSeries(leg.code)!
  const end = priorDay(clockDay(source))
  const max = series.expiry < end ? series.expiry : end
  const min = source === 'demo' ? demoStart : undefined
  const prefix = 'Leg ' + (index + 1)
  const issue = legIssue(leg, source, clockDay(source)) || row?.issue
  const values = row?.values
  const sameDay = leg.from === leg.to
  const numeric = (key: 'quantity' | 'multiplier' | 'fee', label: string) => (
    <label>
      {label}
      <input
        type="number"
        aria-label={prefix + ' ' + label}
        min={key === 'fee' ? 0 : 1}
        max={10000}
        step={key === 'fee' ? 'any' : 1}
        placeholder="Confirm"
        value={leg[key]}
        onChange={(e) => update({ [key]: e.target.value })}
      />
    </label>
  )
  return (
    <section className="hs-leg" aria-label={prefix + ' ' + leg.code}>
      <h3>
        {prefix} · {series.root} {unitPrice(series.strike)} {series.right} · {series.expiry}
        <span>
          {leg.origin} · <code>{leg.code}</code>
        </span>
        <button type="button" disabled={busy} onClick={remove} aria-label={'Remove leg ' + (index + 1)}>
          <X size={13} />
          Remove
        </button>
      </h3>
      <fieldset disabled={busy} className="oh-fields">
        <label>
          Position
          <select
            value={leg.direction}
            aria-label={prefix + ' direction'}
            onChange={(e) => update({ direction: e.target.value as Direction })}
          >
            <option>Long</option>
            <option>Short</option>
          </select>
        </label>
        {numeric('quantity', 'Contracts')}
        {numeric('multiplier', 'Multiplier')}
        {numeric('fee', 'Fee / side')}
        <label>
          Entry date
          <input
            aria-label={prefix + ' entry date'}
            type="date"
            value={leg.from}
            max={max}
            min={min}
            onChange={(e) => update({ from: e.target.value })}
          />
        </label>
        <label>
          Exit date
          <input
            aria-label={prefix + ' exit date'}
            type="date"
            value={leg.to}
            max={max}
            min={min}
            onChange={(e) => update({ to: e.target.value })}
          />
        </label>
        <button
          type="button"
          aria-label={prefix + ' same day'}
          disabled={!leg.from || sameDay}
          onClick={() => update({ to: leg.from })}
        >
          Same day
        </button>
        <label>
          Price basis
          <select
            aria-label={prefix + ' price basis'}
            value={leg.basis}
            onChange={(e) => update({ basis: e.target.value as Basis })}
          >
            {bases.map((b) => (
              <option key={b} disabled={sameDay && b !== 'Open to close'}>
                {b}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
      {issue && (
        <p role="status" className="oh-note oh-warn">
          {issue}
        </p>
      )}
      {values && (
        <div className="oh-values">
          <span>
            Entry / unit<b>{unitPrice(values.entry)}</b>
          </span>
          <span>
            Exit / unit<b>{unitPrice(values.exit)}</b>
          </span>
          <span>
            Gross<b className={tone(values.gross)}>{money(values.gross)}</b>
          </span>
          <span>
            Fees<b>{money(values.fees)}</b>
          </span>
          <span>
            Net P/L<b className={tone(values.net)}>{money(values.net)}</b>
          </span>
        </div>
      )}
      {values?.smallSize && (
        <p className="oh-note oh-warn">
          Sample size is unknown or below the requested quantity. These prices show a hypothetical
          comparison only.
        </p>
      )}
      {result && (
        <details>
          <summary>
            {source === 'demo' ? 'Fictional marks' : 'Aries · Checked ' + timestamp(result.checked)} ·{' '}
            {result.from}
            {result.from !== result.to ? ' → ' + result.to : ''} · View premium and tick records
          </summary>
          <div className="oh-days">{result.days.map(renderDay)}</div>
        </details>
      )}
    </section>
  )
}

export function HistoryStrategy({
  source,
  active,
  children,
  renderDay,
  example,
}: {
  source: Source
  active: boolean
  children: (picker?: LegPicker) => ReactNode
  renderDay: (day: HistoryDay) => ReactNode
  example: (leg: HistoryLeg) => HistoryResponse
}) {
  const [legs, setLegs] = useState<HistoryLeg[]>([])
  const [results, setResults] = useState<HistoryResponse[] | null>(null)
  const [message, tell] = useState('')
  const [step, progress] = useState<number | null>(null)
  const current = useRef<AbortController | null>(null)
  const busy = step !== null
  const today = clockDay(source)
  const issue = strategyIssue(legs, source, today)
  const comparison = results ? compareStrategy(legs, results, source, today) : null
  const totals = comparison?.totals
  useEffect(() => {
    if (!active) current.current?.abort()
    const stop = () => current.current?.abort()
    const hidden = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', stop)
    window.addEventListener('aries:disconnect', stop)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('aries:disconnect', stop)
      stop()
    }
  }, [active])
  const change = (next: HistoryLeg[]) => {
    if (current.current) return
    if (
      next.length !== legs.length ||
      next.some(
        (leg, i) => leg.code !== legs[i].code || leg.from !== legs[i].from || leg.to !== legs[i].to,
      )
    ) {
      setResults(null)
      tell('')
    }
    setLegs(next)
  }
  const add: LegPicker['add'] = (code, direction, multiplier) => {
    if (legs.length >= legLimit || legs.some((l) => l.code === code)) return
    const origin = multiplier === undefined ? 'Manual' : 'Listed'
    change([...legs, historyLeg(code, direction, origin, multiplier ?? null, today, legs[0])])
  }
  const edit = (index: number, patch: Partial<Fields>) => {
    const updated = { ...legs[index], ...patch }
    if (updated.to === updated.from) updated.basis = 'Open to close'
    change(legs.map((leg, i) => (i === index ? updated : leg)))
  }
  const run = async () => {
    if (issue || document.hidden || current.current) return
    const controller = new AbortController()
    current.current = controller
    progress(0)
    setResults(null)
    tell('')
    try {
      const replies =
        source === 'demo'
          ? legs.map(example)
          : await readHistoryStrategy(legs, controller.signal, get, progress)
      controller.signal.throwIfAborted()
      setResults(replies)
    } catch (error) {
      tell(
        controller.signal.aborted
          ? 'Comparison stopped. No partial total was kept.'
          : error instanceof Error
            ? error.message
            : 'Could not retrieve complete strategy history.',
      )
    } finally {
      if (current.current === controller) {
        current.current = null
        progress(null)
      }
    }
  }
  const subsequent = legs.slice(1)
  const mixed = subsequent.some((l) => l.from !== legs[0].from || l.to !== legs[0].to)
  const differentRoots = new Set(legs.map((l) => parseSeries(l.code)?.root)).size > 1
  const calls = legs.reduce((sum, leg) => sum + (leg.from === leg.to ? 3 : 6), 0)
  return (
    <>
      {children(active ? { add, legs, busy } : undefined)}
      {active && (
        <section className="hs-root" aria-label="Historical strategy">
          <div className="oh-fields hs-tools">
            <strong>
              Strategy · {legs.length}/{legLimit} legs
            </strong>
            {busy ? (
              <button type="button" onClick={() => current.current?.abort()}>
                Cancel comparison
              </button>
            ) : (
              <button type="button" className="oh-primary" disabled={!!issue} onClick={run}>
                <History size={14} />
                {source === 'demo' ? 'Compare demo strategy' : 'Load strategy history'}
              </button>
            )}
            <button
              type="button"
              disabled={busy || legs.length < 2}
              onClick={() =>
                change(
                  legs.map((l) => ({ ...l, from: legs[0].from, to: legs[0].to, basis: legs[0].basis })),
                )
              }
            >
              Use first dates &amp; basis
            </button>
            <button
              type="button"
              disabled={busy || legs.length < 2}
              onClick={() => change(legs.map((l) => ({ ...l, fee: legs[0].fee })))}
            >
              Copy first fee
            </button>
            <button
              type="button"
              disabled={busy || !legs.length}
              onClick={() =>
                change(legs.map((l) => ({ ...l, direction: l.direction === 'Long' ? 'Short' : 'Long' })))
              }
            >
              Reverse all
            </button>
            <button type="button" disabled={busy || !legs.length} onClick={() => change([])}>
              Clear strategy
            </button>
          </div>
          <p className="oh-note">
            {source === 'demo'
              ? 'Fictional strategy fixtures · December 1–16, 2026. No historical data requests.'
              : legs.length
                ? 'Aries · Up to ' + calls + ' upstream reads for this setup, one contract at a time.'
                : 'Aries · Choose past trading dates for each contract.'}{' '}
            Each fee applies per contract on entry and exit. Confirm the historical multiplier and
            deliverable before comparing.
          </p>
          <p
            className={
              'oh-note' +
              (message || (issue && legs.length >= 2) || (comparison && !totals) ? ' oh-warn' : '')
            }
            role="status"
          >
            {step !== null
              ? 'Loading leg ' + (step + 1) + ' of ' + legs.length + ' · ' + legs[step].code
              : message ||
                issue ||
                (comparison && !totals
                  ? 'A complete total needs valid prices and sizes for every leg.'
                  : totals
                    ? 'Hypothetical cash flows before fees · Net P/L includes both fees.'
                    : 'Ready to compare. Choose a basis for each leg.')}
          </p>
          {totals && (
            <div className="oh-values hs-total" role="group" aria-label="Strategy totals">
              <span>
                Entry cash flow<b className={tone(totals.entryCash)}>{money(totals.entryCash)}</b>
              </span>
              <span>
                Exit cash flow<b className={tone(totals.exitCash)}>{money(totals.exitCash)}</b>
              </span>
              <span>
                Gross P/L<b className={tone(totals.gross)}>{money(totals.gross)}</b>
              </span>
              <span>
                Fees<b>{money(totals.fees)}</b>
              </span>
              <span>
                Net P/L<b className={tone(totals.net)}>{money(totals.net)}</b>
              </span>
            </div>
          )}
          {(mixed || differentRoots) && (
            <p className="oh-note oh-warn">
              {mixed ? 'Leg dates differ. Cash flows may span separate sessions. ' : ''}
              {differentRoots
                ? 'This comparison combines different contract roots. Check deliverables.'
                : ''}
            </p>
          )}
          {legs.map((leg, i) => (
            <LegEditor
              key={leg.code}
              leg={leg}
              index={i}
              source={source}
              busy={busy}
              row={comparison?.rows[i]}
              result={results?.[i]}
              remove={() => change(legs.filter((l) => l !== leg))}
              update={(patch) => edit(i, patch)}
              renderDay={renderDay}
            />
          ))}
          <p className="oh-note">
            Bid / ask uses the ask for purchases and the bid for sales. Cash received is positive. Each
            leg is priced independently. Sample times can differ. No fills, synchronized spread quotes,
            margin, exercise, assignment or settlement are assumed.
          </p>
        </section>
      )}
    </>
  )
}
