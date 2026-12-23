import {
  companySymbol,
  comparisonLimit,
  metrics,
  type Comparison,
  type ComparisonRow,
} from '../../shared/comparison.ts'
import type { Source, DataResponse } from '../../shared/model.ts'
import { checkReport, reportDates } from '../compare/model.ts'
import { activeRule } from './criteria.ts'
import { companyOf, type Query } from './market.ts'
import { ratioField, stockMetric, type StockRow } from './stockMetrics.ts'

export const ratioChunk = 5 * comparisonLimit
export type RatioRead = (symbols: string[], signal: AbortSignal) => Promise<DataResponse<Comparison>>
export type RatioSnapshot = {
  checked: number
  records: ComparisonRow[]
  more: boolean
  skipped: number
  at: number
}
export const freshRatios = (): RatioSnapshot => ({
  checked: 0,
  records: [],
  more: false,
  skipped: 0,
  at: 0,
})

// Dated reads deliberately ignore changing numeric thresholds, so adjusting a
// slider or receiving a new quote cannot start another provider request.
export function ratioSymbols(rows: StockRow[], search: string) {
  const text = search.trim().toUpperCase()
  return [
    ...new Set(
      rows
        .map((r) => r.symbol)
        .filter(
          (symbol) =>
            companySymbol(symbol) &&
            (!text || symbol.includes(text) || companyOf(symbol).toUpperCase().includes(text)),
        ),
    ),
  ].sort()
}
function waitForBudget(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, 1100)
    function stop() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', stop, { once: true })
  })
}
export async function readRatios(
  source: Source,
  symbols: string[],
  baseline: RatioSnapshot,
  read: RatioRead,
  signal: AbortSignal,
  progress: (r: RatioSnapshot) => void,
) {
  let current = baseline
  const limit = Math.min(symbols.length, baseline.checked + ratioChunk)
  while (current.checked < limit) {
    signal.throwIfAborted()
    if (source === 'aries' && current.checked > baseline.checked) await waitForBudget(signal)
    signal.throwIfAborted()
    const batch = symbols.slice(current.checked, Math.min(current.checked + comparisonLimit, limit))
    const response = await read(batch, signal)
    signal.throwIfAborted()
    const { at, data } = checkReport(response, source, 'ratios', batch)
    if (source === 'aries' && at > Date.now() / 1000 + 60)
      throw Error('A calculation has an invalid retrieval time.')
    current = {
      checked: current.checked + batch.length,
      records: [...current.records, ...data.rows],
      more: current.more || data.more,
      skipped: current.skipped + data.skipped,
      at,
    }
    progress(current)
  }
  return current
}
export function ratioDates(records: ComparisonRow[], date: string) {
  const { groups, dates, preferred: best } = reportDates({ rows: records })
  dates.reverse()
  const selected = date || best
  return {
    dates,
    best,
    selected,
    observations: groups.get(selected) ?? new Map<string, ComparisonRow>(),
  }
}

export function joinRatios(rows: StockRow[], observations: Map<string, ComparisonRow>) {
  if (!observations.size) return rows
  return rows.map((row) => {
    const report = observations.get(row.symbol)
    if (!report) return row
    // The supplemental feed must never replace a quote or local snapshot field.
    const merged = { ...row.metrics }
    for (const [key] of metrics.ratios) merged[key] = report.values[key] ?? null
    return { ...row, metrics: merged }
  })
}
export function ratioCoverage(rows: StockRow[], observations: Map<string, ComparisonRow>, query: Query) {
  const active = query.rules.filter((r) => ratioField(r.field) && activeRule(r))
  return rows.filter(
    (row) =>
      observations.has(row.symbol) && active.every((rule) => stockMetric(row, rule.field) !== null),
  ).length
}
