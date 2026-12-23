import { studies, type IndicatorData } from './indicators.ts'
import './study-library.css'

const large = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
export function StudyValues({ items, index }: { items: IndicatorData[]; index: number }) {
  return (
    <div className="ct-study-values" aria-label="Study values">
      {items.map(({ id, period, factor, lines, stroke }) => (
        <span key={id}>
          <b style={{ color: stroke?.color ?? studies[id].color }}>
            {studies[id].short}
            {period ? ' ' + period : ''}
            {studies[id].secondary ? '/' + factor : ''}
          </b>
          {lines.map(({ label, color, values }) => {
            const n = values[index]
            const value = !Number.isFinite(n)
              ? '—'
              : id === 'impulse'
                ? n > 0
                  ? '↑ Rising'
                  : n < 0
                    ? '↓ Falling'
                    : 'Mixed'
                : studies[id].event
                  ? n > 0
                    ? '↑ Cross'
                    : n < 0
                      ? '↓ Cross'
                      : 'None'
                  : Math.abs(n) >= 1e6
                    ? large.format(n)
                    : n !== 0 && Math.abs(n) < 0.0001
                      ? n.toPrecision(3)
                      : n.toFixed(Math.abs(n) < 1 ? 4 : 2)
            return (
              <span
                key={label}
                title={studies[id].name + ' · ' + label}
                style={{ color: studies[id].event && n < 0 ? '#ff7c80' : color.slice(0, 7) }}
              >
                {lines.length > 1 ? label + ' ' : ''}
                {value}
              </span>
            )
          })}
        </span>
      ))}
    </div>
  )
}
