import { indices, isSymbol, names } from '../../shared/symbols.ts'
import type { DiscoveryProps } from './market.ts'

export type Labels = { sector: string; industry: string }
export type Industries = ReadonlyMap<string, Labels>
export const groupBy = ['category', 'sector', 'industry', 'none'] as const
export type MapGroup = (typeof groupBy)[number]
export const unlabeled = 'Unclassified'
export const batchSize = 10

// Classification and pricing have independent coverage. A paused quote
// feed must not hide the requested watchlist or its previously loaded labels.
export function industrySymbols(
  { lists, universe }: Pick<DiscoveryProps, 'lists' | 'universe'>,
  scope: string,
  needle = '',
) {
  const symbols = scope ? (lists.find((l) => l.name === scope)?.symbols ?? []) : universe
  return [...new Set(symbols)].filter(
    (s) =>
      isSymbol(s) && (s + ' ' + (names[s] ?? s)).toLowerCase().includes(needle.trim().toLowerCase()),
  )
}

// Deliberately separate from both the provider session and curated categories.
// These illustrative assignments have no coverage beyond the included demo.
export const sampleLabels = new Map<string, Labels>()
for (const [sector, industry, symbols] of [
  ['Technology', 'Semiconductors', 'NVDA AMD AVGO INTC MU ARM TSM AMAT'],
  ['Technology', 'Hardware', 'AAPL DELL CSCO'],
  ['Technology', 'Software', 'MSFT PLTR CRM ADBE ORCL PANW CRWD SNOW SOUN SHOP MSTR'],
  ['Communication', 'Internet platforms', 'META GOOGL GOOG'],
  ['Communication', 'Entertainment', 'NFLX DIS RBLX'],
  ['Consumer discretionary', 'Online retail', 'AMZN BABA'],
  ['Consumer discretionary', 'Automobiles', 'TSLA'],
  ['Consumer discretionary', 'Specialty retail', 'HD NKE'],
  ['Consumer staples', 'Retail', 'COST WMT'],
  ['Consumer staples', 'Beverages', 'KO PEP'],
  ['Financials', 'Banks', 'JPM BAC SOFI'],
  ['Financials', 'Capital markets', 'HOOD COIN GS'],
  ['Financials', 'Payments', 'V MA XYZ PYPL'],
  ['Financials', 'Insurance', 'BRK.B'],
  ['Healthcare', 'Pharmaceuticals', 'PFE JNJ LLY'],
  ['Industrials', 'Aerospace', 'BA RKLB GE'],
  ['Industrials', 'Machinery', 'CAT'],
  ['Industrials', 'Ground transportation', 'UBER'],
  ['Energy', 'Oil and gas', 'XOM'],
]) {
  for (const symbol of symbols.split(' ')) sampleLabels.set(symbol, { sector, industry })
}

export function readClassification(data: unknown, symbol: string): Labels {
  const r = data as (Partial<Labels> & { source?: string; symbol?: string }) | null
  function label(v: unknown): v is string {
    return typeof v === 'string' && v.length <= 100 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(v)
  }
  if (
    !isSymbol(symbol) ||
    r?.source !== 'aries' ||
    r.symbol !== symbol ||
    !label(r.sector) ||
    !label(r.industry)
  )
    throw Error('Company profile did not match this symbol. Loading stopped.')
  return { sector: r.sector.trim(), industry: r.industry.trim() }
}

export function profileBatch(symbols: string[], labels: Industries) {
  return [...new Set(symbols)]
    .filter((s) => isSymbol(s) && !indices.has(s) && !labels.has(s))
    .slice(0, batchSize)
}

export function mergeLabel(labels: Industries, symbol: string, value: Labels) {
  const prior = labels.get(symbol)
  if (prior?.sector === value.sector && prior.industry === value.industry) return labels
  const next = new Map(labels)
  next.delete(symbol)
  next.set(symbol, value)
  while (next.size > 500) next.delete(next.keys().next().value!)
  return next
}

export function groupedLabel(labels: Industries, symbol: string, field: keyof Labels) {
  return labels.get(symbol)?.[field] || unlabeled
}
