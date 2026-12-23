import { marketName } from '../../shared/model.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CalendarRange,
  ChartNoAxesCombined,
  ChevronRight,
  CircleCheck,
  RefreshCw,
  Repeat2,
} from 'lucide-react'
import type { PaperProps } from '../components/Paper.tsx'
import { Dialog } from '../components/Core.tsx'
import { quoteIssue } from '../broker/engine.ts'
import { money, now, tone } from '../lib/format.ts'
import { read, write } from '../lib/store.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { parseLedger } from '../options/paper.ts'
import { dateLabel, timestamp } from '../options/display.ts'
import { daysToExpiry } from '../options/payoff.ts'
import { positive } from '../options/chain.ts'
import {
  coverage,
  dateChoices,
  defaults,
  evaluate,
  prepareTable,
  readRules,
  roll,
  ruleIssue,
  targetIndex,
  type Chains,
  type Coverage,
  type Reviewed,
  type Rules,
} from './model.ts'
import { buildExample, compare, expirations, type Example } from './snapshots.ts'
import { Comparison, ReviewDetails, RulesPanel, cashflow } from './Panels.tsx'
import '../tools/tools.css'
import './roller.css'

type Props = PaperProps & {
  selected: string
  onOpenChain: (symbol: string, expiry: string) => void
  onOptions: (symbol: string) => void
}
export default function StrategyRoller(props: Props) {
  return <Roller key={props.source} {...props} />
}
function Roller({ source, controls, quotes, selected, onOpenChain, onOptions, onSelect }: Props) {
  const [ledger, , failed, commit] = useDeskValue('option-ledger.' + source, parseLedger, true)
  const { asOf: at } = controls
  const preset = 'call-roller.v1.' + source
  const [rules, set] = useState(() => read(preset, readRules, true))
  const [preview, show] = useState<Reviewed | null>(null)
  const [example, tryExample] = useState<Example | null>(null)
  const [id, pick] = useState('')
  const [dates, setDates] = useState<string[] | null>(null)
  const [expiry, to] = useState('')
  const [snapshot, replace] = useState<Chains | null>(null)
  const [error, fail] = useState('')
  const [info, say] = useState('')
  const [pending, wait] = useState('')
  const request = useRef<AbortController | null>(null)
  const root = useRef<HTMLDivElement>(null)
  function jump(target: string) {
    const panel = root.current?.querySelector<HTMLElement>('.roller-' + target)
    if (!panel) return
    panel.tabIndex = -1
    panel.focus({ preventScroll: true })
    panel.scrollIntoView({ block: 'start' })
  }
  const book = example?.book ?? controls.book
  const lots = example?.lots ?? ledger
  const positions = useMemo(() => coverage(book, lots, at), [book, lots, at])
  const row = positions.find((p) => p.lot.id === id)
  const lot = row?.lot
  const choices = lot && dates ? dateChoices(dates, lot.expiry, at, rules) : []
  const target = choices.includes(expiry) ? expiry : ''
  const chains = lot && target === snapshot?.target ? snapshot : null
  const table = useMemo(
    () => (lot && chains ? prepareTable(lot, source, chains) : null),
    [lot, source, chains],
  )
  const quote = lot ? quotes.get(lot.underlying) : undefined
  const spot =
    lot &&
    quote &&
    !quoteIssue(lot.underlying, quote, at, source) &&
    positive(quote.ask) &&
    positive(quote.bid) &&
    quote.ask >= quote.bid
      ? (quote.bid + quote.ask) / 2
      : null
  const issue = ruleIssue(rules)
  const index = table && spot !== null && !issue ? targetIndex(table.calls, spot, rules) : -1
  const input = { source, book, lots, lotId: id, rules, quote, at, chains }
  const result = evaluate(input)
  const gate = !controls.available
    ? 'Market data unavailable.'
    : !example && failed
      ? 'Option ledger could not be saved. Reload before rolling.'
      : !example && !controls.writable
        ? 'Paper shares are read-only. Return to the tab with write access.'
        : result.issue
  const offer = gate ? undefined : result.offer
  const changed =
    !!preview && (preview.book !== book || preview.lots !== lots || offer?.key !== preview.offer.key)

  useEffect(() => {
    const hide = () => {
      if (!document.hidden) return
      request.current?.abort()
      request.current = null
      wait('')
      show(null)
      if (source !== 'demo') replace(null)
    }
    const dispose = () => {
      request.current?.abort()
      request.current = null
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('aries:disconnect', dispose)
    return () => {
      dispose()
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('aries:disconnect', dispose)
    }
  }, [source])
  function clear() {
    fail('')
    say('')
    show(null)
  }
  function cancel() {
    request.current?.abort()
    request.current = null
    wait('')
  }
  function reset() {
    cancel()
    clear()
    replace(null)
    setDates(null)
    to('')
    pick('')
  }
  function run(label: string, task: (signal: AbortSignal) => Promise<void>) {
    if (request.current || document.hidden) return
    clear()
    const c = new AbortController()
    request.current = c
    wait(label)
    void task(c.signal)
      .catch((error) => {
        if (!c.signal.aborted)
          fail(
            error instanceof Error && /rate limit/i.test(error.message)
              ? 'Aries rate limit reached. Wait before refreshing.'
              : 'Could not verify this snapshot. Check the data source and try again.',
          )
      })
      .finally(() => {
        if (request.current === c) {
          request.current = null
          wait('')
        }
      })
  }
  function plan(p: Coverage) {
    if (p.issue) return
    reset()
    pick(p.lot.id)
    run('Loading expirations…', async (signal) => {
      const list = await expirations(source, p.lot.underlying, signal)
      signal.throwIfAborted()
      setDates(list)
      to(dateChoices(list, p.lot.expiry, at, rules)[0] ?? '')
    })
  }
  function load() {
    if (!lot || !target || row?.issue || pending) return
    replace(null)
    run('Loading two chains…', async (signal) => {
      const result = await compare(source, lot.underlying, lot.expiry, target, signal)
      signal.throwIfAborted()
      replace(result)
    })
  }
  function demo() {
    const q = quotes.get('NVDA')
    if (source !== 'demo' || !q || !positive(q.ask) || !positive(q.bid)) return
    reset()
    run('Loading example…', async (signal) => {
      const ex = await buildExample(at, (q.ask! + q.bid!) / 2, signal)
      signal.throwIfAborted()
      set({ ...defaults })
      tryExample(ex)
      setDates(ex.dates)
      pick(ex.lots[0].id)
      to(ex.chains.target)
      replace(ex.chains)
    })
  }
  function change(p: Partial<Rules>) {
    clear()
    const next = { ...rules, ...p }
    set(next)
    if ((p.minimum !== undefined || p.maximum !== undefined) && lot && dates) {
      const allowed = dateChoices(dates, lot.expiry, at, next)
      if (!allowed.includes(expiry)) {
        cancel()
        replace(null)
        to('')
      }
    }
  }
  function save() {
    if (issue || example) return
    clear()
    if (write(preset, readRules(rules), true)) say('Rules saved for this tab. No scheduled actions.')
    else fail('Could not save rules. Check browser storage.')
  }
  function confirm() {
    if (!preview) return
    const time = source === 'demo' ? at : now()
    const guarded =
      !changed &&
      !document.hidden &&
      controls.available &&
      (example ? source === 'demo' : !failed && controls.writable && controls.isCurrent(preview.book))
    const next = guarded ? roll({ ...input, at: time }, preview, crypto.randomUUID()) : null
    const ok = next && (example ? true : commit(preview.lots, next))
    show(null)
    if (!ok || !next) {
      replace(null)
      fail(
        'Roll blocked. Check share coverage, ledger access and quote times. Refresh both chains before reviewing again.',
      )
      return
    }
    if (example) tryExample({ ...example, lots: next })
    reset()
    const filled = preview.offer
    say(
      (example ? 'Example completed. Your paper account stayed unchanged. ' : 'Paper roll recorded. ') +
        filled.lot.underlying +
        ' ' +
        filled.current.strike +
        ' C → ' +
        dateLabel(filled.next.expiration) +
        ' ' +
        filled.next.strike +
        ' C · ' +
        cashflow(filled.total) +
        ' · Closing P/L ' +
        money(filled.realized) +
        '.',
    )
  }
  const available = positions.filter((row) => !row.issue).length
  return (
    <section className="tw roller" aria-label="Strategy Roller">
      <div className="tw-page" ref={root}>
        <div className="tw-actions">
          <Repeat2 size={16} />
          <strong>Strategy Roller</strong>
          <span className="paper-badge">{example ? 'EXAMPLE' : 'PAPER'}</span>
          <span>
            {source === 'demo' ? 'Simulated prices' : marketName(source) + ' quotes'} · {timestamp(at)}
          </span>
          {source === 'demo' &&
            (example ? (
              <button
                onClick={() => {
                  reset()
                  tryExample(null)
                  set(read(preset, readRules, true))
                }}
              >
                Exit example
              </button>
            ) : (
              <button className="tw-primary" disabled={!!pending || !quotes.has('NVDA')} onClick={demo}>
                Try NVDA example
              </button>
            ))}
          <span className="tw-badge">Manual review · No broker orders</span>
        </div>
        {example && (
          <p className="roller-notice">
            Example only · 100 simulated NVDA shares and one short call. No changes to either paper
            ledger.
          </p>
        )}
        {info && (
          <p className="roller-notice" role="status">
            <CircleCheck size={15} />
            {info}
          </p>
        )}
        {error && (
          <p className="roller-notice" role="alert">
            {error}
          </p>
        )}
        {pending && (
          <div className="tw-actions" role="status">
            {pending}
            <button onClick={cancel}>Cancel read</button>
          </div>
        )}
        {lot && (
          <div className="roller-jumps" role="group" aria-label="Jump within roller">
            <button onClick={() => jump('rules')}>Rules</button>
            <button onClick={() => jump('select')}>Expiry</button>
            {table && <button onClick={() => jump('compare')}>Calls</button>}
            <button onClick={() => jump('summary')}>Summary</button>
          </div>
        )}
        <div className="roller-desk">
          <div className="roller-stack">
            <section className="tw-panel" aria-label="Eligible positions">
              <h3>
                Eligible positions{' '}
                <small>
                  {available} of {positions.length}{' '}
                  {positions.length === 1 ? 'single short call' : 'single short calls'}
                </small>
              </h3>
              {positions.length === 0 && (
                <p className="tw-note">
                  No open single short calls. Stock positions and calls must be in the same paper desk.
                </p>
              )}
              {positions.map((p, i) => (
                <div className="roller-row" key={p.lot.id} data-active={p.lot.id === id}>
                  <button
                    disabled={!!p.issue || !!pending}
                    aria-pressed={p.lot.id === id}
                    onClick={() => plan(p)}
                    aria-label={
                      'Plan ' +
                      p.lot.underlying +
                      ' ' +
                      p.leg.strike +
                      ' call ' +
                      p.lot.expiry +
                      ' lot ' +
                      (i + 1)
                    }
                  >
                    <strong>
                      {p.lot.underlying} · −{p.leg.quantity} × {p.leg.strike} C
                    </strong>
                    <span>
                      {dateLabel(p.lot.expiry)} · {daysToExpiry(p.lot.expiry, at)} DTE
                    </span>
                    <ChevronRight size={15} />
                  </button>
                  <div>
                    {p.available} free of {p.owned} shares ·{' '}
                    {Number.isFinite(p.required)
                      ? p.required + ' required across calls'
                      : 'Unknown coverage'}
                  </div>
                  {p.issue && <div className="roller-warn">{p.issue}</div>}
                </div>
              ))}
              <p className="tw-note">
                Counts every open short call, including spread legs. Shares reserved for sale are
                excluded. A roll does not lock shares against future sales.
              </p>
            </section>
            <RulesPanel
              r={rules}
              change={change}
              disabled={!!issue || !!example}
              save={save}
              reset={() => change({ ...defaults })}
            />
            {issue && (
              <p className="roller-notice" role="alert">
                {issue}
              </p>
            )}
          </div>
          <div className="roller-stack">
            {lot && row ? (
              <section className="tw-panel roller-select">
                <h3>
                  {lot.underlying} · {dateLabel(lot.expiry)} {row.leg.strike} C{' '}
                  <small>Entry {money(row.leg.price)} per share</small>
                </h3>
                <div className="roller-buttons">
                  <label>
                    Roll to expiration
                    <select
                      value={target}
                      disabled={!choices.length || !!pending}
                      onChange={(e) => {
                        clear()
                        replace(null)
                        to(e.target.value)
                      }}
                    >
                      <option value="">
                        {choices.length ? 'Select an expiration' : 'No dates selected'}
                      </option>
                      {choices.map((d) => (
                        <option value={d} key={d}>
                          {dateLabel(d)} · {daysToExpiry(d, at)} DTE
                        </option>
                      ))}
                    </select>
                  </label>
                  <button disabled={!!pending || !!row.issue} onClick={() => plan(row)}>
                    <CalendarRange size={14} />
                    Reload dates
                  </button>
                  <button
                    className="tw-primary"
                    disabled={!target || !!row.issue || !!pending}
                    onClick={load}
                  >
                    <RefreshCw size={13} />
                    {chains ? 'Refresh both chains' : 'Compare calls'}
                  </button>
                </div>
                {dates && !choices.length && (
                  <p className="tw-note">
                    No later listed expiration in this DTE range. Check your minimum and maximum target
                    days.
                  </p>
                )}
                <p className="tw-note">
                  One chain for each expiration, loaded on request. Price checks use the old ask and the
                  new bid. A midpoint is indicative.
                </p>
              </section>
            ) : (
              <section className="tw-panel roller-guide">
                <h3>Plan a covered call roll</h3>
                <div className="roller-path">
                  <span>Already held</span>
                  <b>Short call</b>
                  <ArrowRight size={20} />
                  <span>Later expiry</span>
                  <b>Replacement call</b>
                </div>
                <ol>
                  <li>
                    <strong>Check your stock position.</strong> Each standard call needs 100 unreserved
                    paper shares of the same stock.
                  </li>
                  <li>
                    <strong>Choose an open short call.</strong> To create one, select a call bid in
                    Options, then choose Paper &amp; test and review the paper spread.
                  </li>
                  <li>
                    <strong>Compare replacements.</strong> Choose an expiration, compare quotes and
                    review both legs together. No rule runs in the background.
                  </li>
                </ol>
                <div className="roller-buttons">
                  <button onClick={() => onSelect(selected)}>
                    <ChartNoAxesCombined size={14} />
                    {selected} chart
                  </button>
                  <button onClick={() => onOptions(selected)}>Open {selected} options</button>
                </div>
                <p className="tw-note">
                  This tool uses the paper stock and options ledgers only. Broker holdings and account
                  access are separate.
                </p>
              </section>
            )}
            {table && lot && (
              <Comparison
                source={source}
                table={table}
                index={index}
                spot={spot}
                at={at}
                expiry={lot.expiry}
                select={(c) => change({ choose: 'strike', strike: String(c.strike) })}
                view={(d) => onOpenChain(lot.underlying, d)}
              />
            )}
            {lot && (
              <section className="tw-panel roller-summary">
                <h3>
                  Rolling order summary{' '}
                  <small>{example ? 'No ledger changes' : 'Paper options only'}</small>
                  {offer && <span className={tone(offer.total)}>{cashflow(offer.total)}</span>}
                  <button
                    className="tw-primary"
                    disabled={!offer || !!pending}
                    onClick={() => {
                      if (offer) {
                        clear()
                        show({ book, lots, offer })
                      }
                    }}
                  >
                    {example ? 'Review example' : 'Review paper roll'}
                  </button>
                </h3>
                {offer ? (
                  <ReviewDetails offer={offer} />
                ) : (
                  <p className="tw-note" role="status">
                    {gate}
                  </p>
                )}
              </section>
            )}
          </div>
        </div>
      </div>
      {preview && (
        <Dialog
          title={example ? 'Review example roll' : 'Review paper roll'}
          wide
          close={() => show(null)}
        >
          <div className="tw-page roller-dialog">
            <ReviewDetails offer={preview.offer} />
            <p className="tw-note">
              {example
                ? 'Only the isolated example will change.'
                : 'One paper action closes the held lot and opens the replacement. Stock shares and cash stay unchanged. No live order is sent.'}
            </p>
            {changed && (
              <p className="roller-notice" role="alert">
                {gate || 'Position, quote or ledger changed. Cancel and review again.'}
              </p>
            )}
            <div className="roller-buttons">
              <button onClick={() => show(null)}>Cancel</button>
              <button className="tw-primary" disabled={changed} onClick={confirm}>
                {example ? 'Run example' : 'Confirm paper roll'}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}
