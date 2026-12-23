import { monthsBefore, validDate } from '../../shared/economy.ts'
import type { LocalSeries } from './economicLibrary.ts'

export const periods = ['Original dates', 'Monthly', 'Quarterly', 'Annual'] as const
export const methods = ['Average', 'Sum', 'End of period'] as const
export const transforms = [
  'Level',
  'Change',
  'Change from year ago',
  'Percent change',
  'Percent from year ago',
  'Index to 100',
  'Natural log',
  'Log change',
  'Annualized growth',
  'Annualized log change',
] as const
export const ranges = ['Max', '1Y', '5Y', '10Y', 'Custom'] as const
export const alignments = ['All dates', 'Both reported'] as const
export type Format = {
  period: (typeof periods)[number]
  method: (typeof methods)[number]
  transform: (typeof transforms)[number]
  range: (typeof ranges)[number]
  start: string
  end: string
  alignment: (typeof alignments)[number]
}
export const defaultFormat: Format = {
  period: 'Original dates',
  method: 'Average',
  transform: 'Level',
  range: 'Max',
  start: '',
  end: '',
  alignment: 'All dates',
}
type Period = Format['period']
type Bucket = { key: string; date: string; count: number; missing: number; value: number | null }
const cadence: Record<Period, number> = { 'Original dates': 0, Monthly: 12, Quarterly: 4, Annual: 1 }
const earlierYear = (key: string) => String(Number(key.slice(0, 4)) - 1) + key.slice(4)
function bin(date: string, frequency: Period) {
  if (frequency === 'Original dates') return date
  const month = Number(date.slice(5, 7)) - 1
  const first = frequency === 'Annual' ? 0 : frequency === 'Quarterly' ? month - (month % 3) : month
  return date.slice(0, 4) + '-' + String(first + 1).padStart(2, '0') + '-01'
}
function label(key: string, frequency: Period) {
  if (frequency === 'Annual') return key.slice(0, 4)
  if (frequency === 'Quarterly') return key.slice(0, 4) + ' Q' + Math.ceil(Number(key.slice(5, 7)) / 3)
  if (frequency === 'Monthly') return key.slice(0, 7)
  return key
}
const finite = (n: number) => (Number.isFinite(n) ? n : null)
function group(series: LocalSeries, f: Format, from: string, through: string) {
  const buckets = new Map<string, Bucket>()
  const initial = bin(from, f.period)
  for (const { date, value } of series.rows) {
    if (date > through) break
    const key = bin(date, f.period)
    // Keep earlier bins for lag calculations. Clip the first displayed bin
    // itself so it never absorbs observations outside the selected range.
    if (key === initial && date < from) continue
    const entry = buckets.get(key) ?? { key, date, count: 0, missing: 0, value: null }
    entry.date = date
    if (value === null) entry.missing++
    else entry.count++
    if (f.period === 'Original dates' || f.method === 'End of period') entry.value = value
    else if (value !== null) entry.value = (entry.value ?? 0) + value
    buckets.set(key, entry)
  }
  if (f.period !== 'Original dates' && f.method === 'Average')
    for (const bucket of buckets.values()) if (bucket.value !== null) bucket.value /= bucket.count
  return buckets
}
function transform(
  mode: Format['transform'],
  value: number | null,
  prev: number | null,
  perYear: number,
) {
  if (value === null) return null
  if (mode === 'Level' || mode === 'Index to 100') return value
  if (mode === 'Natural log') return value > 0 ? Math.log(value) : null
  if (prev === null) return null
  if (mode === 'Change' || mode === 'Change from year ago') return finite(value - prev)
  if (mode === 'Percent change' || mode === 'Percent from year ago')
    return prev === 0 ? null : finite(((value - prev) / prev) * 100)
  if (value <= 0 || prev <= 0) return null
  const log = Math.log(value / prev)
  if (mode === 'Log change') return finite(100 * log)
  if (!perYear) return null
  return finite(100 * (mode === 'Annualized growth' ? Math.expm1(log * perYear) : log * perYear))
}
type Sample = Bucket & { result: number | null }
function prepare(series: LocalSeries, f: Format, from: string, through: string) {
  const groups = group(series, f, from, through)
  const output = new Map<string, Sample>()
  const perYear = cadence[f.period]
  let prior: number | null = null
  for (const bucket of groups.values()) {
    const k = bucket.key
    const lag = f.transform.endsWith('year ago')
      ? earlierYear(k)
      : perYear
        ? monthsBefore(k, 12 / perYear)
        : ''
    const prev = lag ? (groups.get(lag)?.value ?? null) : prior
    prior = bucket.value
    if (bucket.date < from) continue
    output.set(k, { ...bucket, result: transform(f.transform, bucket.value, prev, perYear) })
  }
  return output
}
function unit(s: LocalSeries, f: Format) {
  if (f.transform === 'Index to 100') return 'index'
  if (f.transform === 'Natural log') return 'ln'
  if (f.transform === 'Level') return s.unit
  if (f.transform.startsWith('Change')) return s.unit === '%' ? 'percentage points' : s.unit
  return '%'
}
export type StudyRow = {
  key: string
  label: string
  primary?: Sample
  secondary?: Sample
  gap: boolean
}
export function studySeries(a: LocalSeries, b: LocalSeries | undefined, f: Format) {
  if (a.id === b?.id) throw Error('Choose two different series.')
  const available = [a, b].flatMap((s) => (s ? [s.rows[0].date, s.rows.at(-1)!.date] : [])).sort()
  const custom = f.range === 'Custom'
  const through = custom && f.end ? f.end : available.at(-1)!
  const from =
    custom && f.start
      ? f.start
      : custom || f.range === 'Max'
        ? available[0]
        : monthsBefore(through, Number.parseInt(f.range, 10) * 12)
  if (!validDate(from) || !validDate(through) || from > through)
    throw Error('Choose valid dates with From on or before Through.')
  if (!cadence[f.period] && f.transform.startsWith('Annualized'))
    throw Error('Choose monthly, quarterly or annual aggregation for an annualized change.')
  const primary = prepare(a, f, from, through)
  const secondary = b ? prepare(b, f, from, through) : undefined
  const keys = [...new Set([...primary.keys(), ...(secondary?.keys() ?? [])])].sort()
  const unitA = unit(a, f),
    unitB = b ? unit(b, f) : ''
  const together = !b || (!!unitA && unitA === unitB && f.transform !== 'Natural log')
  const rows: StudyRow[] = []
  let base: { label: string; a: number; b: number } | undefined
  let skipped = false
  let pairs = 0
  const perYear = cadence[f.period]
  for (const k of keys) {
    const x = primary.get(k),
      y = secondary?.get(k)
    if (f.transform === 'Index to 100') {
      if (!base && x?.value != null && x.value > 0 && (!b || (y?.value != null && y.value > 0)))
        base = { label: label(k, f.period), a: x.value, b: y?.value ?? 1 }
      if (x) x.result = base && x.value !== null ? finite((100 * x.value) / base.a) : null
      if (y) y.result = base && y.value !== null ? finite((100 * y.value) / base.b) : null
    }
    const pair = x?.result != null && y?.result != null
    if (pair) pairs++
    if (b && f.alignment === 'Both reported' && !pair) {
      skipped = true
      continue
    }
    const prev = rows.at(-1)
    const gap = skipped || (!!perYear && !!prev && monthsBefore(k, 12 / perYear) !== prev.key)
    rows.push({ key: k, label: label(k, f.period), primary: x, secondary: y, gap })
    skipped = false
  }
  if (!keys.length) throw Error('No reference dates in this range.')
  if (f.transform === 'Index to 100' && !base)
    throw Error(
      'Index to 100 requires a positive starting value on the same visible date for each series.',
    )
  if (!rows.length)
    throw Error('No common values. Try All dates, a longer range or a calendar aggregation.')
  const hasA = rows.some((r) => r.primary?.result != null),
    hasB = rows.some((r) => r.secondary?.result != null)
  return {
    rows,
    a,
    b,
    format: f,
    unitA,
    unitB,
    together,
    from,
    through,
    base: base?.label,
    pairs,
    hasA,
    hasB,
  }
}
export type LocalStudy = ReturnType<typeof studySeries>

