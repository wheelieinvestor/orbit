import { marketName } from '../../shared/model.ts'
import { useDraftSource } from '../components/viewDocument.ts'
import { useMemo, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { Trash2, Plus, ArrowDownUp } from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import type { Source } from '../../shared/model.ts'
import type { ScanTransfer } from '../desktop/derivativeScan.ts'
import { chainOptions, useExpirations } from '../lib/data.ts'
import { unitPrice, money, tone, timestamp } from '../lib/format.ts'
import { loadSimulation, optionKey } from './draft.ts'
import { MAX_QUANTITY, MAX_LEGS, MAX_ENTRY, positive, seriesRows } from './chain.ts'
import { expirationTime, YEAR_SECONDS, type Leg } from './payoff.ts'
import {
  frontTime,
  netCost,
  quotedLeg,
  resolveTransfer,
  roots,
  termEstimate,
  termGrid,
  slicePrice,
  sliceUnits,
  type Assumptions,
  type DatedLeg,
  type Slice,
} from './termModel.ts'
import { SpreadActions } from './SpreadActions.tsx'
import './term.css'
type Props = {
  source: Source
  symbol: string
  spot: number | null
  asOf: number
  initial?: DatedLeg[]
  transfer?: ScanTransfer
  startDate?: string
  close: () => void
  onApply: (date: string, legs: Leg[]) => void
}
export function TermLab(props: Props) {
  const { source, symbol, transfer, close, asOf } = props
  const dates = useExpirations(source, symbol)
  const requests = [...new Set(transfer?.legs.map((l) => l.expiration) ?? [])]
  const valid = (dates.data?.data ?? []).filter((d) => expirationTime(d) > asOf).sort()
  const allowed = !!dates.data && !dates.error && requests.every((d) => valid.includes(d))
  const chains = useQueries({
    queries: requests.map((date) => ({
      ...chainOptions(source, symbol, date),
      enabled: allowed,
      refetchInterval: false,
      refetchOnWindowFocus: false,
    })),
  })
  const pending = dates.isLoading || (allowed && chains.some((q) => q.isFetching))
  const error = dates.error || chains.find((c) => c.error)?.error
  const resolved = transfer
    ? resolveTransfer(
        transfer,
        source,
        symbol,
        new Map(requests.map((d, i) => [d, chains[i]?.data?.data ?? []])),
        asOf,
      )
    : (props.initial ?? [])
  const [snapshot] = useState(asOf)
  return (
    <Dialog
      title={symbol + ' · ' + (transfer ? transfer.family + ' review' : 'Spread lab')}
      close={close}
      wide
    >
      <div className="term-lab">
        <div className="term-top">
          <span>
            Analysis only · {source === 'demo' ? 'Simulated data' : marketName(source) + ' snapshot'}
          </span>
          <b>
            {symbol} {unitPrice(props.spot)}
          </b>
        </div>
        {error ? (
          <p role="alert">{error.message}</p>
        ) : pending ? (
          <p role="status">Checking listed contracts…</p>
        ) : !allowed || !resolved || valid.length === 0 ? (
          <p role="alert">
            A listed expiration, exact contract or usable quote is missing. Your current draft is
            unchanged.
          </p>
        ) : (
          <Builder {...props} key={symbol} dates={valid} seed={resolved} snapshot={snapshot} />
        )}
      </div>
    </Dialog>
  )
}

function Builder({
  source,
  symbol,
  spot,
  asOf,
  startDate,
  dates,
  seed,
  snapshot,
  close,
  onApply,
}: Props & { dates: string[]; seed: DatedLeg[]; snapshot: number }) {
  const [legs, update] = useState(seed)
  const [date, pickDate] = useState(startDate ?? seed[0]?.expiration ?? dates[0])
  const [contract, pick] = useState('')
  const [side, orient] = useState<Leg['side']>('buy')
  const [editing, edit] = useState(!seed.length)
  const [confirming, confirm] = useState(false)
  const [ivShift, shift] = useState(0)
  const [flat, setFlat] = useState('')
  const [progress, move] = useState(0)
  const [rate, setRate] = useState(source === 'demo' ? 4 : 0)
  const [dividend, setDividend] = useState(0)
  const chain = useQueries({
    queries: [
      {
        ...chainOptions(source, symbol, date),
        enabled: editing && dates.includes(date),
        refetchOnWindowFocus: false,
        refetchInterval: false,
      },
    ],
  })[0]
  const contracts = useMemo(
    () =>
      seriesRows(chain.data?.data ?? [], symbol, date)
        .rows.flatMap((row) => [row.call, row.put])
        .filter((c) => !!c),
    [chain.data, symbol, date],
  )
  const selected = contracts.find((c) => c.symbol === contract)
  const candidate = selected && quotedLeg(selected, side, 1, asOf)
  const addable =
    candidate &&
    !chain.error &&
    !chain.isFetching &&
    legs.length < MAX_LEGS &&
    !legs.some((l) => l.symbol === contract) &&
    dates.includes(date)
  const single = legs.length > 0 && legs.every((l) => l.expiration === legs[0].expiration)
  const draftSource = useDraftSource(source)
  const previous = single
    ? loadSimulation(optionKey(draftSource, symbol, legs[0].expiration), symbol)
    : null
  const hasPrevious = !!previous?.legs.length
  const front = frontTime(legs)
  const now = progress === 100 ? front : snapshot + (front - snapshot) * (progress / 100)
  const flatIv = flat.trim() ? Number(flat) / 100 : null
  const ready =
    legs.length > 0 &&
    legs.every(
      (l) =>
        dates.includes(l.expiration) &&
        !l.assumedMultiplier &&
        positive(l.price) &&
        l.price <= MAX_ENTRY &&
        Number.isInteger(l.quantity) &&
        l.quantity > 0 &&
        l.quantity <= MAX_QUANTITY,
    ) &&
    front > asOf
  const model = useMemo(
    () => ({ flatIv, ivShift: ivShift / 100, rate: rate / 100, yieldRate: dividend / 100 }),
    [flatIv, ivShift, rate, dividend],
  )
  const modelOK = flatIv === null || (positive(flatIv) && flatIv <= 10)
  const change = (v: DatedLeg[]) => {
    update(v)
    confirm(false)
  }
  const refresh = (l: DatedLeg, patch: Partial<Leg>) =>
    change(legs.map((p) => (p === l ? { ...p, ...patch } : p)))
  function apply() {
    if (!ready || !single) return
    if (hasPrevious && !confirming) {
      confirm(true)
      return
    }
    const draft: Leg[] = legs.map((l) => {
      const copy: Partial<DatedLeg> = { ...l }
      delete copy.expiration
      return copy as Leg
    })
    onApply(legs[0].expiration, draft)
  }
  return (
    <>
      <div className="term-top">
        <span>
          {legs.length} / {MAX_LEGS} legs ·{' '}
          {legs.length ? (single ? 'Single expiry' : 'Across expirations') : 'Choose contracts'}
        </span>
        <button aria-expanded={editing} onClick={() => edit(!editing)}>
          <Plus size={14} /> Add leg
        </button>
      </div>
      <SpreadActions
        {...{ source, symbol, dates, legs, ready, asOf }}
        apply={(next) => {
          change(next)
          move(0)
          edit(false)
          pick('')
          pickDate(next[0].expiration)
        }}
      />
      {editing && (
        <div className="term-line">
          <label>
            Expiration
            <select
              aria-label="New leg expiration"
              value={date}
              onChange={(e) => {
                pickDate(e.target.value)
                pick('')
              }}
            >
              {dates.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
          <label>
            Contract
            <select
              aria-label="New contract"
              value={contract}
              onChange={(e) => pick(e.target.value)}
              disabled={!!chain.error || chain.isFetching}
            >
              <option value="">{chain.isFetching ? 'Loading…' : 'Select strike'}</option>
              {contracts.map((c) => (
                <option key={c.symbol} value={c.symbol}>
                  {c.strike} {c.type} · {unitPrice(c.bid)} / {unitPrice(c.ask)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Side
            <select
              aria-label="New leg side"
              value={side}
              onChange={(e) => orient(e.target.value === 'buy' ? 'buy' : 'sell')}
            >
              <option value="buy">Buy ask</option>
              <option value="sell">Sell bid</option>
            </select>
          </label>
          <button
            disabled={!addable}
            onClick={() => {
              if (addable && candidate) {
                change([...legs, candidate])
                pick('')
              }
            }}
          >
            Add contract
          </button>
          {chain.error ? (
            <p role="alert">{chain.error.message}</p>
          ) : (
            contract &&
            !addable && (
              <p role="status">
                Choose an unused, unexpired contract with a quoted market and known multiplier.
              </p>
            )
          )}
        </div>
      )}
      {legs.map((l, i) => (
        <div className="term-leg" key={l.symbol}>
          <div>
            <b>
              {l.expiration} · {l.strike} {l.type} × {l.multiplier}
            </b>
            <small>
              {l.symbol} · IV {l.iv ? unitPrice(l.iv * 100) + '%' : '—'}
            </small>
            <small>
              {l.quotedAt ? timestamp(l.quotedAt) : 'Quote time unknown'}
              {l.quotedAt && asOf - l.quotedAt > 900 ? ' · Older quote' : ''}
            </small>
          </div>
          <label>
            Side
            <button
              aria-label={'Flip side ' + (i + 1)}
              title="Reverse hypothetical position at the same entry price"
              onClick={() => refresh(l, { side: l.side === 'buy' ? 'sell' : 'buy' })}
            >
              {l.side}
              <ArrowDownUp size={12} />
            </button>
          </label>
          <label>
            Qty
            <input
              type="number"
              min={1}
              max={MAX_QUANTITY}
              aria-label={'Leg quantity ' + (i + 1)}
              value={l.quantity || ''}
              onChange={(e) => refresh(l, { quantity: Number(e.target.value) })}
            />
          </label>
          <label>
            Premium
            <input
              type="number"
              min={0}
              max={MAX_ENTRY}
              step="any"
              aria-label={'Leg premium ' + (i + 1)}
              value={l.price || ''}
              onChange={(e) => refresh(l, { price: Number(e.target.value), quotedAt: null })}
            />
          </label>
          <IconButton
            label={'Remove contract ' + (i + 1)}
            onClick={() => change(legs.filter((x) => x !== l))}
          >
            <Trash2 size={15} />
          </IconButton>
        </div>
      ))}
      {legs.length > 0 && !ready && (
        <p role="alert">
          Check the expiration, quantity, premium and contract multiplier for each leg. Assumed
          multipliers cannot be transferred.
        </p>
      )}
      {ready && (
        <>
          <div className="term-top">
            <strong>
              Net {netCost(legs) < 0 ? 'credit' : 'debit'} {money(Math.abs(netCost(legs)))}
            </strong>
            <span>First expiry {timestamp(front)}</span>
          </div>
          <p>Side changes preserve the entered premium. Edit the price to model a different entry.</p>
          <div className="term-line">
            <label>
              Time to first expiry · {progress}% elapsed
              <input
                aria-label="Time elapsed"
                type="range"
                min="0"
                max="100"
                value={progress}
                onChange={(e) => move(+e.target.value)}
              />
            </label>
            <label>
              IV shift · {ivShift} pts
              <input
                aria-label="IV shift in points"
                type="range"
                min="-50"
                max="50"
                value={ivShift}
                onChange={(e) => shift(+e.target.value)}
              />
            </label>
            <label>
              Common IV %
              <input
                aria-label="Common IV percent"
                type="number"
                min="0.01"
                max="1000"
                step="any"
                placeholder="Per leg"
                value={flat}
                onChange={(e) => setFlat(e.target.value)}
              />
            </label>
            <label>
              Rate · {rate}%
              <input
                aria-label="Interest rate percent"
                type="range"
                min="-5"
                max="20"
                step=".25"
                value={rate}
                onChange={(e) => setRate(+e.target.value)}
              />
            </label>
            <label>
              Yield · {dividend}%
              <input
                aria-label="Dividend yield percent"
                type="range"
                min="0"
                max="20"
                step=".25"
                value={dividend}
                onChange={(e) => setDividend(+e.target.value)}
              />
            </label>
          </div>
          {!modelOK ? (
            <p role="alert">Enter a common IV above 0 and up to 1,000%.</p>
          ) : !positive(spot) ? (
            <p>Underlying unavailable. Price scenarios need a positive underlying.</p>
          ) : (
            <TermRisk {...{ legs, spot, now, model, front }} />
          )}
          <p>
            European model. Later contracts keep their time value at the first expiry. No fees,
            assignment or exercise are modeled. Missing IV requires a common input.
          </p>
        </>
      )}
      {!single && legs.length > 0 && (
        <p>Save this spread above to reopen it here. The main chain holds one expiration at a time.</p>
      )}
      {confirming && (
        <p role="alert">
          This will replace your existing {symbol} simulation for {legs[0]?.expiration}.
          {previous?.shares && ' This also removes its simulated shares.'}
        </p>
      )}
      <div className="term-actions">
        <button onClick={close}>Close</button>
        {single && (
          <button className="action" disabled={!ready} onClick={apply}>
            {confirming
              ? 'Replace simulation'
              : hasPrevious
                ? 'Review replacement'
                : 'Use in risk profile'}
          </button>
        )}
      </div>
    </>
  )
}
function TermRisk({
  legs,
  spot,
  now,
  front,
  model,
}: {
  legs: DatedLeg[]
  spot: number
  now: number
  front: number
  model: Assumptions
}) {
  const [span, setSpan] = useState(10)
  const [pins, setPins] = useState<Slice[]>([])
  const [kind, setKind] = useState<Slice['kind']>('Price')
  const [value, input] = useState('')
  const [focus, setFocus] = useState<number | null>(null)
  const [metric, measure] = useState<'pnl' | 'delta' | 'gamma' | 'theta' | 'vega'>('pnl')
  const curves = useMemo(
    () => termGrid(legs, spot, now, model, span / 100),
    [legs, spot, now, model, span],
  )
  const grid =
    metric === 'pnl'
      ? curves
      : curves.map((r) => ({ price: r.price, now: r.greeks?.[metric] ?? null, front: null }))
  const zeroes = metric === 'pnl' ? roots(grid) : []
  const display = (n?: number | null) =>
    metric === 'pnl'
      ? money(n)
      : n == null
        ? '—'
        : n.toLocaleString('en-US', { maximumFractionDigits: 4 })
  const vols = legs
    .filter((l) => expirationTime(l.expiration) === front)
    .map((l) => model.flatIv ?? l.iv)
  const vol = vols.length && vols.every(positive) ? vols.reduce((t, v) => t + v, 0) / vols.length : null
  const sigma =
    vol === null
      ? null
      : spot * Math.max(0, vol + model.ivShift) * Math.sqrt((front - now) / YEAR_SECONDS)
  const target = slicePrice({ kind, value: +value }, spot, sigma)
  const data = [
    ...new Set([
      spot,
      spot * (1 - span / 100),
      spot * (1 + span / 100),
      ...pins.map((p) => slicePrice(p, spot, sigma)).filter(positive),
    ]),
  ].sort((a, b) => a - b)
  const vals = grid.flatMap((r) => [r.now, r.front]).filter((x) => x !== null)
  const min = Math.min(0, ...vals),
    max = Math.max(0, ...vals)
  const left = grid[0].price,
    right = grid.at(-1)!.price
  const x = (s: number) => 84 + 596 * ((s - left) / (right - left))
  const y = (v: number) => 14 + 157 * ((max - v) / (max - min || 1))
  const price = focus !== null ? left + ((right - left) * focus) / 1000 : spot
  const probe = termEstimate(legs, price, now, model)
  const valueAt = metric === 'pnl' ? probe?.pnl : probe?.greeks?.[metric]
  return (
    <>
      <div className="term-top">
        <span>
          <b className="term-now">{timestamp(now)}</b>{' '}
          {metric === 'pnl' && <b className="term-exp"> · First expiry</b>}
        </span>
        <select
          aria-label="Risk chart metric"
          value={metric}
          onChange={(e) => measure(e.target.value as typeof metric)}
        >
          <option value="pnl">Profit / loss</option>
          <option value="delta">Delta</option>
          <option value="gamma">Gamma</option>
          <option value="theta">Theta</option>
          <option value="vega">Vega</option>
        </select>
        <select aria-label="Risk chart range" value={span} onChange={(e) => setSpan(+e.target.value)}>
          {[5, 10, 20, 30, 50].map((n) => (
            <option value={n} key={n}>
              ±{n}%
            </option>
          ))}
        </select>
      </div>
      {vals.length > 0 ? (
        <svg
          viewBox="0 0 700 200"
          aria-label={
            metric === 'pnl'
              ? 'Hypothetical profit and loss by price'
              : 'Hypothetical ' + metric + ' by price'
          }
          role="img"
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect()
            setFocus(
              Math.max(
                0,
                Math.min(1000, Math.round(((((e.clientX - b.left) / b.width) * 700 - 84) * 1000) / 596)),
              ),
            )
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === 'mouse') setFocus(null)
          }}
        >
          {[min, (min + max) / 2, max].map((v, i) => (
            <g key={i}>
              <path stroke="var(--line)" d={'M84 ' + y(v) + 'H680'} />
              <text x={78} y={y(v) + 4} textAnchor="end">
                {display(v)}
              </text>
            </g>
          ))}
          <path
            stroke="var(--muted)"
            strokeDasharray="3 3"
            d={'M84 ' + y(0) + 'H680M' + x(price) + ' 14V171'}
          />
          {(['front', 'now'] as const).map(
            (k) =>
              grid.every((p) => p[k] !== null) && (
                <polyline
                  key={k}
                  points={grid.map((p) => x(p.price) + ',' + y(p[k]!)).join(' ')}
                  fill="none"
                  stroke={k === 'now' ? 'var(--blue)' : 'var(--gold)'}
                  strokeWidth={2}
                />
              ),
          )}
          {[left, spot, right].map((p, i) => (
            <text key={i} x={x(p)} y="191" textAnchor={i === 0 ? 'start' : i === 1 ? 'middle' : 'end'}>
              {unitPrice(p)}
            </text>
          ))}
        </svg>
      ) : (
        <p>No model available for these inputs.</p>
      )}
      <div className="term-top">
        <span>Spot scenario {unitPrice(price)}</span>
        <b className="term-now">{display(valueAt)}</b>
        {metric === 'pnl' && (
          <b className="term-exp">{money(termEstimate(legs, price, front, model)?.pnl)}</b>
        )}
        <input
          aria-label="Risk curve cursor"
          type="range"
          min={0}
          max={1000}
          value={focus ?? Math.round((1000 * (spot - left)) / (right - left))}
          onChange={(e) => setFocus(+e.target.value)}
          aria-valuetext={unitPrice(price) + ' · ' + display(valueAt)}
        />
        <button onClick={() => setFocus(null)}>At spot</button>
      </div>
      {zeroes.length > 0 && (
        <p>
          Estimated break-even in view at the selected time ·{' '}
          {zeroes.map((n) => unitPrice(n)).join(' / ')}
        </p>
      )}
      <div className="term-line">
        <label>
          Slice unit
          <select value={kind} onChange={(e) => setKind(e.target.value as Slice['kind'])}>
            {sliceUnits.map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Slice value
          <input type="number" step="any" value={value} onChange={(e) => input(e.target.value)} />
        </label>
        <button
          disabled={pins.length >= 8 || !value || !target || data.includes(target)}
          onClick={() => {
            setPins([...pins, { kind, value: +value }])
            input('')
          }}
        >
          Add slice
        </button>
        <button disabled={!pins.length} onClick={() => setPins([])}>
          Clear slices
        </button>
      </div>
      <div className="term-scroll">
        <table aria-label="Spread price slices">
          <thead>
            <tr>
              {['Price', 'P/L', 'First expiry', 'Delta', 'Gamma', 'Theta', 'Vega'].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((p) => {
              const v = termEstimate(legs, p, now, model),
                end = termEstimate(legs, p, front, model)
              return (
                <tr key={p} data-spot={p === spot || undefined}>
                  <th>{unitPrice(p)}</th>
                  <td className={tone(v?.pnl)}>{money(v?.pnl)}</td>
                  <td className={tone(end?.pnl)}>{money(end?.pnl)}</td>
                  {(['delta', 'gamma', 'theta', 'vega'] as const).map((k) => (
                    <td key={k}>{unitPrice(v?.greeks?.[k])}</td>
                  ))}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p>
        σ uses the mean IV of the first-expiring legs, shifted and scaled by the remaining time. Slices
        follow the selected scenario.
      </p>
    </>
  )
}
