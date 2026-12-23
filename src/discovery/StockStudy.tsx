import { useLayoutEffect, useRef } from 'react'
import { intervals } from '../../shared/symbols.ts'
import { formatTime, isIntraday } from '../charts/studies.ts'
import { timestamp } from '../lib/format.ts'
import { useFormulas } from '../strategy/formulas.ts'
import { maxLength } from '../strategy/script.ts'
import { comparisons, studyNames, type StudyConfig, type Reading } from './stockStudies.ts'
import type { useStockStudy } from './useStockStudy.ts'
import './stockStudy.css'

type Model = ReturnType<typeof useStockStudy>
const digits = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 7 })
const defaults: Record<StudyConfig['kind'], [string, string]> = {
  rsi: ['14', '50'],
  sma: ['20', '100'],
  ema: ['20', '100'],
  atr: ['14', '1'],
  volume: ['20', '1'],
  change: ['1', '0'],
  distance: ['20', '0'],
  custom: ['14', '0'],
}
const detail: Record<StudyConfig['kind'], string> = {
  rsi: 'Relative strength index of closing prices.',
  sma: 'Mean closing price over the lookback.',
  ema: 'Exponential average of closing prices.',
  atr: 'Average true range in price units.',
  volume: 'Last bar’s volume divided by the mean of the previous bars.',
  change: 'Percent change in close over the lookback.',
  distance: 'Percent above or below the exponential average of closes.',
  custom: 'One Orbit plot. Choose Nonzero for a true or false condition.',
}
function CustomEditor({ model }: { model: Model }) {
  const { formulas } = useFormulas(model.source)
  return (
    <div className="sc-study-custom">
      {formulas.length > 0 && (
        <select
          aria-label="Copy saved formula"
          value=""
          onChange={(event) => {
            const item = formulas.find((f) => f.id === event.target.value)
            if (item) model.change({ code: item.code })
          }}
        >
          <option value="" disabled>
            Copy saved formula
          </option>
          {formulas.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      )}
      <textarea
        value={model.config!.code}
        onChange={(e) => model.change({ code: e.target.value })}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        maxLength={maxLength}
        rows={2}
        aria-label="Study formula"
      />
    </div>
  )
}
function status(model: Model) {
  const { loading, issue, error, matched, checked, total, measured, next, ceiling, all } = model
  if (issue || error) return (issue || error) + ' Study inactive.'
  if (loading) return 'Checking ' + checked + ' / ' + total + '…'
  if (!checked) return 'Ready to check ' + next + ' of ' + total + '. Run to apply.'
  return (
    (all ? 'Showing all · ' : '') +
    (next ? 'Partial · ' : '') +
    checked +
    ' / ' +
    total +
    ' checked · ' +
    measured +
    ' measured · ' +
    matched +
    ' matched · Snapshot ' +
    timestamp(ceiling)
  )
}
export function StudyCaption({ model, expand }: { model: Model; expand: () => void }) {
  const c = model.config!
  return (
    <button type="button" className="sc-ratio-caption" onClick={expand}>
      {studyNames[c.kind]}
      {c.kind === 'custom' ? '' : ' (' + c.length + ')'} · {c.interval} {c.session} ·{' '}
      {comparisons[c.comparison]}
      {c.comparison !== 'nonzero' && ' ' + c.threshold} · {status(model)} · Edit study
    </button>
  )
}
export function StockStudy({ model }: { model: Model }) {
  const { change, loading, config, issue, results, next, error } = model
  const select = useRef<HTMLSelectElement>(null)
  useLayoutEffect(() => select.current?.focus(), [])
  if (!config) return null
  const { interval, session, kind, length, comparison, threshold } = config
  return (
    <section className="sc-fundamentals sc-study" aria-label="Study filter">
      <div className="sc-study-controls">
        <label>
          Study
          <select
            ref={select}
            aria-label="Study indicator"
            value={kind}
            onChange={(e) => {
              const kind = e.target.value as StudyConfig['kind']
              const [length, threshold] = defaults[kind]
              change({ kind, length, threshold, comparison: kind === 'custom' ? 'nonzero' : 'above' })
            }}
          >
            {Object.entries(studyNames).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {kind !== 'custom' && (
          <label>
            Bars
            <input
              inputMode="numeric"
              aria-label="Study length"
              maxLength={3}
              value={length}
              onChange={(e) => change({ length: e.target.value.trim() })}
            />
          </label>
        )}
        <label>
          Interval
          <select
            aria-label="Study interval"
            value={interval}
            onChange={(e) => {
              const interval = e.target.value as StudyConfig['interval']
              change({ interval, session: isIntraday(interval) ? session : 'regular' })
            }}
          >
            {intervals.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
        <label>
          Session
          <select
            aria-label="Study session"
            value={session}
            disabled={!isIntraday(interval)}
            onChange={(e) => change({ session: e.target.value as StudyConfig['session'] })}
          >
            <option value="regular">Regular</option>
            <option value="extended">Extended</option>
          </select>
        </label>
        <label>
          Condition
          <select
            aria-label="Study comparison"
            value={comparison}
            onChange={(e) => change({ comparison: e.target.value as StudyConfig['comparison'] })}
          >
            {Object.entries(comparisons).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {comparison !== 'nonzero' && (
          <label>
            Level
            <input
              aria-label="Study threshold"
              value={threshold}
              maxLength={22}
              onChange={(e) => change({ threshold: e.target.value.trim() })}
            />
          </label>
        )}
      </div>
      {kind === 'custom' && <CustomEditor model={model} />}
      <div className="sc-study-actions">
        {loading ? (
          <button type="button" onClick={model.cancel}>
            Cancel study
          </button>
        ) : (
          <>
            {next > 0 && results.length > 0 && (
              <button
                type="button"
                className="dc-primary"
                disabled={!!issue}
                onClick={() => void model.run()}
              >
                Check next {next}
              </button>
            )}
            <button
              type="button"
              className={next && results.length ? '' : 'dc-primary'}
              disabled={!!issue}
              onClick={() => void model.run(true)}
            >
              {results.length ? 'Rerun study' : 'Run study'}
            </button>
            {!!results.length && (
              <button type="button" onClick={model.showAll}>
                {model.all ? 'Show study matches' : 'Show all candidates'}
              </button>
            )}
          </>
        )}
        <button type="button" onClick={model.clear}>
          Clear study
        </button>
        <span role="status" className={issue || error ? 'dc-negative' : undefined}>
          {status(model)}
        </span>
      </div>
      <p>
        {detail[kind]} Completed bars only. Save scan keeps these settings locally. Manual studies
        require Run study and cannot be shared or used for alerts.
      </p>
    </section>
  )
}

export function StudyCells({ reading, config }: { reading?: Reading; config: StudyConfig }) {
  const label = (at?: number) => (at ? formatTime(at, isIntraday(config.interval)) : '—')
  return (
    <>
      <td>
        {reading?.prior !== undefined && (
          <span className="sc-study-prior">{digits.format(reading.prior)} → </span>
        )}
        {reading?.value === undefined ? '—' : digits.format(reading.value)}
      </td>
      <td className={reading?.match ? 'dc-positive' : undefined}>
        {reading ? reading.issue || (reading.match ? 'Pass' : 'Miss') : 'Unchecked'}
      </td>
      <td>{label(reading?.end)}</td>
      <td>{label(reading?.start)}</td>
    </>
  )
}
