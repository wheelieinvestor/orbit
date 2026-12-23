import {
  comparisonRows,
  comparisonWindow,
  companySymbol,
  metrics,
  demoPeers,
  permittedValue,
  reports,
  validBasket,
  peerLimit,
  type Comparison,
  type ComparisonRow,
  type ComparisonReport,
} from '../../shared/comparison.ts'
import { historyDate } from '../../shared/optionHistory.ts'
import { openDate, tradingDay } from '../../shared/sessions.ts'
import { DEMO_TIME } from './demo.ts'
import { names } from '../../shared/symbols.ts'

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
function parse(q: URLSearchParams, source: 'demo', at: number): Comparison {
  const symbols = (q.get('symbols') ?? '').split(',')
  const feed = q.get('feed') === 'peers' ? 'peers' : reports.find((f) => f === q.get('feed'))
  if (
    q.size !== 3 ||
    q.get('source') !== source ||
    !feed ||
    !validBasket(symbols) ||
    (feed === 'peers' && symbols.length !== 1)
  )
    throw new Error('input')
  const through = tradingDay(at)
  return {
    feed,
    symbols,
    from: comparisonWindow(feed, through),
    through,
    peers: [],
    rows: [],
    skipped: 0,
    more: false,
  }
}
function readRow(input: unknown, report: ComparisonReport, request: Comparison): ComparisonRow | null {
  if (!record(input)) return null
  const date = report === 'interest' ? input.settlementDate : input.date
  if (
    !companySymbol(input.ticker) ||
    !request.symbols.includes(input.ticker) ||
    !historyDate(date) ||
    date > request.through ||
    (request.from && date < request.from)
  )
    return null
  const values: ComparisonRow['values'] = {}
  for (const field of metrics[report]) {
    const key = field[0]
    const v = input[key]
    values[key] = permittedValue(field, v) ? v : null
  }
  if (report === 'volume') {
    const { shortVolume: short, totalVolume: total } = values
    if (short != null && total != null && short > total) return null
    // Calculate the fraction in percentage points. The provider's ratio
    // field does not specify a scale, so never infer that scale from its size.
    values.shortShare = total && short != null ? (short / total) * 100 : null
    for (const key of ['exemptVolume', 'nonExemptVolume'] as const)
      if (short != null && (values[key] ?? 0) > short) values[key] = null
  }
  if (Object.values(values).every((x) => x === null)) return null
  return { date, ticker: input.ticker, values }
}
function normalize(request: Comparison, raw: unknown): Comparison {
  if (!record(raw) || raw.error != null || raw.errors != null || raw.success === false)
    throw new Error('shape')
  if (raw.status !== undefined && raw.status !== 'OK') throw new Error('unavailable')
  const report = request.feed
  if (report === 'peers') {
    if (
      !Array.isArray(raw.peers) ||
      raw.peers.length > 1000 ||
      (raw.symbol != null && raw.symbol !== request.symbols[0])
    )
      throw new Error('shape')
    const matched = [...new Set(raw.peers.filter(companySymbol).filter((s) => s !== request.symbols[0]))]
    return {
      ...request,
      peers: matched.slice(0, peerLimit),
      skipped: raw.peers.length - matched.length,
      more: matched.length > peerLimit,
    }
  }
  if (!Array.isArray(raw.results) || raw.results.length > comparisonRows) throw new Error('shape')
  const keyed = new Map<string, ComparisonRow | null>()
  for (const input of raw.results) {
    const row = readRow(input, report, request)
    if (!row) continue
    const key = row.ticker + '|' + row.date
    // Never choose arbitrarily between conflicting measurements on one date.
    if (keyed.has(key)) {
      if (JSON.stringify(keyed.get(key)) !== JSON.stringify(row)) keyed.set(key, null)
    } else keyed.set(key, row)
  }
  const rows = [...keyed.values()].filter((r): r is ComparisonRow => !!r)
  if (!rows.length && raw.results.length) throw new Error('shape')
  return {
    ...request,
    rows,
    skipped: raw.results.length - rows.length,
    more: !!raw.nextUrl || raw.results.length === comparisonRows,
  }
}
export function demoComparison(q: URLSearchParams): Comparison {
  const request = parse(q, 'demo', DEMO_TIME)
  const feed = request.feed
  if (feed === 'peers')
    return normalize(request, {
      peers: demoPeers(request.symbols[0]),
    })
  const results = []
  for (const ticker of request.symbols) {
    if (!Object.hasOwn(names, ticker)) continue
    const seed = [...ticker].reduce((n, c) => (n * 37 + c.charCodeAt(0)) % 541, 1)
    for (let i = 0; i < (feed === 'ratios' ? 1 : feed === 'volume' ? 32 : 10); i++) {
      const date = new Date(
        Date.parse(request.through) - 86400000 * (feed === 'interest' ? 17 * i + 12 : i + 1),
      )
        .toISOString()
        .slice(0, 10)
      if (!openDate(date)) continue
      const phase = Math.cos(seed + i * 0.7)
      const totalVolume = Math.round((16 + seed / 5 + phase * 4) * 1e6)
      if (feed === 'interest') {
        const shortInterest = Math.round((27 + seed / 4 + phase * 7) * 1e6)
        const avgDailyVolume = Math.round((11 + seed / 12 + phase * 2) * 1e6)
        results.push({
          ticker,
          settlementDate: date,
          shortInterest,
          avgDailyVolume,
          daysToCover: shortInterest / avgDailyVolume,
        })
      } else if (feed === 'volume') {
        const shortVolume = Math.round(totalVolume * (0.33 + (seed % 8) / 100 + phase * 0.09))
        const exemptVolume = Math.round(shortVolume * 0.02)
        results.push({
          ticker,
          date,
          totalVolume,
          shortVolume,
          exemptVolume,
          nonExemptVolume: shortVolume - exemptVolume,
        })
      } else
        results.push({
          ticker,
          date,
          priceToEarnings: 12 + seed / 9,
          priceToBook: 3 + seed / 34,
          priceToSales: 1 + seed / 31,
          evToEbitda: 6 + seed / 15,
          evToSales: 1 + seed / 29,
          priceToCashFlow: 9 + seed / 12,
          priceToFreeCashFlow: 15 + seed / 8,
          debtToEquity: 0.2 + seed / 360,
          current: 1.3 + seed / 650,
          quick: 0.9 + seed / 750,
          cash: 0.2 + seed / 860,
          averageVolume: totalVolume,
          marketCap: 20_000_000_000 + seed * 5_070_000_000,
          enterpriseValue: 45_000_000_000 + seed * 4_810_000_000,
          freeCashFlow: Math.round((20_000_000_000 + seed * 5_070_000_000) / (15 + seed / 8)),
          price: 32 + seed / 3,
          earningsPerShare: (32 + seed / 3) / (12 + seed / 9),
          dividendYield: seed % 5 === 0 ? 0 : (seed % 70) / 1000,
          returnOnAssets: (seed - 50) / 2100,
          returnOnEquity: (seed - 50) / 940,
        })
    }
  }
  return normalize(request, { results })
}
