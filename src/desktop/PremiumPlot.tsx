import { useRef, useState, type PointerEvent } from 'react'
import { useBox } from './ChartSizing.tsx'
import type { PremiumBar, PremiumSource } from './optionSamples.ts'

const clock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
const fmtTime = (ms: number) => clock.format(ms) + '.' + String(ms % 1000).padStart(3, '0')
export const fmtPremium = (v: number | null) =>
  v === null ? '—' : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const count = (n: number | null) => (n === null ? '—' : n.toLocaleString('en-US'))
export type VolumeMode = 'Separate' | 'Overlay' | 'Hidden'
export type StudyBar = PremiumBar & { theoretical: number | null }

export function PremiumPlot({
  bars,
  price,
  volume,
  oi,
  shade,
}: {
  bars: StudyBar[]
  price: PremiumSource
  volume: VolumeMode
  oi: number | null
  shade: boolean
}) {
  const [cursor, inspect] = useState<number | null>(null)
  const host = useRef<HTMLDivElement>(null)
  const measured = useBox(host)
  const width = Math.max(measured.width, 190)
  const index = Math.min(cursor ?? bars.length - 1, bars.length - 1)
  const b = bars[index]
  const separate = volume === 'Separate'
  const withVolume = volume !== 'Hidden'
  const maxVol = Math.max(1, oi ?? 0, ...bars.map((v) => v.volume ?? 0))
  const values = bars
    .flatMap((v) => [v.low, v.high, v.theoretical])
    .filter((n): n is number => n !== null)
  const max = Math.max(...values),
    min = Math.min(...values)
  const padding = Math.max((max - min) * 0.1, 0.005)
  const top = max + padding,
    bottom = Math.max(0, min - padding)
  const margin = width < 420 ? 66 : 96
  const plot = width - margin
  const band = plot / bars.length
  const candle = Math.max(1, Math.min(18, band * 0.62))
  const x = (i: number) => band * (i + 0.5)
  const y = (p: number) => 10 + (164 * (top - p)) / (top - bottom)
  const base = separate ? 249 : 176
  const vy = (v: number) => base - (v / maxVol) * (separate ? 58 : 64)
  const height = base + 24
  const select = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const pos = ((e.clientX - box.left) / box.width) * width
    inspect(Math.max(0, Math.min(bars.length - 1, Math.floor(pos / band))))
  }
  const aria =
    fmtTime(b.end) +
    ' Eastern, ' +
    price +
    ' ' +
    fmtPremium(b.close) +
    (withVolume ? ', sample volume ' + count(b.volume) : '') +
    (b.theoretical !== null ? ', model ' + fmtPremium(b.theoretical) : '')
  const axis = (v: number) => (v >= 1e5 ? v.toExponential(2) : fmtPremium(v))
  const first = clock.format(bars[0].start),
    last = clock.format(bars.at(-1)!.start)
  return (
    <div ref={host} className="oprem-chart">
      <div className="oprem-readout">
        <b>
          {fmtTime(b.end)} ET{b.extended ? ' · Extended' : ''}
        </b>
        <span>
          {price} · O {fmtPremium(b.open)} &nbsp; H {fmtPremium(b.high)} &nbsp; L {fmtPremium(b.low)}{' '}
          &nbsp; C {fmtPremium(b.close)}
        </span>
        {withVolume && <span>Sample vol {count(b.volume)}</span>}
        {oi !== null && <span className="oprem-oi">Manual OI {count(oi)}</span>}
        {b.theoretical !== null && <span className="oprem-theo">Model {fmtPremium(b.theoretical)}</span>}
        <span>
          {index + 1} / {bars.length}
        </span>
      </div>
      <svg
        className="oprem-svg"
        width="100%"
        height={height}
        viewBox={['0', '0', width, height].join(' ')}
        preserveAspectRatio="none"
        role="slider"
        tabIndex={0}
        aria-label="Inspect premium samples"
        aria-valuemin={1}
        aria-valuemax={bars.length}
        aria-valuenow={index + 1}
        aria-valuetext={aria}
        onPointerDown={select}
        onPointerMove={select}
        onKeyDown={(e) => {
          const to =
            e.key === 'ArrowLeft' || e.key === 'ArrowDown'
              ? index - 1
              : e.key === 'ArrowRight' || e.key === 'ArrowUp'
                ? index + 1
                : e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? bars.length - 1
                    : null
          if (to !== null) {
            e.preventDefault()
            e.stopPropagation()
            inspect(Math.max(0, Math.min(to, bars.length - 1)))
          }
        }}
      >
        {shade &&
          bars.map(
            (v, i) =>
              v.extended && (
                <rect
                  key={i}
                  x={band * i}
                  width={band}
                  y={0}
                  height={base}
                  fill="var(--gold)"
                  opacity={0.14}
                />
              ),
          )}
        {[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
          const p = bottom + (top - bottom) * f
          return (
            <g key={i}>
              <path d={'M0 ' + y(p) + 'h' + plot} stroke="var(--oh-row)" />
              <text x={width - 3} y={y(p) + 4} textAnchor="end">
                {axis(p)}
              </text>
            </g>
          )
        })}
        {separate && (
          <>
            <path d={'M0 184h' + plot + 'M0 249h' + plot} stroke="var(--oh-row)" />
            <text x={width - 3} y={198} textAnchor="end">
              {maxVol > 999999 ? maxVol.toExponential(2) : count(maxVol)}
            </text>
            <text x={width - 3} y={245} textAnchor="end">
              Vol
            </text>
          </>
        )}
        {withVolume &&
          bars.map(
            (v, i) =>
              v.volume !== null && (
                <rect
                  key={i}
                  x={x(i) - candle / 2}
                  y={vy(v.volume)}
                  width={candle}
                  height={base - vy(v.volume)}
                  fill="var(--blue)"
                  opacity={separate ? 0.65 : 0.27}
                />
              ),
          )}
        {oi !== null && (
          <path
            d={'M0 ' + vy(oi) + 'h' + plot}
            stroke="var(--accent)"
            strokeWidth={1.8}
            strokeDasharray="5 3"
          />
        )}
        <line x1={x(index)} x2={x(index)} y1={0} y2={base} stroke="var(--muted)" strokeDasharray="2 3" />
        {bars.map((v, i) => {
          if (v.open === null || v.close === null || v.high === null || v.low === null) return null
          const tint = v.close > v.open ? 'var(--up)' : v.close < v.open ? 'var(--down)' : 'var(--text)'
          return (
            <g key={i}>
              <line x1={x(i)} y1={y(v.high)} x2={x(i)} y2={y(v.low)} stroke={tint} />
              {v.count === 1 ? (
                <circle cx={x(i)} cy={y(v.close)} r={Math.max(1, Math.min(3, band * 0.3))} fill={tint} />
              ) : (
                <rect
                  x={x(i) - candle / 2}
                  y={y(Math.max(v.open, v.close))}
                  width={candle}
                  height={Math.max(1.5, Math.abs(y(v.open) - y(v.close)))}
                  fill={tint}
                />
              )}
              {v.theoretical !== null && (
                <line
                  x1={x(i) - candle / 2}
                  x2={x(i) + candle / 2}
                  y1={y(v.theoretical)}
                  y2={y(v.theoretical)}
                  stroke="var(--gold)"
                  strokeWidth={2.5}
                />
              )}
            </g>
          )
        })}
        {b.close !== null && (
          <circle cx={x(index)} cy={y(b.close)} r={5} fill="none" stroke="var(--blue)" strokeWidth={2} />
        )}
        <text x={4} y={height - 6}>
          {first}
        </text>
        {first !== last && plot > 116 && (
          <text x={plot - 2} textAnchor="end" y={height - 6}>
            {last}
          </text>
        )}
        <text x={width - 3} y={height - 6} textAnchor="end">
          ET
        </text>
      </svg>
    </div>
  )
}
