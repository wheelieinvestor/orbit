import type { Source } from './model.ts'

export type CompanyBlock<T> =
  { status: 'ready'; data: T } | { status: 'restricted' | 'unavailable' | 'empty'; data: null }

export interface CompanyProfile {
  name: string
  sector: string
  industry: string
  description: string
  location: string
  exchange: string
  employees: number | null
  ipo: string
  currency: string
  estimateCurrency: string
}
export interface CompanyMetrics {
  low: number | null
  high: number | null
  beta: number | null
}
export interface FiscalPeriod {
  period: string
  year: number
  quarter: number | null
  filed: string
}
export interface Income extends FiscalPeriod {
  revenue: number | null
  gross: number | null
  operating: number | null
  net: number | null
  ebitda: number | null
  research: number | null
  dilutedEPS: number | null
  dilutedShares: number | null
}
export interface CashFlow extends FiscalPeriod {
  operatingCash: number | null
  capex: number | null
  dividends: number | null
  financing: number | null
  investing: number | null
  change: number | null
}
export interface Announcement {
  date: string
  session: 'Before open' | 'After close' | 'Market hours' | 'Unconfirmed'
  year: number | null
  quarter: number | null
  eps: number | null
  epsEstimate: number | null
  revenue: number | null
  revenueEstimate: number | null
}
export interface DailyMove {
  from: string
  to: string
  prior: number
  close: number
}
export interface CompanyResponse {
  source: Source
  symbol: string
  today: string
  checked: number
  profile: CompanyBlock<CompanyProfile>
  metrics: CompanyBlock<CompanyMetrics>
  income: CompanyBlock<Income[]>
  cash: CompanyBlock<CashFlow[]>
  earnings: CompanyBlock<Announcement[]>
  moves: CompanyBlock<Record<string, DailyMove>>
}

export function difference(actual: number | null, estimate: number | null) {
  if (actual === null || estimate === null) return null
  return +(actual - estimate).toPrecision(12)
}
export function surprise(actual: number | null, estimate: number | null) {
  const delta = difference(actual, estimate)
  return !estimate || delta === null ? null : (100 * delta) / Math.abs(estimate)
}
export function movePercent(move?: DailyMove) {
  return move ? 100 * (move.close / move.prior - 1) : null
}
