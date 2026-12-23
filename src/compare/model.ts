import {
  comparisonRows,
  comparisonWindow,
  metrics,
  companySymbol,
  peerLimit,
  permittedValue,
  type Comparison,
  type ComparisonFeed,
  type ComparisonMetric,
  type ComparisonRow,
} from '../../shared/comparison.ts'
import type { DataResponse, Source } from '../../shared/model.ts'
import { historyDate } from '../../shared/optionHistory.ts'
import { tradingDay } from '../../shared/sessions.ts'

export function checkReport(
  reply: DataResponse<Comparison>,
  source: Source,
  feed: ComparisonFeed,
  symbols: string[],
) {
  const d = reply?.data
  const fail = (): never => {
    throw Error('The comparison response does not match your request.')
  }
  if (
    !d ||
    reply.source !== source ||
    !Number.isSafeInteger(reply.at) ||
    reply.at <= 0 ||
    reply.at > 1e11 ||
    d.feed !== feed ||
    !Array.isArray(d.symbols) ||
    d.symbols.length !== symbols.length ||
    symbols.some((s, i) => d.symbols[i] !== s) ||
    !historyDate(d.through) ||
    d.through > tradingDay(reply.at) ||
    d.from !== comparisonWindow(feed, d.through) ||
    typeof d.more !== 'boolean' ||
    !Number.isSafeInteger(d.skipped) ||
    d.skipped < 0 ||
    !Array.isArray(d.peers) ||
    !Array.isArray(d.rows) ||
    d.rows.length > comparisonRows
  )
    fail()
  if (feed === 'peers') {
    if (
      d.rows.length ||
      d.peers.length > peerLimit ||
      d.peers.some((p) => !companySymbol(p) || symbols.includes(p)) ||
      new Set(d.peers).size !== d.peers.length
    )
      fail()
  } else {
    if (d.peers.length) fail()
    const seen = new Set<string>()
    for (const row of d.rows) {
      if (
        !row ||
        !symbols.includes(row.ticker) ||
        !historyDate(row.date) ||
        row.date > d.through ||
        (d.from && row.date < d.from) ||
        !row.values ||
        typeof row.values !== 'object'
      )
        fail()
      const key = row.ticker + '|' + row.date
      if (seen.has(key)) fail()
      seen.add(key)
      for (const field of metrics[feed]) {
        const v = row.values[field[0]]
        if (v !== null && !permittedValue(field, v)) fail()
      }
    }
  }
  return reply
}
export function reportDates(data: Pick<Comparison, 'rows'>) {
  const groups = new Map<string, Map<string, ComparisonRow>>()
  for (const r of data.rows) {
    const rows = groups.get(r.date) ?? new Map<string, ComparisonRow>()
    rows.set(r.ticker, r)
    groups.set(r.date, rows)
  }
  const dates = [...groups.keys()].sort()
  // Latest date among those with the greatest coverage. No carrying stale rows forward.
  const preferred = dates.reduce(
    (best, date) => (!best || groups.get(date)!.size >= groups.get(best)!.size ? date : best),
    '',
  )
  return { groups, dates, preferred }
}
const numbers = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 })
const shares = new Intl.NumberFormat('en-US')
const precise = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 9 })
const units = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
export function formatValue(metric: ComparisonMetric, value?: number | null, compact = false) {
  if (value == null || !Number.isFinite(value)) return '—'
  if (metric[2] === 'shares' || metric[2] === 'amount')
    return compact ? units.format(value) : shares.format(value)
  if (metric[2] === 'raw' || metric[2] === 'value') return precise.format(value)
  const label = metric[2] === 'days' ? ' d' : metric[2] === 'percent' ? '%' : '×'
  return numbers.format(value) + label
}
export function barBounds(values: (number | null | undefined)[]) {
  const numbers = values.filter((n): n is number => n != null && Number.isFinite(n))
  const min = Math.min(0, ...numbers)
  const max = Math.max(0, ...numbers)
  const scale = (value: number) => ((value - min) * 100) / (max - min || 1)
  const zero = scale(0)
  return {
    zero,
    rect: (v: number) => ({
      left: Math.min(zero, scale(v)) + '%',
      width: Math.abs(zero - scale(v)) + '%',
    }),
  }
}
