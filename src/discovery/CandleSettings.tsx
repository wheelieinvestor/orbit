import { candleDefaults, candleIssue, type CandleSettings } from './candleLibrary.ts'
import type { PatternConfig, PatternEvent } from './patterns.ts'
import type { Bar } from '../../shared/model.ts'

const fields = [
  ['bodyLookback', 'Mean body bars', 3, 100, true],
  ['trendCloses', 'Trend closes', 3, 20, true],
  ['shortFactor', 'Short body factor', 0.05, 1, false],
  ['advanceFactor', 'Advance Block factor', 0.05, 1, false],
  ['shadowFactor', 'Long wick factor', 0.1, 10, false],
  ['nearPercent', 'Near % of body', 0, 100, false],
  ['fractalSides', 'Fractal bars each side', 2, 10, true],
  ['stepPercent', 'Step reversal %', 0, 100, false],
  ['stepAmount', 'Step amount', 0, 1000000, false],
  ['stepAtr', 'Step ATR factor', 0, 20, false],
  ['stepPeriod', 'Step ATR period', 2, 100, true],
] as const satisfies ReadonlyArray<readonly [keyof CandleSettings, string, number, number, boolean]>

export function CandleControls({
  config,
  update,
}: {
  config: PatternConfig
  update: (next: PatternConfig) => void
}) {
  const issue = candleIssue(config)
  return (
    <details className="pt-candle-options">
      <summary>Candlestick settings{issue ? ' · Review inputs' : ''}</summary>
      <p>
        Average-body patterns use earlier candles only. Long exceeds the mean. Short falls below the mean
        times the short factor. Trend uses strictly ordered closes or the slope of a line fitted to prior
        closes. The original range-based scans keep their own rules.
      </p>
      <div className="pt-controls">
        <label>
          Trend test
          <select
            aria-label="Trend test"
            value={config.trendMethod ?? candleDefaults.trendMethod}
            onChange={(event) =>
              update({ ...config, trendMethod: event.target.value === 'slope' ? 'slope' : 'ordered' })
            }
          >
            <option value="ordered">Ordered closes</option>
            <option value="slope">Close slope</option>
          </select>
        </label>
        {fields.map(([key, name, min, max, whole]) => {
          const value = config[key] ?? candleDefaults[key]
          return (
            <label key={key}>
              {name}
              <input
                type="number"
                aria-label={name}
                min={min}
                max={max}
                step={whole ? 1 : 'any'}
                value={Number.isFinite(value) ? value : ''}
                onChange={(event) => update({ ...config, [key]: event.target.valueAsNumber })}
              />
            </label>
          )
        })}
        <button type="button" onClick={() => update({ ...config, ...candleDefaults })}>
          Reset candle settings
        </button>
      </div>
      {issue && (
        <p className="pt-warn" role="alert">
          {issue}
        </p>
      )}
      <p>
        Near compares a difference with the selected percentage of the mean body. Missing wicks and small
        dojis use less than 5% of the mean. Advance Block requires shrinking bodies, each at most the
        previous body times its factor. ZigZag steps require a move larger than the percentage of the
        previous pivot plus the stated amount and ATR multiple. These are Orbit conventions.
      </p>
    </details>
  )
}

const rounded = (v: number) => Number(v.toPrecision(6)).toString()
export function CandleFacts({ hit, bars }: { hit: PatternEvent; bars: Bar[] }) {
  const m = hit.candle
  if (!m) return null
  const last = hit.pivots.at(-1)
  const pivot = last ? hit.end - last.index : 0
  return (
    <div className="pt-proportions" role="group" aria-label="Candlestick measurements">
      <div>
        {m.trend !== undefined && (
          <span>
            Prior trend <b>{m.trend} closes</b>
            {m.slope !== undefined && (
              <>
                {' '}
                · slope <b>{rounded(m.slope)}</b> per bar
              </>
            )}
          </span>
        )}
        {m.mean !== undefined && (
          <span>
            First bar’s prior mean <b>{rounded(m.mean)}</b> · {m.lookback} bars
          </span>
        )}
        {m.sides !== undefined && (
          <span>
            Fractal flank <b>{m.sides} bars</b>
          </span>
        )}
        {m.movement !== undefined && m.threshold !== undefined && (
          <span>
            Pivot move <b>{rounded(m.movement)}</b> · threshold <b>{rounded(m.threshold)}</b>
          </span>
        )}
        {last && (
          <span>
            Pivot <b>{rounded(last.price)}</b> · confirmed {pivot} {pivot === 1 ? 'bar' : 'bars'} later
          </span>
        )}
      </div>
      {!last &&
        bars.slice(hit.start, hit.end + 1).map(({ open, high, low, close, time }, index) => (
          <div key={time}>
            <span>Bar {index + 1}</span>
            <span>
              Body <b>{rounded(Math.abs(open - close))}</b>
            </span>
            <span>
              Upper <b>{rounded(high - Math.max(open, close))}</b>
            </span>
            <span>
              Lower <b>{rounded(Math.min(open, close) - low)}</b>
            </span>
          </div>
        ))}
    </div>
  )
}
