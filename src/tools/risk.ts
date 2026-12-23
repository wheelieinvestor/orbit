import type { Bar, DataResponse, Position, Quote, Source } from '../../shared/model.ts'
import { indices, isSymbol } from '../../shared/symbols.ts'
import { completedSession, openDate } from '../../shared/sessions.ts'
import { markBook, sessionProfit, type PaperBook } from '../broker/engine.ts'
import { groupOf } from '../discovery/market.ts'
import { valid } from '../lib/format.ts'

export function paperHoldings(book: PaperBook, quotes: Map<string, Quote>, asOf?: number): Position[] {
  const days = asOf ? sessionProfit(book, quotes, asOf) : undefined
  return markBook(book, quotes)
    .positions.filter((p) => p.quantity !== 0)
    .map(({ symbol, quantity, averageCost, last, marketValue, unrealized }) => ({
      symbol,
      quantity,
      averageCost,
      type: 'EQUITY',
      last,
      marketValue,
      openPnl: unrealized,
      dayPnl: days?.get(symbol) ?? null,
    }))
}

// The sandbox rebalances to fixed dollar allocations at the latest marks.
// Reserve unavailable allocations rather than quietly spreading them over the other names.
export function sandbox(
  symbols: string[],
  quotes: Map<string, Quote>,
  budget: number,
  weights: Map<string, number>,
) {
  const names = [...new Set(symbols)].filter((s) => !indices.has(s))
  const weight = (s: string) => weights.get(s) ?? 1
  const total = names.reduce((sum, s) => sum + weight(s), 0)
  const positions: Position[] = []
  const missing: string[] = []
  let reserve = 0
  if (
    !valid(budget) ||
    budget <= 0 ||
    !(total > 0) ||
    !Number.isFinite(total) ||
    names.some((s) => weight(s) < 0)
  )
    return null
  for (const symbol of names) {
    const amount = budget * (weight(symbol) / total)
    if (!amount) continue
    const quote = quotes.get(symbol)
    const last = quote?.symbol === symbol ? quote.last : null
    if (!valid(last) || last <= 0) {
      missing.push(symbol)
      reserve += amount
      continue
    }
    positions.push({
      symbol,
      type: 'EQUITY',
      quantity: amount / last,
      last,
      averageCost: last,
      marketValue: amount,
      openPnl: null,
      dayPnl: null,
    })
  }
  return { positions, missing, reserve }
}

const sum = (values: (number | null)[]) =>
  values.length && values.every(valid) ? values.reduce((a, b) => a + b, 0) : null

// Shock each instrument's own marked value. For a short, a price rise loses money.
// Do not infer contract multipliers or synthesize missing marks from account quantity.
export function exposure(
  positions: Position[],
  shock: number,
  override?: { symbol: string; shock: number },
) {
  const rows = positions
    .flatMap((p) => {
      if (!valid(p.marketValue)) return []
      const move = override?.symbol === p.symbol ? override.shock : shock
      return [{ ...p, value: p.marketValue, move, pnl: (p.marketValue * move) / 100 }]
    })
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
  const gross = rows.reduce((s, p) => s + Math.abs(p.value), 0)
  const net = rows.reduce((s, p) => s + p.value, 0)
  const move = sum(rows.map((p) => p.pnl))
  const open = sum(rows.map((p) => p.openPnl))
  const day = sum(rows.map((p) => p.dayPnl))
  const amounts = new Map<string, number>()
  for (const p of rows) amounts.set(p.symbol, (amounts.get(p.symbol) ?? 0) + Math.abs(p.value))
  const allocations = [...amounts]
    .map(([symbol, value]) => ({ symbol, value, weight: gross > 0 ? value / gross : 0 }))
    .sort((a, b) => b.value - a.value)
  const concentration = allocations.reduce((s, p) => s + p.weight ** 2, 0)
  const effective = concentration ? 1 / concentration : null
  const topThree = gross ? allocations.slice(0, 3).reduce((s, p) => s + p.weight, 0) : null
  return {
    rows,
    gross,
    net,
    move,
    open,
    day,
    allocations,
    effective,
    topThree,
    missing: positions.filter((p) => !valid(p.marketValue)).map((p) => p.symbol),
  }
}

export type RiskRow = ReturnType<typeof exposure>['rows'][number]
export type RiskGroup = 'underlying' | 'category' | 'type'
const equity = (row: RiskRow) =>
  /^(equity|stock|etf|stk)$/i.test(row.type) && isSymbol(row.symbol) && !indices.has(row.symbol)
