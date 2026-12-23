import type { Quote } from '../../shared/model.ts'
const prices = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const unitPrices = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const vols = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 })
const stamp = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const dateLabel = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  month: 'short',
  day: 'numeric',
})
export const valid = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v)
export const price = (n?: number | null) => (valid(n) ? prices.format(n) : '—')
export const unitPrice = (n?: number | null) => (valid(n) ? unitPrices.format(n) : '—')
export const shareValue = (n?: number | null) => (valid(n) ? '$' + unitPrice(n) : '—')
export const money = (n?: number | null) =>
  valid(n) ? (n < 0 ? '−' : '') + '$' + price(Math.abs(n)) : '—'
export const compact = (n?: number | null) => (valid(n) ? vols.format(n) : '—')
export const signed = (n?: number | null, suffix = '') =>
  valid(n) ? (n > 0 ? '+' : n < 0 ? '−' : '') + price(Math.abs(n)) + suffix : '—'
export const tone = (n?: number | null) =>
  !valid(n) || n === 0 ? 'neutral' : n > 0 ? 'positive' : 'negative'
export const change = (q?: Quote | null) =>
  q && valid(q.last) && valid(q.previousClose) && q.previousClose > 0 ? q.last - q.previousClose : null
export const percent = (q?: Quote | null) => {
  const delta = change(q)
  return q?.previousClose && valid(delta) ? (100 * delta) / q.previousClose : null
}
export const time = (t?: number | null) => (valid(t) ? stamp.format(t * 1000) : '—')
const calendarLabel = new Intl.DateTimeFormat('en-US', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
})
export const barDay = (t?: number | null) => (valid(t) ? calendarLabel.format(t * 1000) : '—')
export const day = (t?: number | null) => (valid(t) ? dateLabel.format(t * 1000) : '—')
export { tradingDay, sessionLabel } from '../../shared/sessions.ts'
export const timestamp = (t?: number | null) =>
  valid(t) ? day(t) + ' · ' + time(t) + ' ET' : 'Time unavailable'
export const now = () => Math.floor(Date.now() / 1000)
