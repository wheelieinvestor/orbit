import type { Bar } from '../../shared/model.ts'
import { calculate, lower, maximum, newStudy, type Indicator, type Selection } from './indicators.ts'

export const descriptions = {
  bb: 'Envelope around the simple moving average of closes. Each outer line is the middle line plus or minus the selected number of standard deviations.',
  dc: 'Highest high, midpoint and lowest low in the rolling window. The chart includes the latest bar. The breakout check uses the previous window.',
  rsi: 'Relative strength index compares smoothed gains with smoothed losses. The scale runs from 0 to 100.',
  atr: 'Average true range smooths the largest of the high-low span and the distances from the previous close to each extreme. Values are in price units.',
  rvol: 'Volume divided by average volume over this many bars, including the bar itself. A ratio of 2 means twice that average.',
}
type Featured = keyof typeof descriptions
const featured = Object.keys(descriptions) as Featured[]

export function addDescribedStudies(active: Selection[], wanted: Indicator[]) {
  const result = active.slice()
  for (const id of wanted) {
    const i = result.findIndex((s) => s.id === id)
    if (i >= 0) {
      if (result[i].hidden) result[i] = { ...result[i], hidden: undefined }
      continue
    }
    if (result.filter((s) => lower(s.id) === lower(id)).length >= maximum(id)) return null
    result.push(newStudy(id))
  }
  return result
}
export type Highlight = {
  time: number
  kind: 'breakout' | 'breakdown' | 'range' | 'volume' | 'rsi'
  label: string
}
// Compare closes with the preceding window only. Adding the current high to
// that window before comparison would make a close breakout impossible.
export function describeBars(bars: Bar[], active: Selection[]) {
  const volume = bars.some((b) => b.volume !== null && b.volume > 0)
  const series = featured
    .filter((id) => id !== 'rvol' || volume)
    .map((id) => {
      const item = active.find((s) => s.id === id)
      const setting = item ?? newStudy(id)
      const data = calculate(bars, setting)
      return { ...data, id, shown: !!item && !item.hidden }
    })
  const n = bars.length
  const at = (id: Featured, line: number, i: number) =>
    series.find((s) => s.id === id)?.lines[line].values[i]
  const channel = series.find((s) => s.id === 'dc')!.period
  const events: Highlight[] = []
  for (let i = n - 1; i >= Math.max(1, n - 5); i--) {
    const { time, close, high, low } = bars[i]
    const top = at('dc', 0, i - 1),
      bottom = at('dc', 2, i - 1)
    if (top !== undefined && close > top)
      events.push({ kind: 'breakout', time, label: 'Close above the previous ' + channel + '-bar high' })
    if (bottom !== undefined && close < bottom)
      events.push({ kind: 'breakdown', time, label: 'Close below the previous ' + channel + '-bar low' })
    const atr = at('atr', 0, i - 1)
    const tr = Math.max(high, bars[i - 1].close) - Math.min(low, bars[i - 1].close)
    if (atr !== undefined && atr > 0 && tr >= atr * 2)
      events.push({
        kind: 'range',
        time,
        label: 'True range ' + (tr / atr).toFixed(2) + '× the previous ATR',
      })
    const relative = at('rvol', 0, i)
    if (relative !== undefined && Number.isFinite(relative) && relative >= 2)
      events.push({
        kind: 'volume',
        time,
        label: 'Volume ' + relative.toFixed(2) + '× its moving average',
      })
    const rsi = at('rsi', 0, i),
      earlier = at('rsi', 0, i - 1)
    if (rsi !== undefined && earlier !== undefined) {
      if (earlier < 70 && rsi >= 70)
        events.push({ kind: 'rsi', time, label: 'RSI reached or crossed above 70' })
      if (earlier > 30 && rsi <= 30)
        events.push({ kind: 'rsi', time, label: 'RSI reached or crossed below 30' })
    }
  }
  return { series, events }
}