export function underlying(row: Pick<Position, 'type' | 'symbol'>) {
  if (!/^(option|opt|equity option)$/i.test(row.type)) return row.symbol
  // Only group recognizable standard OCC roots. Adjusted deliverables and
  // unrecognized formats stay under the original contract identifier.
  const contract = /^([A-Z][A-Z.]{0,5}) *(\d{2})(\d{2})(\d{2})[CP]\d{8}$/.exec(row.symbol)
  if (!contract || !isSymbol(contract[1])) return row.symbol
  const date = '20' + contract[2] + '-' + contract[3] + '-' + contract[4]
  const time = Date.parse(date + 'T12:00Z')
  return valid(time) && new Date(time).toISOString().slice(0, 10) === date ? contract[1] : row.symbol
}
export function groupRisk(rows: RiskRow[], by: RiskGroup) {
  const groups = new Map<string, RiskRow[]>()
  for (const row of rows) {
    const name =
      by === 'type' ? row.type : by === 'category' ? groupOf(underlying(row)) : underlying(row)
    const group = groups.get(name) ?? []
    group.push(row)
    groups.set(name, group)
  }
  return [...groups]
    .map(([name, items]) => ({
      name,
      items,
      gross: items.reduce((n, p) => n + Math.abs(p.value), 0),
      net: items.reduce((n, p) => n + p.value, 0),
      open: sum(items.map((p) => p.openPnl)),
      day: sum(items.map((p) => p.dayPnl)),
      move: sum(items.map((p) => p.pnl)),
    }))
    .sort((a, b) => b.gross - a.gross)
}

export const WINDOWS = [21, 63, 126, 252] as const
export type WindowLength = (typeof WINDOWS)[number]
export const BETA_REQUEST_CAP = 30
export const BETA_PACE_MS = 1250
export const benchmarkChoices = ['SPY', 'QQQ', 'DIA', 'IWM', 'GLD', 'TLT']
type History = Map<string, number>
export type BetaSnapshot = { dates: string[]; benchmark: string; prices: Map<string, History> }
export function historyPlan(rows: RiskRow[], benchmark: string) {
  if (!benchmarkChoices.includes(benchmark)) return []
  const values = new Map<string, number>()
  for (const p of rows)
    if (equity(p)) values.set(p.symbol, (values.get(p.symbol) ?? 0) + Math.abs(p.value))
  const stocks = [...values].sort((a, b) => b[1] - a[1]).map(([symbol]) => symbol)
  if (!stocks.length) return []
  return [benchmark, ...stocks.filter((s) => s !== benchmark)].slice(0, BETA_REQUEST_CAP)
}
export function betaDates(asOf: number, length: WindowLength) {
  if (!WINDOWS.includes(length) || !Number.isSafeInteger(asOf) || asOf < 1 || asOf >= 1e10) return []
  const through = completedSession(asOf)
  const dates: string[] = []
  for (let t = Date.parse(through + 'T12:00Z'); dates.length <= length; t -= 86400000) {
    const date = new Date(t).toISOString().slice(0, 10)
    if (openDate(date)) dates.push(date)
  }
  return dates.reverse()
}