function cell(value: string | number | null | undefined) {
  if (value == null) return ''
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''
  const text = value.replace(/[\t\r\n]/g, ' ')
  const safe = /^\s*[=+@-]/.test(text) ? "'" + text : text
  return /[",]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe
}

export function exportStudy(s: LocalStudy) {
  if (!s.hasA && !s.hasB) return ''
  const f = s.format
  const headers = ['period', 'series_a', 'unit_a', 'value_a', 'date_a', 'reported_a', 'missing_a']
  if (s.b) headers.push('series_b', 'unit_b', 'value_b', 'date_b', 'reported_b', 'missing_b')
  headers.push(
    'aggregation',
    'method',
    'transform',
    'alignment',
    'from',
    'through',
    'index_base',
    'source',
  )
  const lines = [headers.join(',')]
  for (const r of s.rows) {
    const data = (series: LocalSeries, u: string, p?: Sample) => [
      series.id,
      u,
      p?.result,
      p?.date,
      p?.count,
      p?.missing,
    ]
    const row = [
      r.label,
      ...data(s.a, s.unitA, r.primary),
      ...(s.b ? data(s.b, s.unitB, r.secondary) : []),
      f.period,
      f.period === 'Original dates' ? '' : f.method,
      f.transform,
      s.b ? f.alignment : '',
      s.from,
      s.through,
      s.base,
      'Local CSV - unverified',
    ]
    lines.push(row.map(cell).join(','))
  }
  return lines.join('\r\n') + '\r\n'
}
