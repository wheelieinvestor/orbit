import { ArrowLeftRight, X } from 'lucide-react'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isIntraday } from '../charts/studies.ts'
import type { CompositeResult } from './model.ts'
import { PairPlot } from './PairPlot.tsx'
import {
  alignPair,
  averages,
  defaults,
  isBeta,
  measurePair,
  pairLimit,
  pairStudies,
  prices,
  type Kind,
  type PairSpec,
  type Price,
} from './pairStudies.ts'
import './pairStudies.css'

function formula(s: PairSpec, a: string, b: string) {
  switch (s.kind) {
    case 'correlation':
      return a + ' ↔ ' + b + ' · Pearson correlation of closing prices from −1 to +1.'
    case 'ratio':
      return a + ' ÷ ' + b + ' · Close divided by benchmark close.'
    case 'strength':
      return a + ' ÷ ' + b + ' · The dashed line marks the first valid ratio in view.'
    case 'spread':
      return a + ' − ' + b + ' · Difference between closing prices.'
    case 'price':
      return (
        '(' +
        a +
        ' ' +
        s.first +
        ' × ' +
        s.multiplierA +
        ') ÷ (' +
        b +
        ' ' +
        s.second +
        ' × ' +
        s.multiplierB +
        ') · Green when rising, red otherwise. Averages need consecutive bars.'
      )
    default:
      return (
        a +
        ' vs ' +
        b +
        ' · ' +
        (s.kind === 'weighted' ? 'Recent returns carry more weight. ' : '') +
        'Return covariance divided by the variance of ' +
        (s.kind === 'beta2' ? a : b) +
        ' returns.'
      )
  }
}

type Numeric = 'length' | 'lag' | 'fast' | 'slow' | 'multiplierA' | 'multiplierB'