// Daily bars use UTC calendar dates. Ambiguous duplicate closes are missing.
// Do not roll a missing day into a multi-session observation.
export function dailyCloses(bars: Bar[], dates: string[]): History {
  const result: History = new Map()
  const allowed = new Set(dates)
  const seen = new Set<string>()
  for (const bar of bars) {
    if (!bar || !Number.isSafeInteger(bar.time) || bar.time <= 0 || bar.time >= 1e10) continue
    const date = new Date(bar.time * 1000).toISOString().slice(0, 10)
    if (!allowed.has(date)) continue
    if (seen.has(date)) result.delete(date)
    else if (valid(bar.close) && bar.close > 0) result.set(date, bar.close)
    seen.add(date)
  }
  return result
}
export function regression(dates: string[], base: History, prices: History) {
  let n = 0,
    bMean = 0,
    yMean = 0,
    sxx = 0,
    syy = 0,
    sxy = 0
  for (let i = 1; i < dates.length; i++) {
    const start = dates[i - 1],
      end = dates[i]
    const a = base.get(start),
      b = base.get(end),
      c = prices.get(start),
      d = prices.get(end)
    if (!a || !b || !c || !d) continue
    const x = b / a - 1,
      y = d / c - 1
    if (!valid(x) || !valid(y)) continue
    n++
    const dx = x - bMean,
      dy = y - yMean
    bMean += dx / n
    yMean += dy / n
    sxx += dx * (x - bMean)
    syy += dy * (y - yMean)
    sxy += dx * (y - yMean)
  }
  const fail = (reason: string) => ({ n, beta: null, r2: null, reason })
  const last = dates.at(-1)
  if (!last || !base.has(last) || !prices.has(last)) return fail('Missing latest close')
  if (n < Math.max(2, Math.ceil((dates.length - 1) * 0.8))) return fail('Insufficient overlap')
  if (!valid(sxx) || sxx < 1e-14) return fail('Flat benchmark')
  const beta = sxy / sxx
  const fit = (sxy * sxy) / (sxx * syy)
  if (!valid(beta)) return fail('Invalid returns')
  return { n, beta, r2: valid(fit) ? Math.max(0, Math.min(1, fit)) : null, reason: '' }
}
export function betaExposure(rows: RiskRow[], snapshot: BetaSnapshot) {
  const { dates, benchmark, prices } = snapshot
  const base = prices.get(benchmark) ?? new Map<string, number>()
  const close = base.get(dates.at(-1) ?? '') ?? null
  const estimates = new Map<string, ReturnType<typeof regression>>()
  const details = rows.map((p) => {
    const series = prices.get(p.symbol)
    let model = estimates.get(p.symbol)
    if (!equity(p) || !series) {
      model = {
        n: 0,
        beta: null,
        r2: null,
        reason: !equity(p) ? 'Unsupported instrument' : 'Outside request limit',
      }
    } else if (!model) {
      model = regression(dates, base, series)
      estimates.set(p.symbol, model)
    }
    const dollars = valid(model.beta) ? p.value * model.beta : null
    const shares = close && valid(dollars) ? dollars / close : null
    return {
      ...p,
      ...model,
      dollars: valid(dollars) ? dollars : null,
      shares: valid(shares) ? shares : null,
    }
  })
  const eligible = details.filter((p) => valid(p.shares))
  const gross = details.reduce((n, p) => n + Math.abs(p.value), 0)
  return {
    details,
    close,
    covered: eligible.length,
    coverage: gross ? eligible.reduce((n, p) => n + Math.abs(p.value), 0) / gross : null,
    shares: sum(details.map((p) => p.shares)),
    dollars: sum(details.map((p) => p.dollars)),
  }
}

function pause(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    signal.throwIfAborted()
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal.addEventListener('abort', stop, { once: true })
  })
}

// Shared across remounts of RiskDesk. A quick cancel/refresh cannot release
// a second Aries request before the next interval. No background retries.
export class BadBenchmark extends Error {}
let nextRequest = 0
export async function collectHistory(
  rows: RiskRow[],
  benchmark: string,
  length: WindowLength,
  source: Source,
  asOf: number,
  signal: AbortSignal,
  load: (symbol: string, signal: AbortSignal) => Promise<DataResponse<Bar[]>>,
  progress: (done: number) => void,
): Promise<BetaSnapshot> {
  const symbols = historyPlan(rows, benchmark)
  const dates = betaDates(asOf, length)
  if (!symbols.length || dates.length !== length + 1) throw new Error('Unusable benchmark selection')
  const prices = new Map<string, History>()
  for (const symbol of symbols) {
    signal.throwIfAborted()
    if (source !== 'demo') {
      while (nextRequest > performance.now())
        await pause(Math.ceil(nextRequest - performance.now()), signal)
      signal.throwIfAborted()
      nextRequest = performance.now() + BETA_PACE_MS
    }
    const response = await load(symbol, signal)
    signal.throwIfAborted()
    if (
      response?.source !== source ||
      !valid(response.at) ||
      response.at <= 0 ||
      !Array.isArray(response.data)
    )
      throw new Error('Invalid history response')
    const series = dailyCloses(response.data, dates)
    prices.set(symbol, series)
    progress(prices.size)
    // A missing, flat or stale benchmark makes every other request unnecessary.
    if (symbol === benchmark) {
      const check = regression(dates, series, series)
      if (!valid(check.beta)) throw new BadBenchmark(check.reason)
    }
  }
  return { dates, benchmark, prices }
}
