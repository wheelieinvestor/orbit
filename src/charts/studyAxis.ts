import { studies, type Indicator } from './indicators.ts'
import type { Settings } from './settings.ts'
import type { Averages } from './plot.ts'
import { trackLabel, type AverageTrack } from './studyLines.ts'

const primary = ['ema', 'sma', 'vwap', 'macd'] as const
export type AxisId = (typeof primary)[number] | Indicator | `average-${number}`
export interface AxisOption {
  id: AxisId
  label: string
  short: string
  hidden: boolean
  // Extra averages are stored in display order, while the plot skips hidden rows.
  track?: number
}

export function axisOptions(s: Settings): AxisOption[] {
  const options: AxisOption[] = []
  for (const id of primary)
    if (s[id]) {
      const short = id.toUpperCase()
      const label =
        id === 'ema' || id === 'sma' ? short + ' ' + s[id === 'sma' ? 'smaPeriod' : 'emaPeriod'] : short
      options.push({ id, label, short: label, hidden: false })
    }
  s.indicators.forEach(({ id, period, hidden }) => {
    const def = studies[id]
    const suffix = period ? ' ' + period : ''
    options.push({ id, label: def.name + suffix, short: def.short + suffix, hidden: !!hidden })
  })
  let visible = 0
  s.tracks?.forEach((t, i) => {
    const short = trackLabel(t)
    options.push({
      id: `average-${i}`,
      label: 'Average ' + (i + 1) + ' · ' + short,
      short,
      hidden: !!t.hidden,
      track: t.hidden ? undefined : visible++,
    })
  })
  return options
}

export function axisTarget(s: Settings) {
  return s.leftStudy && axisOptions(s).find((x) => x.id === s.leftStudy)
}

// Assign the chosen average to its new slot when reordering, and never
// silently point to its former neighbor after a removal.
export function moveAxisTarget(s: Settings, next: AverageTrack[]): AxisId | undefined {
  if (!s.leftStudy?.startsWith('average-')) return s.leftStudy
  const current = s.tracks?.[Number(s.leftStudy.slice(8))]
  const i = current ? next.indexOf(current) : -1
  return i < 0 ? undefined : `average-${i}`
}

export function axisState(s: Settings, a: Averages) {
  const selected = s.appearance.leftAxis && axisTarget(s)
  if (!selected) return
  const { id, track } = selected
  const hasData = () => {
    if (track !== undefined) return a.tracks[track]?.values.some(Number.isFinite)
    if (id === 'ema' || id === 'sma' || id === 'vwap' || id === 'macd') return !!a[id]?.size
    return a.indicators
      .find((item) => item.id === id)
      ?.lines.some((line) => line.values.some(Number.isFinite))
  }
  // The price series remains the default scale for drawing, crosshair sync,
  // and paper actions. Hiding price axes hides the second axis too.
  const paused = !s.appearance.priceAxis
    ? 'price axis hidden'
    : selected.hidden
      ? 'study hidden'
      : !hasData()
        ? 'no values'
        : ''
  return { ...selected, paused }
}
