import { useState } from 'react'
import type { ChartColors } from './palette.ts'
import { validMacdPeriods, type Settings } from './settings.ts'
import type { MacdPoint } from './studies.ts'

const fields = { macdFast: 'Fast', macdSlow: 'Slow', macdSignal: 'Signal' } as const

export function MacdFields({
  prefs,
  change,
}: {
  prefs: Settings
  change: (patch: Partial<Settings>) => void
}) {
  const [draft, edit] = useState({
    macdFast: String(prefs.macdFast),
    macdSlow: String(prefs.macdSlow),
    macdSignal: String(prefs.macdSignal),
  })
  const macdFast = Number(draft.macdFast)
  const macdSlow = Number(draft.macdSlow)
  const macdSignal = Number(draft.macdSignal)
  const valid = validMacdPeriods(macdFast, macdSlow, macdSignal)
  return (
    <div className="ct-chart-study ct-macd-fields" role="group" aria-label="MACD periods">
      {(Object.keys(fields) as (keyof typeof fields)[]).map((field) => (
        <label key={field}>
          {fields[field]}
          <input
            type="number"
            inputMode="numeric"
            min={1}
            max={500}
            value={draft[field]}
            aria-label={'MACD ' + fields[field].toLowerCase() + ' period'}
            aria-invalid={!valid}
            onChange={(e) => edit({ ...draft, [field]: e.target.value })}
            onBlur={() => {
              if (valid) change({ macdFast, macdSlow, macdSignal })
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
          />
        </label>
      ))}
      {!valid && <span role="alert">Use 1–500 whole bars. Fast must be shorter than slow.</span>}
    </div>
  )
}

function decimal(value: number | undefined | null, digits: number) {
  if (value == null) return '—'
  const text = value.toFixed(digits)
  return Number(text) === 0 ? (0).toFixed(digits) : text
}

export function MacdLegend({
  colors: macdColors,
  prefs,
  point,
  precision,
}: {
  colors: ChartColors['macd']
  prefs: Settings
  point?: MacdPoint
  precision: number
}) {
  const diff = point?.diff
  const direction = diff == null ? undefined : diff >= 0 ? macdColors.positive : macdColors.negative
  return (
    <div className="ct-macd-legend">
      <span style={{ color: macdColors.value }}>
        MACD
        <small>
          {' '}
          ({prefs.macdFast}, {prefs.macdSlow}, {prefs.macdSignal})
        </small>{' '}
        {decimal(point?.value, precision)}
      </span>
      {point ? (
        <>
          <span style={{ color: macdColors.signal }}>
            Sig<small>nal</small> {decimal(point.signal, precision)}
          </span>
          <span style={{ color: direction }}>Δ {decimal(diff, precision)}</span>
        </>
      ) : (
        <span>Needs {prefs.macdSlow} bars</span>
      )}
    </div>
  )
}
