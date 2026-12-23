import { metrics, type ComparisonRow } from '../../shared/comparison.ts'
import type { Bar } from '../../shared/model.ts'
import { completedSession, openDate } from '../../shared/sessions.ts'
import { formatValue } from '../compare/model.ts'

export const technical = {
  close: 'Session close',
  trend: 'Trend alignment',
  month: '20-session change %',
  volume: 'Volume / prior 20',
  range: '52-week position %',
} as const
type Technical = keyof typeof technical
type Fundamental = (typeof metrics.ratios)[number][0]
export type Point = Technical | Fundamental
export const labels = Object.fromEntries([
  ...Object.entries(technical),
  ...metrics.ratios.map(([key, name]) => [key, name]),
]) as Record<Point, string>
export const points = Object.keys(labels) as Point[]
export type Condition = { mode: 'above' | 'below' | 'inside'; value: number; end?: number }
export type Criterion = { point: Point; up?: Condition; down?: Condition; mark?: boolean }
export type Scorecard = { name: string; rows: Criterion[] }
export type Scores = { selected: string; groups: Scorecard[] }
export const limit = 10
const data = (...keys: Point[]): Criterion[] => keys.map((point) => ({ point }))
export function defaults(): Scorecard[] {
  return [
    {
      name: 'Growth',
      rows: [
        ...data('earningsPerShare', 'priceToEarnings', 'priceToSales', 'returnOnEquity'),
        { point: 'trend', up: { mode: 'above', value: 2 }, down: { mode: 'below', value: 2 } },
        { point: 'month', up: { mode: 'above', value: 0 }, down: { mode: 'below', value: 0 } },
      ],
    },
    {
      name: 'Income',
      rows: data('dividendYield', 'freeCashFlow', 'debtToEquity', 'cash', 'current', 'close'),
    },
    { name: 'Technical', rows: data('close', 'trend', 'month', 'volume', 'range') },
  ]
}
export function groupName(name: string, groups: Scorecard[], ignore = -1) {
  const value = name.trim().replace(/\s+/g, ' ')
  return value.length > 0 &&
    value.length <= 28 &&
    !groups.some((g, i) => i !== ignore && g.name.toLowerCase() === value.toLowerCase())
    ? value
    : null
}
export function condition(value: unknown): Condition | undefined {
  if (!value || typeof value !== 'object') return
  const c = value as Condition
  if (!Number.isFinite(c.value)) return
  if (c.mode === 'above' || c.mode === 'below') return { mode: c.mode, value: c.value }
  if (c.mode === 'inside' && c.end !== undefined && Number.isFinite(c.end) && c.value <= c.end)
    return { mode: c.mode, value: c.value, end: c.end }
}
export function parseScores(value: unknown): Scores {
  const defaultsList = defaults()
  const groups = defaults()
  const input = value as Partial<Scores> | null
  const seen = new Set<string>()
  if (input && Array.isArray(input.groups))
    for (const g of input.groups.slice(0, limit)) {
      if (!g || typeof g.name !== 'string' || !Array.isArray(g.rows)) continue
      const index = defaultsList.findIndex((d) => d.name === g.name)
      const name = groupName(g.name, groups, index)
      if (!name || seen.has(name)) continue
      const rows: Criterion[] = []
      for (const r of g.rows.slice(0, points.length)) {
        if (!r || !points.includes(r.point) || rows.some((row) => row.point === r.point)) continue
        rows.push({
          point: r.point,
          up: condition(r.up),
          down: condition(r.down),
          mark: r.mark === true,
        })
      }
      if (rows.length) {
        seen.add(name)
        if (index >= 0) groups[index] = { name, rows }
        else if (groups.length < limit) groups.push({ name, rows })
      }
    }
  return { groups, selected: groups.find((g) => g.name === input?.selected)?.name ?? groups[0].name }
}
function hit(c: Condition | undefined, v: number) {
  if (!c) return false
  return c.mode === 'above'
    ? v > c.value
    : c.mode === 'below'
      ? v < c.value
      : v >= c.value && v <= (c.end ?? -Infinity)
}
export function grade(r: Criterion, v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return 'missing'
  const up = hit(r.up, v),
    down = hit(r.down, v)
  if (up && down) return 'overlap'
  return up ? 'up' : down ? 'down' : 'neutral'
}
function date(b: Bar) {
  return new Date(b.time * 1000).toISOString().slice(0, 10)
}
// Require consecutive scheduled trading dates. Never count holidays, stale
// closes, missing sessions or the forming candle as completed observations.
export function completeDays(bars: Bar[], at: number) {
  const day = completedSession(at)
  let expected = day
  const sample: Bar[] = []
  for (let i = bars.length - 1; i >= 0 && sample.length < 252; i--) {
    const b = bars[i]
    if (!Number.isSafeInteger(b.time) || b.time <= 0 || b.time > 1e11) break
    const d = date(b)
    if (d > day) continue
    if (
      d !== expected ||
      ![b.close, b.high, b.low, b.open].every((v) => Number.isFinite(v) && v > 0) ||
      b.high < Math.max(b.close, b.open) ||
      b.low > Math.min(b.close, b.open)
    )
      break
    sample.push(b)
    let prev = Date.parse(d + 'T00:00Z')
    do {
      prev -= 86400000
      expected = new Date(prev).toISOString().slice(0, 10)
    } while (!openDate(expected))
  }
  return sample.reverse()
}
export function phaseValues(bars: Bar[], fundamentals?: ComparisonRow) {
  const close = bars.at(-1)?.close
  const n = bars.length
  const result: Partial<Record<Point, number | null>> = { ...(fundamentals?.values ?? {}) }
  if (!n || close == null) return result
  result.close = close
  if (n >= 21) {
    result.month = (close / bars[n - 21].close - 1) * 100
    const prev = bars.slice(-21, -1).map((b) => b.volume)
    const sum = prev.reduce<number>((t, v) => t + (v ?? 0), 0)
    const latest = bars[n - 1].volume
    if (
      sum > 0 &&
      latest != null &&
      latest >= 0 &&
      Number.isFinite(latest) &&
      prev.every((v) => v != null && Number.isFinite(v) && v >= 0)
    )
      result.volume = latest / (sum / 20)
  }
  if (n >= 200)
    result.trend = [20, 50, 100, 200].filter(
      (len) => close > bars.slice(-len).reduce((total, b) => total + b.close, 0) / len,
    ).length
  if (n >= 252) {
    const year = bars.slice(-252)
    const hi = Math.max(...year.map((b) => b.high)),
      lo = Math.min(...year.map((b) => b.low))
    if (hi > lo) result.range = ((close - lo) / (hi - lo)) * 100
  }
  return result
}
export function displayScore(key: Point, v: number | null | undefined) {
  if (v == null || !Number.isFinite(v)) return '—'
  const metric = metrics.ratios.find((m) => m[0] === key)
  if (metric) return formatValue(metric, v, true)
  if (key === 'trend') return v + ' / 4'
  return v.toFixed(2) + (key === 'volume' ? '×' : key === 'month' || key === 'range' ? '%' : '')
}
