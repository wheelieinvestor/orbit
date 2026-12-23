import type { Source } from './model.ts'

export const datasets = {
  'treasury-yields': 'Treasury yields',
  inflation: 'Inflation',
  'inflation-expectations': 'Inflation expectations',
} as const
export const windows = { '3m': 3, '1y': 12, '3y': 36, '5y': 60 } as const
export type Dataset = keyof typeof datasets
export type WindowSize = keyof typeof windows
export type Unit = '%' | 'index' | 'bp' | 'reported'
export type Metric = { id: string; label: string; unit: Unit; note?: string }
export type Observation = { date: string; values: Record<string, number> }
export type Economy = {
  source: Source
  series: Dataset
  range: WindowSize
  from: string
  to: string
  checked: number
  rows: Observation[]
  truncated: boolean
}
export const yields: Metric[] = [
  '1Month',
  '3Month',
  '6Month',
  '1Year',
  '2Year',
  '3Year',
  '5Year',
  '7Year',
  '10Year',
  '20Year',
  '30Year',
].map((term) => ({
  id: 'yield' + term,
  label: term.replace('Month', 'M').replace('Year', 'Y'),
  unit: '%',
}))
export const metrics: Record<Dataset, Metric[]> = {
  'treasury-yields': [
    ...yields,
    {
      id: 'tenTwo',
      label: '10Y − 2Y',
      unit: 'bp',
      note: '10-year yield minus 2-year yield on the same reference date, in basis points.',
    },
    {
      id: 'tenThree',
      label: '10Y − 3M',
      unit: 'bp',
      note: '10-year yield minus 3-month yield on the same reference date, in basis points.',
    },
  ],
  inflation: [
    {
      id: 'cpiYearOverYear',
      label: 'CPI YoY',
      unit: '%',
      note: 'Year-over-year inflation rate supplied by Aries.',
    },
    {
      id: 'cpiCoreYoY',
      label: 'Core CPI YoY',
      unit: '%',
      note: 'Calculated from core CPI index levels exactly one year apart.',
    },
    {
      id: 'pceYoY',
      label: 'PCE YoY',
      unit: '%',
      note: 'Calculated from PCE index levels exactly one year apart.',
    },
    {
      id: 'pceCoreYoY',
      label: 'Core PCE YoY',
      unit: '%',
      note: 'Calculated from core PCE index levels exactly one year apart.',
    },
    { id: 'cpi', label: 'CPI', unit: 'index' },
    { id: 'cpiCore', label: 'Core CPI', unit: 'index' },
    { id: 'pce', label: 'PCE', unit: 'index' },
    { id: 'pceCore', label: 'Core PCE', unit: 'index' },
    {
      id: 'pceSpending',
      label: 'PCE spending',
      unit: 'reported',
      note: 'Aries does not specify a monetary scale for PCE spending. Figures use the provider’s original units.',
    },
  ],
  'inflation-expectations': [
    { id: 'market5Year', label: 'Market 5Y', unit: '%' },
    { id: 'market10Year', label: 'Market 10Y', unit: '%' },
    { id: 'forwardYears5To10', label: 'Forward 5Y–10Y', unit: '%' },
    { id: 'model1Year', label: 'Model 1Y', unit: '%' },
    { id: 'model5Year', label: 'Model 5Y', unit: '%' },
    { id: 'model10Year', label: 'Model 10Y', unit: '%' },
    { id: 'model30Year', label: 'Model 30Y', unit: '%' },
  ],
}
export const preferred: Record<Dataset, [string, string]> = {
  'treasury-yields': ['yield10Year', 'yield2Year'],
  inflation: ['cpiYearOverYear', 'cpiCoreYoY'],
  'inflation-expectations': ['market5Year', 'market10Year'],
}
export const validDate = (date: unknown): date is string =>
  typeof date === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(date) &&
  Number.isFinite(Date.parse(date)) &&
  new Date(date).toISOString().slice(0, 10) === date
export function monthsBefore(end: string, n: number) {
  const d = new Date(end)
  const m = d.getUTCMonth() - n
  const max = new Date(Date.UTC(d.getUTCFullYear(), m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(d.getUTCFullYear(), m, Math.min(d.getUTCDate(), max)))
    .toISOString()
    .slice(0, 10)
}
export function span(series: Dataset, range: WindowSize, to: string) {
  const from = monthsBefore(to, windows[range])
  return { from, to, readFrom: series === 'inflation' ? monthsBefore(from, 12) : from }
}
// Keep gaps explicit. Neither a comparison nor an annual change may borrow
// a value from an earlier date if the requested date has no observation.
export function derive(
  series: Dataset,
  raw: Map<string, Record<string, number>>,
  from: string,
  to: string,
): Observation[] {
  const rows: Observation[] = []
  for (const [date, values] of raw) {
    if (date < from || date > to) continue
    const result = { ...values }
    if (series === 'treasury-yields' && values.yield10Year != null) {
      if (values.yield2Year != null) result.tenTwo = 100 * (values.yield10Year - values.yield2Year)
      if (values.yield3Month != null) result.tenThree = 100 * (values.yield10Year - values.yield3Month)
    }
    if (series === 'inflation') {
      const last = raw.get(Number(date.slice(0, 4)) - 1 + date.slice(4))
      for (const field of ['cpiCore', 'pce', 'pceCore']) {
        if (last && last[field] > 0 && values[field] > 0) {
          const growth = (values[field] / last[field] - 1) * 100
          if (Number.isFinite(growth)) result[field + 'YoY'] = growth
        }
      }
    }
    if (Object.keys(result).length) rows.push({ date, values: result })
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date))
}
export function delta(current?: number, previous?: number, unit: Unit = '%') {
  if (current == null || previous == null) return null
  return (current - previous) * (unit === '%' ? 100 : 1)
}
