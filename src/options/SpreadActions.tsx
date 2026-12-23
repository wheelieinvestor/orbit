import { useState, useEffect, useRef } from 'react'
import type { DataResponse, OptionContract, Source } from '../../shared/model.ts'
import { get, marketUrl } from '../lib/data.ts'
import { money, unitPrice, timestamp, now } from '../lib/format.ts'
import { useDeskValue } from '../lib/useDeskValue.ts'
import { frontTime, type DatedLeg } from './termModel.ts'
import {
  readSpreads,
  validSpreadName,
  planSpread,
  spreadLimit,
  type SpreadAction,
  type SpreadProposal,
} from './spreadBook.ts'
type Props = {
  symbol: string
  source: Source
  dates: string[]
  legs: DatedLeg[]
  ready: boolean
  asOf: number
  apply: (draft: DatedLeg[]) => void
}
const cash = (v: number) => (v < 0 ? 'Credit ' : 'Debit ') + money(Math.abs(v))
const labels = { restore: 'Restore entries', reprice: 'Reprice', reverse: 'Reverse', roll: 'Roll' }
function waitBriefly(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(Error())
    const timer = setTimeout(resolve, 1100)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(Error())
      },
      { once: true },
    )
  })
}
export function SpreadActions({ symbol, source, dates, legs, ready, asOf, apply }: Props) {
  const [book, save, failed] = useDeskValue(
    'spread-book.v1.' + source + '.' + symbol,
    (r) => readSpreads(r, source, symbol),
    true,
  )
  const [name, type] = useState('')
  const [selection, select] = useState('')
  const [from, current] = useState('')
  const [to, future] = useState('')
  const [notice, tell] = useState('')
  const [busy, wait] = useState(false)
  const [pending, show] = useState<{
    proposal: SpreadProposal
    basis: string
    description: string
  } | null>(null)
  const [removing, remove] = useState(false)
  const operation = useRef<AbortController | null>(null)
  useEffect(() => {
    const stop = () => operation.current?.abort()
    const hidden = () => {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('aries:disconnect', stop)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('aries:disconnect', stop)
    }
  }, [])
  const normalized = name.trim()
  const chosen = book.find((x) => x.name === selection)
  const taken = book.some((x) => x.name.toLowerCase() === normalized.toLowerCase())
  const used = [...new Set(legs.map((l) => l.expiration))].sort()
  const first = used.includes(from) ? from : used[0]
  const targets = dates.filter((d) => d > first)
  const later = targets.includes(to) ? to : targets[0]
  const basis = JSON.stringify(legs)
  const active = pending && pending.basis === basis ? pending : null
  const eligible =
    active &&
    active.proposal.legs.every((l) => dates.includes(l.expiration)) &&
    frontTime(active.proposal.legs) > asOf
  async function load(action: SpreadAction) {
    if (operation.current || document.hidden) return
    const base = action.kind === 'restore' ? chosen?.legs : legs
    if (!base?.length || (!ready && action.kind !== 'restore')) return
    const requested = [
      ...new Set([...base.map((l) => l.expiration), ...(action.kind === 'roll' ? [action.to] : [])]),
    ]
    show(null)
    remove(false)
    if (!requested.every((d) => dates.includes(d)))
      return tell('An expiration is no longer listed. The current spread is unchanged.')
    const controller = new AbortController()
    operation.current = controller
    const { signal } = controller
    wait(true)
    tell('')
    try {
      const batches = new Map<string, OptionContract[]>()
      for (const date of requested) {
        if (batches.size && source !== 'demo') await waitBriefly(signal)
        if (signal.aborted) throw Error()
        const response = await get<DataResponse<OptionContract[]>>(
          marketUrl(source, 'chain', { symbol, expiration: date }),
          signal,
        )
        if (!Array.isArray(response.data) || response.source !== source || !Number.isFinite(response.at))
          throw Error('Unexpected data source.')
        batches.set(date, response.data)
      }
      if (signal.aborted) throw Error()
      const proposal = planSpread(symbol, base, batches, source === 'demo' ? asOf : now(), action)
      if (!proposal)
        return tell(
          'An exact listed contract, multiplier or two-sided quote is unavailable, or the roll would duplicate a contract. No changes made.',
        )
      show({
        proposal,
        basis,
        description: labels[action.kind] + (action.kind === 'restore' ? ' · ' + chosen?.name : ''),
      })
    } catch (e) {
      tell(
        signal.aborted
          ? 'Stopped. No changes made.'
          : (e instanceof Error ? e.message + ' ' : '') +
              'Unable to verify the complete spread. No changes made.',
      )
    } finally {
      operation.current = null
      wait(false)
    }
  }
  return (
    <details
      className="term-library"
      onToggle={(e) => {
        if (!e.currentTarget.open) operation.current?.abort()
      }}
    >
      <summary>Saved spreads ({book.length}) · Reprice, reverse or roll</summary>
      <fieldset disabled={busy}>
        <div className="term-line">
          <label>
            Spread name
            <input
              maxLength={40}
              autoComplete="off"
              value={name}
              onChange={(e) => {
                type(e.target.value)
                tell('')
              }}
            />
          </label>
          <button
            disabled={!ready || !validSpreadName(normalized) || taken || book.length >= spreadLimit}
            onClick={() => {
              save([...book, { name: normalized, legs: structuredClone(legs), symbol, source }])
              select(normalized)
              type('')
              show(null)
              remove(false)
              tell('Saved ' + normalized + '.')
            }}
          >
            Save spread
          </button>
          <label>
            Saved spreads
            <select
              value={selection}
              onChange={(e) => {
                select(e.target.value)
                show(null)
                remove(false)
                tell('')
              }}
            >
              <option value="">Choose spread</option>
              {book.map((s) => (
                <option key={s.name}>{s.name}</option>
              ))}
            </select>
          </label>
          <button disabled={!chosen} onClick={() => load({ kind: 'restore' })}>
            Review saved
          </button>
          <button
            disabled={!chosen}
            onClick={() => {
              if (!removing) {
                remove(true)
                show(null)
                return
              }
              save(book.filter((s) => s !== chosen))
              select('')
              remove(false)
              tell('Spread removed.')
            }}
          >
            {removing ? 'Confirm removal' : 'Remove saved'}
          </button>
          {removing && <button onClick={() => remove(false)}>Keep spread</button>}
        </div>
        <p>
          {source !== 'demo' ? 'Held in this connected page only.' : 'Saved in this tab.'} Up to{' '}
          {spreadLimit} per ticker. Restoring keeps the saved premiums and per-leg IV. Use Reprice for a
          new quote.
        </p>
        {taken && <p role="alert">Choose an unused name.</p>}
        {failed && <p role="alert">Storage unavailable. Your saved spreads may be lost on close.</p>}
        <div className="term-line">
          <button disabled={!ready} onClick={() => load({ kind: 'reprice' })}>
            Reprice at market
          </button>
          <button disabled={!ready} onClick={() => load({ kind: 'reverse' })}>
            Reverse at market
          </button>
          <label>
            Roll from
            <select
              value={first ?? ''}
              disabled={!ready}
              onChange={(e) => {
                current(e.target.value)
                show(null)
              }}
            >
              {used.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Roll to
            <select
              value={later ?? ''}
              disabled={!ready || !later}
              onChange={(e) => {
                future(e.target.value)
                show(null)
              }}
            >
              {targets.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <button
            disabled={!ready || !later}
            onClick={() => load({ kind: 'roll', from: first, to: later })}
          >
            Preview roll
          </button>
        </div>
      </fieldset>
      {busy && (
        <div className="term-line" role="status">
          Verifying contracts… <button onClick={() => operation.current?.abort()}>Stop</button>
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {active && (
        <div className="term-proposal" role="region" aria-label="Spread review">
          <div className="term-top">
            <b>{active.description}</b>
            <b>{cash(active.proposal.cost)}</b>
          </div>
          {active.proposal.closing.map((l) => (
            <p key={l.symbol}>
              Close · {l.side} {l.quantity} × {l.symbol} at {unitPrice(l.price)} ·{' '}
              {l.quotedAt ? timestamp(l.quotedAt) : 'Unknown quote time'}
            </p>
          ))}
          {active.proposal.legs.map((l) => (
            <p key={l.symbol}>
              Result · {l.side} {l.quantity} × {l.symbol} at {unitPrice(l.price)} ·{' '}
              {l.quotedAt ? timestamp(l.quotedAt) : 'Custom price'}
            </p>
          ))}
          {active.proposal.realized !== null && (
            <p>
              Modeled P/L on closing legs {money(active.proposal.realized)}. The new risk curve starts
              from {cash(active.proposal.entry)} and excludes that P/L.
            </p>
          )}
          <p>
            Only the spread in this window will change. Quoted buys use asks and sales use bids. Costs
            exclude fees. Quotes can be delayed.
          </p>
          <div className="term-actions">
            <button onClick={() => show(null)}>Keep current</button>
            <button
              className="action"
              disabled={!eligible}
              onClick={() => {
                if (eligible) {
                  apply(active.proposal.legs)
                  show(null)
                  tell('Simulation updated.')
                }
              }}
            >
              Apply to spread
            </button>
          </div>
        </div>
      )}
    </details>
  )
}
