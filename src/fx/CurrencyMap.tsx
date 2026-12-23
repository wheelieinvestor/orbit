import { useState } from 'react'
import { ArrowDown, ArrowUp, Star, X } from 'lucide-react'
import { IconButton } from '../components/Core.tsx'
import { useFx } from './session.ts'
import {
  rate,
  example,
  conventionalRate,
  type Currency,
  currencies,
  fxPrice,
  localTime,
  signedPct,
  pairs,
} from './model.ts'

const shade = (v: number) => (v > 0 ? 'fx-up' : v < 0 ? 'fx-down' : '')
const delta = (v: number) =>
  (v > 0 ? '+' : '') + v.toLocaleString('en-US', { maximumSignificantDigits: 5 })
const shortTime = (s: string) => s.slice(0, 10) + ' ' + s.slice(11, 19)
function CurrencyView({ currency }: { currency: Currency }) {
  const { state, update } = useFx()
  const data = state.map ?? example
  const [over, preview] = useState<Currency | null>(null)
  const base = over && over !== currency ? over : state.picked
  const points = currencies.filter((c) => c !== currency).map((k) => rate(data, k, currency))
  const selected = rate(data, base, currency)
  const quote = conventionalRate(data, selected.pair)
  const max = Math.max(0.000001, ...points.map((p) => Math.abs(p.percent)))
  const watching = state.watch.includes(selected.pair)
  return (
    <>
      <div className="fx-change">
        <div className="fx-title">
          <strong>Currency strength</strong>
          <label>
            Quote{' '}
            <select
              aria-label="Quote currency"
              value={currency}
              onChange={(e) => {
                const next = e.target.value as Currency
                preview(null)
                update({ quote: next, picked: next === state.picked ? currency : state.picked })
              }}
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <div
          className="fx-histogram"
          role="group"
          aria-label={'Change against ' + currency}
          onMouseLeave={() => preview(null)}
        >
          {points.map((p) => (
            <button
              key={p.base}
              type="button"
              aria-label={p.base + ' against ' + currency + ' ' + signedPct(p.percent)}
              onMouseEnter={() => preview(p.base)}
              onFocus={() => preview(p.base)}
              onBlur={() => preview(null)}
              data-current={p.base === base || undefined}
              aria-pressed={state.picked === p.base}
              className={shade(p.percent)}
              onClick={() => {
                preview(null)
                update({ picked: p.base })
              }}
            >
              <span className="fx-stem">
                <i
                  style={{
                    [p.percent < 0 ? 'top' : 'bottom']: '50%',
                    height: (Math.abs(p.percent) / max) * 47 + '%',
                    minHeight: p.percent === 0 ? 0 : 1,
                  }}
                />
              </span>
              <span>{p.base}</span>
              <span className="fx-values">{signedPct(p.percent)}</span>
            </button>
          ))}
        </div>
        <div className="fx-selected" aria-live="polite">
          <div>
            <b>
              {base}/{currency}
            </b>
            <strong className={shade(selected.percent)}>{signedPct(selected.percent)}</strong>
            <span>{localTime(base, data.asOf)}</span>
          </div>
          <div>
            <span>Market pair</span>
            <b>{selected.pair}</b>
            <span>{fxPrice(quote.current)}</span>
            <span className={shade(quote.change)}>{delta(quote.change)}</span>
            <IconButton
              label={(watching ? 'Unwatch ' : 'Watch ') + selected.pair}
              aria-pressed={watching}
              onClick={() =>
                update({
                  watch: watching
                    ? state.watch.filter((s) => s !== selected.pair)
                    : [...state.watch, selected.pair],
                })
              }
            >
              <Star size={15} fill={watching ? 'currentColor' : 'none'} />
            </IconButton>
          </div>
        </div>
        <small>
          {shortTime(data.asOf)} UTC vs. {shortTime(data.reference)} UTC. Bars show the base currency in{' '}
          {currency}. The market pair can run the other way.
        </small>
      </div>
      <Watchlist />
    </>
  )
}

function Watchlist() {
  const { state, update } = useFx()
  const watch = state.watch
  const remaining = pairs.filter((p) => !watch.includes(p))
  function move(i: number, step: number) {
    const next = watch.slice()
    next.splice(i + step, 0, ...next.splice(i, 1))
    update({ watch: next })
  }
  return (
    <div className="fx-watch">
      <div className="fx-title">
        <b>FX watchlist</b>
        <select
          aria-label="Add FX pair"
          value=""
          disabled={!remaining.length}
          onChange={(e) => update({ watch: [...watch, e.target.value] })}
        >
          <option value="" disabled>
            {remaining.length ? '+ Pair' : 'All pairs'}
          </option>
          {remaining.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
      </div>
      <div className="fx-pairs">
        {watch.map((pair, i) => {
          const p = conventionalRate(state.map ?? example, pair)
          return (
            <div key={pair} className="fx-pair">
              <button
                type="button"
                aria-label={'Compare ' + pair}
                onClick={() => update({ picked: p.base, quote: p.counter })}
              >
                <b>{pair}</b>
                <span>{fxPrice(p.current)}</span>
                <span className={shade(p.percent)}>{signedPct(p.percent)}</span>
              </button>
              <div>
                <IconButton label={'Move ' + pair + ' up'} disabled={!i} onClick={() => move(i, -1)}>
                  <ArrowUp size={13} />
                </IconButton>
                <IconButton
                  label={'Move ' + pair + ' down'}
                  disabled={i === watch.length - 1}
                  onClick={() => move(i, 1)}
                >
                  <ArrowDown size={13} />
                </IconButton>
                <IconButton
                  label={'Remove ' + pair}
                  onClick={() => update({ watch: watch.filter((v) => v !== pair) })}
                >
                  <X size={13} />
                </IconButton>
              </div>
            </div>
          )
        })}
        {!watch.length && <p>Use the star or + Pair to build a watchlist.</p>}
      </div>
    </div>
  )
}

export function CurrencyMap() {
  const { state } = useFx()
  return state.map === null ? null : (
    <div className="fx-map">
      <CurrencyView key={state.quote} currency={state.quote} />
    </div>
  )
}
