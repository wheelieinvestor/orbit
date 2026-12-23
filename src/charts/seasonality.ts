import type { Bar } from '../../shared/model.ts'
const day = 86400
const mondayOf = (time: number) =>
  Math.floor(time / day) * day - ((new Date(time * 1000).getUTCDay() + 6) % 7) * day
// Use a leap year as the template so dates in March and later align on both
// sides of February 29. Weekly observations are aligned using ISO weeks.
export function slotFor(time: number, weekly: boolean) {
  if (weekly) {
    const monday = mondayOf(time)
    const year = new Date((monday + 3 * day) * 1000).getUTCFullYear()
    const first = mondayOf(Date.UTC(year, 0, 4) / 1000)
    return { year, slot: Math.round((monday - first) / (7 * day)) }
  }
  const d = new Date(time * 1000)
  const template = Date.UTC(2000, d.getUTCMonth(), d.getUTCDate())
  return { year: d.getUTCFullYear(), slot: (template - Date.UTC(2000, 0, 1)) / (day * 1000) }
}
export type SeasonPoint = { slot: number; time: number; close: number; change: number | null }
export type Season = { year: number; first: number; points: SeasonPoint[] }
export function seasonLines(bars: Bar[], weekly: boolean) {
  const result: Season[] = []
  let line: Season | undefined
  for (const bar of bars) {
    const { year, slot } = slotFor(bar.time, weekly)
    if (!line || line.year !== year) {
      line = { year, first: bar.close, points: [] }
      result.push(line)
    }
    const p = {
      slot,
      time: bar.time,
      close: bar.close,
      change: line.first > 0 ? (bar.close / line.first - 1) * 100 : null,
    }
    if (line.points.at(-1)?.slot === slot) line.points.pop()
    line.points.push(p)
  }
  return result
}
export type SeasonView = 'calendar' | 'ordinal'
export interface PlotPoint {
  slot: number
  value: number
  source: SeasonPoint
}
export type SeasonPlot = { year: number; points: PlotPoint[] }
export type AveragePoint = { slot: number; value: number; observations: number }
export function seasonPlot(
  years: Season[],
  hidden: readonly number[],
  percent: boolean,
  alignment: SeasonView,
  priorOnly: boolean,
) {
  const all = years.filter((s) => !hidden.includes(s.year))
  const series: SeasonPlot[] = all.map((s) => ({
    year: s.year,
    points: s.points.flatMap((point, i) => {
      const value = percent ? point.change : point.close
      return value === null || !Number.isFinite(value)
        ? []
        : [{ slot: alignment === 'calendar' ? point.slot : i, value, source: point }]
    }),
  }))
  const last = years.at(-1)?.year
  const slots = new Set<number>()
  const summary = new Map<number, AveragePoint>()
  let low = Infinity,
    high = -Infinity
  for (const line of series) {
    for (const p of line.points) {
      low = Math.min(low, p.value)
      high = Math.max(high, p.value)
      slots.add(p.slot)
      if (priorOnly && line.year === last) continue
      const mean = summary.get(p.slot) ?? { slot: p.slot, value: 0, observations: 0 }
      mean.observations++
      mean.value += (p.value - mean.value) / mean.observations
      summary.set(p.slot, mean)
    }
  }
  if (!slots.size) return null
  const mean = [...summary.values()].sort((a, b) => a.slot - b.slot)
  return { series, mean, low, high, slots: [...slots].sort((a, b) => a - b) }
}

const template = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
export function slotLabel(slot: number, weekly: boolean, align: SeasonView) {
  if (align === 'ordinal') return 'Bar ' + (slot + 1)
  if (weekly) return 'Week ' + (slot + 1)
  return template.format(Date.UTC(2000, 0, slot + 1))
}
