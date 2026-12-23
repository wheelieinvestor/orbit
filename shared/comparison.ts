import { isSymbol, indices } from './symbols.ts'

export const comparisonLimit = 5
export const comparisonRows = 200
export const peerLimit = 24
export const reports = ['ratios', 'interest', 'volume'] as const
export type ComparisonReport = (typeof reports)[number]
export type ComparisonFeed = ComparisonReport | 'peers'
export const labels: Record<ComparisonReport, string> = {
  ratios: 'Financial ratios',
  interest: 'Short interest',
  volume: 'Short volume',
}
export const dateLabels: Record<ComparisonReport, string> = {
  ratios: 'Calculation date',
  interest: 'Settlement date',
  volume: 'Trading date',
}
export const metrics = {
  ratios: [
    ['priceToEarnings', 'Price / earnings', 'multiple'],
    ['priceToBook', 'Price / book', 'multiple'],
    ['priceToSales', 'Price / sales', 'multiple'],
    ['evToEbitda', 'EV / EBITDA', 'multiple'],
    ['evToSales', 'EV / sales', 'multiple'],
    ['priceToCashFlow', 'Price / cash flow', 'multiple'],
    ['priceToFreeCashFlow', 'Price / free cash flow', 'multiple'],
    ['debtToEquity', 'Debt / equity', 'multiple'],
    ['current', 'Current ratio', 'multiple'],
    ['quick', 'Quick ratio', 'multiple'],
    ['cash', 'Cash ratio', 'multiple'],
    ['averageVolume', 'Average volume', 'shares'],
    ['marketCap', 'Market cap', 'amount'],
    ['enterpriseValue', 'Enterprise value', 'amount'],
    ['freeCashFlow', 'Free cash flow', 'amount'],
    ['earningsPerShare', 'Earnings per share', 'value'],
    ['price', 'Ratio basis price', 'value'],
    ['dividendYield', 'Dividend yield (raw)', 'raw'],
    ['returnOnAssets', 'Return on assets (raw)', 'raw'],
    ['returnOnEquity', 'Return on equity (raw)', 'raw'],
  ],
  interest: [
    ['daysToCover', 'Days to cover', 'days'],
    ['shortInterest', 'Outstanding shorts', 'shares'],
    ['avgDailyVolume', 'Average daily volume', 'shares'],
  ],
  volume: [
    ['shortShare', 'Short / total', 'percent'],
    ['shortVolume', 'Short volume', 'shares'],
    ['totalVolume', 'Total volume', 'shares'],
    ['exemptVolume', 'Exempt volume', 'shares'],
    ['nonExemptVolume', 'Non-exempt volume', 'shares'],
  ],
} as const
export type ComparisonMetric = (typeof metrics)[ComparisonReport][number]
export type ComparisonKey = ComparisonMetric[0]
export interface ComparisonRow {
  ticker: string
  date: string
  values: Partial<Record<ComparisonKey, number | null>>
}
export interface Comparison {
  feed: ComparisonFeed
  symbols: string[]
  peers: string[]
  rows: ComparisonRow[]
  from: string | null
  through: string
  skipped: number
  more: boolean
}
export function companySymbol(v: unknown): v is string {
  return isSymbol(v) && !indices.has(v)
}
export function validBasket(symbols: string[]) {
  return (
    symbols.length > 0 &&
    symbols.length <= comparisonLimit &&
    symbols.every(companySymbol) &&
    new Set(symbols).size === symbols.length
  )
}
export function comparisonWindow(feed: ComparisonFeed, through: string) {
  const days = feed === 'volume' ? 35 : feed === 'interest' ? 180 : 0
  return days ? new Date(Date.parse(through) - days * 86400000).toISOString().slice(0, 10) : null
}
export function permittedValue(field: ComparisonMetric, value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false
  if (field[2] === 'amount')
    return Number.isSafeInteger(value) && (field[0] !== 'marketCap' || value >= 0)
  if (field[0] === 'price' && value <= 0) return false
  if (field[0] === 'dividendYield' && value < 0) return false
  if (field[2] === 'shares') return Number.isSafeInteger(value) && value >= 0
  if (field[2] === 'percent') return value >= 0 && value <= 100
  if (field[2] === 'days') return value >= 0 && value <= 1e7
  return Math.abs(value) <= 1e10
}

const peerGroups = [
  ['NVDA', 'AMD', 'AVGO', 'INTC', 'MU', 'ARM', 'TSM', 'AMAT'],
  ['AAPL', 'MSFT', 'META', 'GOOGL', 'AMZN', 'ORCL', 'CRM'],
  ['JPM', 'BAC', 'GS'],
  ['V', 'MA', 'PYPL', 'XYZ'],
  ['COST', 'WMT', 'HD'],
  ['HOOD', 'SOFI', 'COIN'],
  ['CRWD', 'PANW'],
  ['PFE', 'JNJ', 'LLY'],
]
export function demoPeers(ticker: string) {
  return (peerGroups.find((group) => group.includes(ticker)) ?? []).filter((p) => p !== ticker)
}
