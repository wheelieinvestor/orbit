import { positive } from './chain.ts'
import type { ZeroInterval } from './payoff.ts'

const countFormatter = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
const moneyFormatter = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})
const dateFormatter = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  timeZone: 'UTC',
})
const dayFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  timeZone: 'America/New_York',
})
const timeFormatter = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  second: '2-digit',
  timeZone: 'America/New_York',
  hour12: false,
})
export const dash = '—'
export function money(value: number) {
  return Number.isFinite(value)
    ? moneyFormatter.format(Math.abs(value) < 0.005 ? 0 : value)
    : value === Infinity
      ? 'Unlimited'
      : dash
}
export function price(value: number | null | undefined) {
  return value === 0 || positive(value)
    ? value.toFixed(Math.abs(value * 100 - Math.round(value * 100)) > 0.0001 ? 3 : 2)
    : dash
}
export function strikeText(value: number) {
  return String(+value.toFixed(3))
}
export function count(value: number | null | undefined) {
  return value === 0 || positive(value) ? countFormatter.format(value) : dash
}
export function decimal(value: number | null | undefined, places = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return dash
  const fixed = value.toFixed(places)
  return Number(fixed) === 0 ? (0).toFixed(places) : fixed
}
export function ivText(value: number | null | undefined) {
  return positive(value) ? (value * 100).toFixed(1) + '%' : dash
}
export function dateLabel(expiration: string) {
  return dateFormatter.format(Date.parse(expiration + 'T00:00:00Z'))
}
export function dayLabel(seconds: number) {
  return dayFormatter.format(seconds * 1000)
}
export function timestamp(seconds: number | null | undefined) {
  if (!positive(seconds) || seconds > 1e11) return 'Quote time unavailable'
  return dayLabel(seconds) + ' · ' + timeFormatter.format(seconds * 1000) + ' ET'
}
export function breakevens(zeros: ZeroInterval[]) {
  return (
    zeros
      .map(({ start, end }) => {
        if (start === 0 && end === Infinity) return 'All prices'
        if (end === Infinity) return '≥ ' + money(start)
        if (start === end) return money(start)
        return money(start) + ' – ' + money(end)
      })
      .join(' · ') || 'None'
  )
}
