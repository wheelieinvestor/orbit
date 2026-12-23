import { useState } from 'react'
import { patternTypes, type PatternId } from './patterns.ts'
import {
  strengths,
  trends,
  ruleFor,
  lineTints,
  activeRule,
  defaultFilters,
  type ClassicFilters,
  type BreakoutStage,
  type Sensitivity,
} from './classicReview.ts'

export function ClassicSettings({
  filters,
  stage,
  change,
  chosen,
  guide,
  tint,
}: {
  filters: ClassicFilters
  stage: BreakoutStage
  change: (next: ClassicFilters) => void
  chosen: PatternId[]
  guide: keyof typeof lineTints
  tint: (name: keyof typeof lineTints) => void
}) {
  const [scope, select] = useState<PatternId | 'all'>('all')
  const [fine, tune] = useState(false)
  const available = chosen.filter((k) => patternTypes[k].family === 'Classic')
  const id = scope !== 'all' && available.includes(scope) ? scope : 'all'
  const current = id === 'all' ? filters.baseline : ruleFor(filters, id)
  const update = (next: Sensitivity) =>
    change(
      id === 'all'
        ? { ...filters, baseline: next }
        : { ...filters, custom: { ...filters.custom, [id]: next } },
    )
  const count = available.filter((k) => !!filters.custom[k]).length
  const varied = strengths.some(([k]) => current[k] !== current.initial)
  const detailed = fine || varied
  const reset = () => {
    if (id === 'all') change(defaultFilters)
    else {
      const custom = { ...filters.custom }
      delete custom[id]
      change({ ...filters, custom })
    }
  }
  return (
    <details className="pt-break-settings">
      <summary>
        Classic settings
        {count ? ' · ' + count + ' custom' : activeRule(filters.baseline) ? ' · Filtered' : ''}
      </summary>
      <div className="pt-controls">
        <label>
          Apply to
          <select
            aria-label="Classic rule"
            value={id}
            onChange={(e) => select(e.target.value as PatternId | 'all')}
          >
            <option value="all">Shared defaults</option>
            {available.map((k) => (
              <option key={k} value={k}>
                {patternTypes[k].name}
                {filters.custom[k] ? ' · Custom' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          Trend
          <select
            aria-label="Classic trend"
            value={current.trend}
            onChange={(e) => update({ ...current, trend: e.target.value as Sensitivity['trend'] })}
          >
            {trends.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </select>
        </label>
        <label>
          Lines
          <select
            aria-label="Classic line color"
            value={guide}
            onChange={(e) => tint(e.target.value as keyof typeof lineTints)}
          >
            {Object.keys(lineTints).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={detailed}
            onChange={(e) => {
              if (!e.target.checked && varied)
                update({
                  ...current,
                  breakout: current.initial,
                  volume: current.initial,
                  uniformity: current.initial,
                  clarity: current.initial,
                })
              tune(e.target.checked)
            }}
          />
          Fine-tune
        </label>
        <button
          type="button"
          onClick={() => {
            change({ baseline: current, custom: {} })
            select('all')
          }}
        >
          Apply to all Classic
        </button>
        <button type="button" onClick={reset}>
          {id === 'all' ? 'Reset all Classic' : 'Use shared defaults'}
        </button>
      </div>
      <div className="pt-strengths">
        {detailed ? (
          strengths.map(([key, label, scale]) => (
            <label key={key}>
              {label}
              <input
                aria-label={label}
                type="range"
                min="0"
                max="5"
                step="1"
                value={current[key]}
                disabled={stage === 'Emerging' && (key === 'breakout' || key === 'volume')}
                onChange={(e) => update({ ...current, [key]: +e.target.value })}
              />
              <span>
                {current[key] ? '≥ ' + Number((current[key] * scale).toFixed(1)) + '%' : 'Off'}
              </span>
            </label>
          ))
        ) : (
          <label>
            Overall signal strength
            <input
              type="range"
              aria-label="Overall signal strength"
              min="0"
              max="5"
              step="1"
              value={current.initial}
              onChange={(e) => {
                const n = +e.target.value
                update({
                  trend: current.trend,
                  initial: n,
                  breakout: n,
                  volume: n,
                  uniformity: n,
                  clarity: n,
                })
              }}
            />
            <span>{current.initial}/5</span>
          </label>
        )}
      </div>
      <p>
        Each step requires another 0.2% initial move and breakout, 20% volume rise, and 20% for pivot
        spacing and path clarity. Zero disables a check. Missing inputs fail enabled checks. Range breaks
        have no pivots.
      </p>
      <p>
        Emerging shapes skip breakout and volume checks. Direction and trend select which edge to watch.
        Changes to one rule override shared defaults for this page. Applying to all replaces overrides.
        Line color covers all Classic charts.
      </p>
    </details>
  )
}
