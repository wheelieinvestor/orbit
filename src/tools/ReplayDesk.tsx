import { FollowTape } from './FollowTape.tsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Panel as DepthPanel } from '../desktop/DepthChart.tsx'
import { replayFrames } from '../desktop/depthModel.ts'
import type { Quote, Source } from '../../shared/model.ts'
import { money, time, tone } from '../lib/format.ts'
import { ReplayPrices } from './ReplayPrices.tsx'
import { FxReport } from './FxReport.tsx'
import { eurUsd, fxAmount } from './fxReport.ts'
import { replayNumber, type ReplayProduct } from './replayPrices.ts'
import './replayViews.css'
import {
  advance,
  flatten,
  fresh,
  parseTape,
  prices,
  sampleTape,
  stage,
  validate,
  type Tape,
  type Instruction,
} from './replay.ts'

const d = (n: number) => Number(n.toFixed(5)).toString()
const presets = [
  ['Index future', 5310, 0.25, 50],
  [eurUsd, 1.08532, 0.00001, 1],
  ['Call option · per contract', 4.24, 0.01, 100],
  ['Put option · per contract', 3.68, 0.01, 100],
] as const
export function ReplayDesk({
  symbol,
  source,
  quote,
  initialMarket = 0,
}: {
  symbol: string
  source: Source
  quote?: Quote
  initialMarket?: 0 | 1 | 2
}) {
  const [choices] = useState(() => [
    [symbol + ' · stock', quote?.last || 100, 0.01, 1] as const,
    ...presets,
  ])
  const [market, set] = useState<Tape>(() =>
    sampleTape(
      choices[initialMarket][0],
      choices[initialMarket][1],
      choices[initialMarket][2],
      choices[initialMarket][3],
      Date.UTC(2026, 11, 17, 15),
    ),
  )
  const [error, report] = useState('')
  const [generation, renew] = useState(0)
  // A file can finish reading after an order or another instrument choice.
  // Only the latest requested file can load, with the current reset guard.
  const dirty = useRef(false)
  const importId = useRef(0)
  useEffect(
    () => () => {
      importId.current++
    },
    [],
  )
  function mark(value: boolean) {
    dirty.current = value
  }
  // Classify presets explicitly. A file inherits the chosen replay workspace,
  // never a currency, an account or a product claim from its user-supplied name.
  const imported = market.label.startsWith('File · ')
  const product =
    market.label === eurUsd || (imported && initialMarket === 2)
      ? 'forex'
      : market.label === presets[0][0] || (imported && initialMarket === 1)
        ? 'futures'
        : null
  function load(t: Tape) {
    if (
      dirty.current &&
      !window.confirm('Reset this simulated position, orders and history to switch replays?')
    )
      return
    mark(false)
    report('')
    set(t)
    renew((x) => x + 1)
  }
  return (
    <div className="tw-page rp-desk">
      <div className="tw-actions">
        <select
          aria-label="Replay instrument"
          value={market.label}
          onChange={(e) => {
            importId.current++
            const c = choices.find(([name]) => name === e.target.value)
            if (c) load(sampleTape(c[0], c[1], c[2], c[3], Date.UTC(2026, 11, 17, 15)))
          }}
        >
          {choices.map(([name]) => (
            <option key={name}>{name}</option>
          ))}
          {!choices.some(([n]) => n === market.label) && <option>{market.label}</option>}
        </select>
        <label className="tw-link rp-import">
          Import depth JSON
          <input
            type="file"
            accept=".json"
            onChange={async (e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (!file) return
              const id = ++importId.current
              try {
                if (file.size > 4000000) throw Error('Choose a file under 4 MB.')
                const raw = await file.text()
                if (importId.current !== id) return
                const fileTape = parseTape(raw)
                load({ ...fileTape, label: 'File · ' + fileTape.label })
              } catch (e) {
                if (importId.current !== id) return
                report(
                  e instanceof SyntaxError
                    ? 'Invalid JSON file.'
                    : e instanceof Error
                      ? e.message
                      : 'Could not read file.',
                )
              }
            }}
          />
        </label>
        <span className="tw-badge">
          SIMULATION · {imported ? 'Imported snapshots' : 'Synthetic prices'} · No broker orders
        </span>
      </div>
      {error && (
        <div role="alert" className="tw-error">
          {error}
        </div>
      )}
      <p className="tw-note">
        Isolated replay · Switching tools or symbols clears this session. Full fills at the best quote,
        no fees, margin checks, expiry or settlement.{' '}
        {source === 'aries'
          ? 'Replay depth and prints are simulated independently of Aries quotes.'
          : ''}
      </p>
      <FollowTape />
      <Simulator key={generation} tape={market} mark={mark} product={product} />
    </div>
  )
}
function Simulator({
  tape,
  mark,
  product,
}: {
  tape: Tape
  mark: (b: boolean) => void
  product: ReplayProduct | null
}) {
  const first = tape.label.startsWith('File · ') ? 0 : Math.min(30, tape.ticks.length - 1)
  const [s, update] = useState(() => ({ ...fresh(), cursor: first }))
  const [speed, run] = useState(0)
  const [depthOpen, showDepth] = useState(false)
  const [priceOpen, showPrices] = useState(true)
  const [reportOpen, showReport] = useState(false)
  const [chartEpoch, renewDepth] = useState(0)
  const depthHistory = useMemo(
    () => (depthOpen ? replayFrames(tape.ticks.slice(0, s.cursor + 1)) : undefined),
    [depthOpen, tape, s.cursor],
  )
  const [minSize, filter] = useState(1)
  const [draft, edit] = useState<Instruction>({
    side: 1,
    kind: 'Market',
    qty: 1,
    limit: tape.ticks[first].bids[0][0],
    stop: tape.ticks[first].asks[0][0],
    trail: +d(tape.step * 6),
    riskTicks: 0,
    targetTicks: 0,
  })
  const [review, confirm] = useState(false)
  const [expanded, show] = useState(false)
  const tick = tape.ticks[s.cursor],
    { bid, ask } = prices(tick)
  const done = s.cursor === tape.ticks.length - 1
  const patch = (p: Partial<Instruction>) => {
    confirm(false)
    edit((old) => ({ ...old, ...p }))
  }
  const valid = validate(s, tape, draft)
  const pnl = ((s.qty > 0 ? bid : ask) - s.basis) * s.qty * tape.multiplier
  const amount = (n: number) => (product === 'forex' ? fxAmount(n, tape.label === eurUsd) : money(n))
  useEffect(() => {
    if (!speed || done || review) return
    const next = () => update((old) => advance(old, tape))
    const id = window.setInterval(next, 1000 / speed)
    const hide = () => {
      if (document.hidden) run(0)
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [speed, tape, done, review])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        !e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.repeat ||
        e.defaultPrevented ||
        document.querySelector('dialog[open],.flyout') ||
        (e.target as HTMLElement)?.closest?.('input,select,textarea,[contenteditable=true]')
      )
        return
      if (['KeyB', 'KeyS'].includes(e.code)) {
        e.preventDefault()
        confirm(false)
        edit((x) => ({ ...x, side: e.code === 'KeyB' ? 1 : -1 }))
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [])
  const max = Math.max(...[...tick.bids, ...tick.asks].map((r) => r[1]))
  const trades = tape.ticks
    .slice(0, s.cursor + 1)
    .reverse()
    .filter((t) => t.trade && t.trade[1] >= minSize)
    .slice(0, 75)
  const control = (
    name: string,
    k: 'qty' | 'limit' | 'stop' | 'trail' | 'riskTicks' | 'targetTicks',
    step = 1,
  ) => (
    <label>
      {name}
      <input
        type="number"
        min={step}
        step={step}
        value={draft[k] || ''}
        onChange={(e) => patch({ [k]: Number(e.target.value) })}
      />
    </label>
  )
  return (
    <>
      <div className="tw-actions">
        <button className="tw-primary" disabled={done || review} onClick={() => run(speed ? 0 : 1)}>
          {speed && !done ? 'Pause' : 'Play'}
        </button>
        <button
          disabled={done || review}
          onClick={() => {
            run(0)
            update(advance(s, tape))
          }}
        >
          Next tick
        </button>
        {[2, 4, 8].map((n) => (
          <button
            key={n}
            aria-pressed={speed === n && !done}
            disabled={done || review}
            onClick={() => run(n)}
          >
            {n}×
          </button>
        ))}
        <button
          onClick={() => {
            if ((s.fills.length || s.pending) && !window.confirm('Clear replay orders and start over?'))
              return
            update({ ...fresh(), cursor: first })
            renewDepth((n) => n + 1)
            mark(false)
            run(0)
            confirm(false)
          }}
        >
          Reset replay
        </button>
        <button aria-expanded={depthOpen} onClick={() => showDepth(!depthOpen)}>
          {depthOpen ? 'Hide depth chart' : 'Show depth chart'}
        </button>
        {product && (
          <button aria-expanded={priceOpen} onClick={() => showPrices(!priceOpen)}>
            {priceOpen ? 'Hide price chart' : 'Show price chart'}
          </button>
        )}
        {product === 'forex' && (
          <button
            className="tw-primary"
            aria-haspopup="dialog"
            disabled={review}
            onClick={() => {
              run(0)
              showReport(true)
            }}
          >
            FX report
          </button>
        )}
        <span>
          {time(tick.time / 1000)} ET · {s.cursor + 1}/{tape.ticks.length} {done ? '· End of tape' : ''}
        </span>
        <span className="tw-badge">
          Tick {tape.step} · {tape.multiplier}× multiplier
        </span>
      </div>
      <div className="tw-stats">
        <div>
          <small>Best bid</small>
          <span className="positive">{d(bid)}</span>
        </div>
        <div>
          <small>Best ask</small>
          <span className="negative">{d(ask)}</span>
        </div>
        <div>
          <small>Net units</small>
          {s.qty}
        </div>
        <div>
          <small>Average</small>
          {s.qty ? replayNumber(s.basis) : '—'}
        </div>
        <div>
          <small>Open P/L</small>
          <span className={tone(pnl)}>{amount(pnl)}</span>
        </div>
        <div>
          <small>Realized P/L</small>
          <span className={tone(s.realized)}>{amount(s.realized)}</span>
        </div>
      </div>
      {product === 'forex' && reportOpen && (
        <FxReport tape={tape} sim={s} close={() => showReport(false)} />
      )}
      {product && (
        <ReplayPrices
          key={chartEpoch}
          tape={tape}
          cursor={s.cursor}
          product={product}
          hidden={!priceOpen}
        />
      )}
      {depthHistory && (
        <DepthPanel
          embedded
          epoch={chartEpoch}
          history={depthHistory}
          symbol={tape.label}
          status={
            <span className="tw-badge">
              {tape.label.startsWith('File · ') ? 'Imported snapshots' : 'Simulated'} · Linked replay
            </span>
          }
        />
      )}
      <div className="tw-body">
        <section className="tw-panel">
          <h3>
            Level II · Aggregated depth <small>Click price to stage</small>
          </h3>
          <div className="tw-scroll">
            <table className="tw-table">
              <thead>
                <tr>
                  <th>Size</th>
                  <th>Bid</th>
                  <th>Ask</th>
                  <th>Size</th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: Math.max(tick.bids.length, tick.asks.length) }, (_, i) => {
                  const b = tick.bids[i],
                    a = tick.asks[i]
                  return (
                    <tr key={i}>
                      <td
                        style={{
                          background: b
                            ? 'linear-gradient(to left, color-mix(in srgb,var(--up) 22%, transparent) ' +
                              (b[1] / max) * 100 +
                              '%,transparent 0)'
                            : undefined,
                        }}
                      >
                        {b?.[1]}
                      </td>
                      <td>
                        {b && (
                          <button
                            className="tw-buy"
                            onClick={() => patch({ side: 1, limit: b[0], kind: 'Limit' })}
                          >
                            {d(b[0])}
                          </button>
                        )}
                      </td>
                      <td>
                        {a && (
                          <button
                            className="tw-sell"
                            onClick={() => patch({ side: -1, limit: a[0], kind: 'Limit' })}
                          >
                            {d(a[0])}
                          </button>
                        )}
                      </td>
                      <td
                        style={{
                          background: a
                            ? 'linear-gradient(to right, color-mix(in srgb,var(--down) 22%, transparent) ' +
                              (a[1] / max) * 100 +
                              '%,transparent 0)'
                            : undefined,
                        }}
                      >
                        {a?.[1]}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
        <section className="tw-panel">
          <h3>
            Replay order <small>Alt B / S to select side</small>
          </h3>
          <div className="tw-actions">
            <button
              className="tw-buy"
              aria-pressed={draft.side === 1}
              onClick={() => patch({ side: 1 })}
            >
              Buy
            </button>
            <button
              className="tw-sell"
              aria-pressed={draft.side === -1}
              onClick={() => patch({ side: -1 })}
            >
              Sell
            </button>
            {control('Units', 'qty')}
            <select
              aria-label="Replay order type"
              value={draft.kind}
              onChange={(e) => patch({ kind: e.target.value as Instruction['kind'] })}
            >
              {['Market', 'Limit', 'Stop', 'Stop limit', 'Trailing'].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            {['Limit', 'Stop limit'].includes(draft.kind) && control('Limit', 'limit', tape.step)}
            {draft.kind.startsWith('Stop') && control('Stop', 'stop', tape.step)}
            {draft.kind === 'Trailing' && control('Trail by', 'trail', tape.step)}
            <label>
              <input
                type="checkbox"
                checked={expanded}
                onChange={(e) => {
                  show(e.target.checked)
                  patch({ riskTicks: e.target.checked ? 8 : 0, targetTicks: e.target.checked ? 12 : 0 })
                }}
              />
              Attach OCO exits
            </label>
            {expanded && (
              <>
                {control('Target ticks', 'targetTicks')}
                {control('Risk ticks', 'riskTicks')}
              </>
            )}
          </div>
          {valid && <p className="tw-note">{valid}</p>}
          {review && (
            <p className="tw-note">
              {draft.side === 1 ? 'Buy' : 'Sell'} {draft.qty} · {tape.label} · {draft.kind} · Best quote{' '}
              {d(draft.side === 1 ? ask : bid)} {expanded ? '· Linked exits' : ''}
            </p>
          )}
          <div className="tw-actions">
            <button
              className="tw-primary"
              disabled={!!valid}
              onClick={() => {
                run(0)
                if (!review) {
                  confirm(true)
                  return
                }
                mark(true)
                update(stage(s, tape, draft))
                confirm(false)
              }}
            >
              {review ? 'Confirm simulation' : 'Review simulation'}
            </button>
            {review && <button onClick={() => confirm(false)}>Back</button>}
            {(s.pending || s.bracket) && (
              <button
                onClick={() => update({ ...s, pending: null, bracket: null, message: 'Canceled' })}
              >
                Cancel working
              </button>
            )}
            {!!s.qty && (
              <button
                onClick={() => {
                  update(flatten(s, tape))
                  confirm(false)
                }}
              >
                Flatten simulation
              </button>
            )}
          </div>
          <p className="tw-note" role="status">
            {s.message || 'Ready'}{' '}
            {s.pending && (
              <>
                {' '}
                · {s.pending.qty} units {s.pending.triggered ? 'triggered' : ''}{' '}
                {s.pending.kind === 'Trailing' ? '· Stop ' + d(s.pending.stop) : ''}
              </>
            )}{' '}
            {s.bracket && (
              <>
                {' '}
                · Target {d(s.bracket.target)} / Stop {d(s.bracket.stop)}
              </>
            )}
          </p>
          {!product && <ReplayGraph tape={tape} index={s.cursor} />}
          <h3>Execution history</h3>
          <div className="tw-scroll" style={{ maxHeight: 250 }}>
            <table className="tw-table">
              <thead>
                <tr>
                  <th>ET</th>
                  <th>Units</th>
                  <th>Fill</th>
                  <th>P/L</th>
                </tr>
              </thead>
              <tbody>
                {s.fills.map((f, i) => (
                  <tr key={i} title={f.reason}>
                    <td>{time(f.time / 1000)}</td>
                    <td className={tone(f.qty)}>{f.qty}</td>
                    <td>{d(f.price)}</td>
                    <td>{amount(f.realized)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="tw-panel">
          <h3>
            Time &amp; sales{' '}
            <label>
              Min size
              <input
                type="number"
                min="1"
                value={minSize}
                onChange={(e) => filter(Math.max(1, Number(e.target.value)))}
              />
            </label>
          </h3>
          <div className="tw-scroll" style={{ maxHeight: 390 }}>
            <table className="tw-table">
              <thead>
                <tr>
                  <th>ET</th>
                  <th>Price</th>
                  <th>Size</th>
                  <th>Venue</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((t) => (
                  <tr key={t.time}>
                    <td>{time(t.time / 1000)}</td>
                    <td
                      className={
                        t.trade![0] >= t.asks[0][0]
                          ? 'positive'
                          : t.trade![0] <= t.bids[0][0]
                            ? 'negative'
                            : ''
                      }
                    >
                      {d(t.trade![0])}
                    </td>
                    <td>{t.trade![1]}</td>
                    <td>{t.venue}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!trades.length && <p className="tw-note">No matching prints.</p>}
        </section>
      </div>
      <details className="tw-panel">
        <summary>Import format · local files only</summary>
        <p className="tw-note">
          Supply 2–10,000 snapshots in time order. Times are Unix milliseconds. Sort bids high to low and
          asks low to high. Each row holds a price and quantity. Use null for a missing trade. Playback
          advances by snapshot.
        </p>
        <pre className="tw-scroll">
          {JSON.stringify(
            {
              label: 'Sample',
              step: 0.01,
              multiplier: 1,
              ticks: [0, 1].map((i) => ({
                time: 1760000000000 + i * 1000,
                bids: [[100, 20]],
                asks: [[100.01, 25]],
                trade: [100, 5],
                venue: 'EX',
              })),
            },
            null,
            2,
          )}
        </pre>
      </details>
    </>
  )
}

function ReplayGraph({ tape, index }: { tape: Tape; index: number }) {
  const ticks = tape.ticks.slice(Math.max(0, index - 89), index + 1)
  const lows = ticks.map((t) => prices(t).bid)
  const highs = ticks.map((t) => prices(t).ask)
  const hi = Math.max(...highs),
    lo = Math.min(...lows)
  const x = (i: number) => 5 + (252 * i) / Math.max(1, ticks.length - 1)
  const y = (price: number) => 70 - (60 * (price - lo)) / Math.max(hi - lo, tape.step)
  const points = (rows: number[]) => rows.map((price, i) => x(i) + ',' + y(price)).join(' ')
  const bid = ticks.at(-1)!.bids.reduce((s, r) => s + r[1], 0)
  const ask = ticks.at(-1)!.asks.reduce((s, r) => s + r[1], 0)
  return (
    <>
      <h3>
        Spread history <small>{Math.round((bid / (bid + ask)) * 100)}% bid depth</small>
      </h3>
      <svg
        className="tw-spark"
        viewBox="0 0 338 80"
        role="img"
        aria-label="Recent replay bids, asks and trade prices"
      >
        {[10, 40, 70].map((y) => (
          <path key={y} d={'M5 ' + y + ' H258'} stroke="var(--line)" strokeDasharray="3 3" />
        ))}
        <polyline points={points(highs)} fill="none" stroke="var(--down)" strokeWidth="1.1" />
        <polyline points={points(lows)} fill="none" stroke="var(--up)" strokeWidth="1.1" />
        {ticks.map((t, i) =>
          t.trade && t.trade[0] <= hi && t.trade[0] >= lo ? (
            <circle key={t.time} cx={x(i)} cy={y(t.trade[0])} r="1.55" fill="var(--text)" />
          ) : null,
        )}
        <text x="265" y="14">
          {d(hi)}
        </text>
        <text x="265" y="73">
          {d(lo)}
        </text>
      </svg>
    </>
  )
}