export function PairStudies({ result, close }: { result: CompositeResult; close: () => void }) {
  const panel = useRef<HTMLElement>(null)
  const symbols = useMemo(() => result.rows.map((row) => row.symbol).sort(), [result])
  const [a, setA] = useState(symbols[0])
  const [b, setB] = useState(symbols[1])
  const [spec, setSpec] = useState<PairSpec>(defaults)
  const [range, setRange] = useState(120)
  const history = useMemo(() => {
    const one = result.rows.find((r) => r.symbol === a)
    const two = result.rows.find((r) => r.symbol === b)
    return one && two && one !== two ? alignPair(result, one, two) : null
  }, [result, a, b])
  const reading = useMemo(() => history && measurePair(history, spec), [history, spec])
  useLayoutEffect(() => {
    panel.current?.querySelector<HTMLElement>('select, button')?.focus({ preventScroll: true })
    panel.current?.scrollIntoView({ block: 'nearest' })
  }, [])
  function reverse() {
    setA(b)
    setB(a)
    setSpec({
      ...spec,
      first: spec.second,
      second: spec.first,
      multiplierA: spec.multiplierB,
      multiplierB: spec.multiplierA,
    })
  }
  function number(field: Numeric, label: string, min = 1) {
    const multiplier = field === 'multiplierA' || field === 'multiplierB'
    return (
      <label>
        {label}
        <input
          type="number"
          aria-label={'Pair ' + label.toLowerCase()}
          min={multiplier ? 0.000001 : min}
          max={multiplier ? 1000000 : 250}
          step={multiplier ? 'any' : 1}
          inputMode={multiplier ? 'decimal' : 'numeric'}
          className={multiplier ? 'cx-pair-weight' : undefined}
          value={Number.isFinite(spec[field]) ? spec[field] : ''}
          onChange={(e) => setSpec({ ...spec, [field]: e.currentTarget.valueAsNumber })}
        />
      </label>
    )
  }
  function field(key: 'first' | 'second', label: string) {
    return (
      <label>
        {label} price
        <select
          aria-label={label + ' price'}
          value={spec[key]}
          onChange={(e) => setSpec({ ...spec, [key]: e.target.value as Price })}
        >
          {prices.map((p) => (
            <option key={p} value={p}>
              {p[0].toUpperCase() + p.slice(1)}
            </option>
          ))}
        </select>
      </label>
    )
  }
  const { interval, session } = result.recipe
  const beta = isBeta(spec.kind)
  const missing = history && reading ? history.rows.length - reading.matched - history.unmatched : 0
  const dismiss = (
    <button
      className="cx-pair-dismiss"
      type="button"
      aria-label="Close pair studies"
      title="Close pair studies"
      onClick={close}
    >
      <X size={15} />
    </button>
  )
  return (
    <section ref={panel} className="cx-pair" aria-label="Pair studies">
      {!history || !reading ? (
        <div className="cx-pair-fields">
          <p role="status">
            Build a spread with at least two distinct symbols after weights cancel, such as NVDA-SPY.
          </p>
          {dismiss}
        </div>
      ) : (
        <>
          <div className="cx-pair-fields cx-pair-picker">
            <label>
              Study
              <select
                aria-label="Pair study"
                value={spec.kind}
                onChange={(e) => setSpec({ ...spec, kind: e.target.value as Kind })}
              >
                {Object.entries(pairStudies).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <div className="cx-pair-symbols">
              <label>
                A
                <select aria-label="First symbol" value={a} onChange={(e) => setA(e.target.value)}>
                  {symbols.map((v) => (
                    <option key={v} disabled={v === b}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <button type="button" aria-label="Reverse pair" title="Reverse pair" onClick={reverse}>
                <ArrowLeftRight size={15} />
              </button>
              <label>
                B
                <select aria-label="Second symbol" value={b} onChange={(e) => setB(e.target.value)}>
                  {symbols.map((v) => (
                    <option key={v} disabled={v === a}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {(beta || spec.kind === 'correlation') && number('length', 'Lookback', 2)}
            {beta && number('lag', 'Return length')}
            <label>
              Show
              <select
                aria-label="Pair plot range"
                value={range}
                onChange={(e) => setRange(Number(e.target.value))}
              >
                {[30, 60, 120, 250].map((n) => (
                  <option key={n} value={n}>
                    Last {n}
                  </option>
                ))}
                <option value={pairLimit}>All retained</option>
              </select>
            </label>
            {dismiss}
          </div>
          {spec.kind === 'price' && (
            <div className="cx-pair-fields">
              {field('first', 'A')}
              {number('multiplierA', 'A multiplier')}
              {field('second', 'B')}
              {number('multiplierB', 'B multiplier')}
              <label>
                Average
                <select
                  aria-label="Pair average"
                  value={spec.average}
                  onChange={(e) => setSpec({ ...spec, average: e.target.value as PairSpec['average'] })}
                >
                  {Object.entries(averages).map(([key, label]) => (
                    <option value={key} key={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {number('fast', 'Fast')}
              {number('slow', 'Slow', 2)}
            </div>
          )}
          {reading.error ? (
            <p role="alert">{reading.error}</p>
          ) : (
            <>
              <p className="cx-pair-formula">{formula(spec, a, b)}</p>
              {reading.points.length ? (
                <PairPlot
                  key={a + '|' + b}
                  samples={reading.points}
                  range={range}
                  a={a}
                  b={b}
                  spec={spec}
                  intraday={isIntraday(interval)}
                />
              ) : (
                <p className="cx-warn" role="status">
                  No completed bars for this session.
                </p>
              )}
              <div className="cx-pair-foot">
                <span>
                  {interval} · {session} · {reading.matched} matched
                </span>
                <span className={history.unmatched || history.breaks || missing ? 'cx-warn' : undefined}>
                  {history.unmatched} unmatched · {missing} invalid {missing === 1 ? 'price' : 'prices'}{' '}
                  · {history.breaks} time {history.breaks === 1 ? 'gap' : 'gaps'}
                </span>
                <span>{history.incomplete} forming or off-grid</span>
                {history.trimmed > 0 && <span>Latest {pairLimit} timestamps only</span>}
                <details>
                  <summary>How bars are matched</summary>
                  <p>
                    Orbit calculates this study locally using only the two selected symbols. The spread
                    weights are ignored. The first two symbols alphabetically are selected initially.
                    Pair settings reset when the panel closes.
                  </p>
                  <p>
                    Counts cover all retained times. Both bars must have the same timestamp, positive
                    selected prices and a completed session interval at the earlier read. Missing bars
                    and time gaps restart windows. No prices are carried forward.
                  </p>
                  <p>
                    {history.ignored} source rows were filtered or replaced before matching.{' '}
                    {history.trimmed} older timestamps were left out. Dashes mark missing results,
                    incomplete windows or unusable variance. The main spread may include a forming bar.
                  </p>
                </details>
              </div>
            </>
          )}
        </>
      )}
    </section>
  )
}
