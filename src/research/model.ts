import {
  calendarWindow,
  shiftDate,
  eventKinds,
  type MarketEvent,
  type DigestArticle,
  type DigestFeed,
  type MarketSchedule,
} from '../../shared/research.ts'
import { isSymbol, indices, names } from '../../shared/symbols.ts'
import { groupOf } from '../discovery/market.ts'
import { openDate, tradingDay } from '../../shared/sessions.ts'

export const calendarModes = ['Day', 'Week', 'Month', 'List'] as const
export type CalendarMode = (typeof calendarModes)[number]
const byMonth = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const byDay = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})
const byTime = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/New_York',
})
export const storyTime = (date: string) => byTime.format(Date.parse(date)) + ' ET'
export const monthLabel = (day: string) => byMonth.format(Date.parse(day))
export const dayLabel = (day: string) => byDay.format(Date.parse(day))

export function validDay(day: string) {
  return (
    typeof day === 'string' &&
    /^20\d{2}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
  )
}
export function move(day: string, mode: CalendarMode, step: 1 | -1) {
  if (mode === 'Day' || mode === 'Week') return shiftDate(day, step * (mode === 'Day' ? 1 : 7))
  const start = new Date(day)
  const month = start.getUTCMonth() + step
  const year = start.getUTCFullYear()
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  return new Date(Date.UTC(year, month, Math.min(last, start.getUTCDate()))).toISOString().slice(0, 10)
}
export function visibleDays(day: string, mode: CalendarMode) {
  const range = calendarWindow(day.slice(0, 7))
  const start =
    mode === 'Week' ? shiftDate(day, -new Date(day).getUTCDay()) : mode === 'Day' ? day : range.from
  const n =
    mode === 'Week'
      ? 7
      : mode === 'Day'
        ? 1
        : 1 + (Date.parse(range.to) - Date.parse(range.from)) / 86400000
  return Array.from({ length: n }, (_, i) => shiftDate(start, i))
}

export function symbolPage(candidates: readonly string[], size: number, requested: number) {
  const all = [...new Set(candidates)].filter(isSymbol)
  const pages = Math.ceil(all.length / size)
  const page = Math.max(0, Math.min(pages - 1, requested))
  return { all, pages, page, symbols: all.slice(page * size, (page + 1) * size) }
}
export function digestRows(
  input: DigestArticle[],
  query: string,
  order: 'Relevance' | 'Newest',
  symbol: string,
) {
  const search = query.trim().toLowerCase()
  const matches = input.filter(
    (s) =>
      (!symbol || s.symbols.includes(symbol)) &&
      [s.title, s.publisher, s.authors, ...s.symbols].join(' ').toLowerCase().includes(search),
  )
  return matches
    .sort(
      (a, b) =>
        (order === 'Relevance' ? b.symbols.length - a.symbols.length : 0) ||
        b.date.localeCompare(a.date) ||
        a.title.localeCompare(b.title),
    )
    .slice(0, 20)
}
const matchesSymbols = (actual: string[], expected: string[]) =>
  Array.isArray(actual) && actual.length === expected.length && actual.every((s, i) => s === expected[i])
const validFeed = (data: DigestFeed | MarketSchedule) =>
  Number.isInteger(data.omitted) &&
  data.omitted >= 0 &&
  Number.isFinite(data.updated) &&
  data.updated > 0 &&
  data.updated < 4102444800000
const validText = (field: unknown) => typeof field === 'string' && field.trim().length > 0
export function validDigest(data: DigestFeed, symbols: string[]) {
  return (
    data?.source === 'aries' &&
    matchesSymbols(data.symbols, symbols) &&
    validFeed(data) &&
    Array.isArray(data.stories) &&
    data.stories.length <= 100 &&
    data.stories.every(
      (s) =>
        !!s &&
        validText(s.title) &&
        validText(s.publisher) &&
        (s.authors === undefined || typeof s.authors === 'string') &&
        typeof s.date === 'string' &&
        validDay(s.date.slice(0, 10)) &&
        /^.{10}T\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(s.date) &&
        Date.parse(s.date) <= data.updated + 300000 &&
        Array.isArray(s.symbols) &&
        s.symbols.length > 0 &&
        new Set(s.symbols).size === s.symbols.length &&
        s.symbols.every((t) => symbols.includes(t)),
    )
  )
}
export function validSchedule(data: MarketSchedule, symbols: string[], month: string) {
  const { from, to } = calendarWindow(month)
  return (
    data?.source === 'aries' &&
    data.month === month &&
    matchesSymbols(data.symbols, symbols) &&
    validFeed(data) &&
    Array.isArray(data.events) &&
    data.events.length <= 3000 &&
    data.events.every(
      (e) =>
        e &&
        validText(e.title) &&
        validText(e.publisher) &&
        (e.detail === undefined || typeof e.detail === 'string') &&
        (e.when === undefined || typeof e.when === 'string') &&
        eventKinds.includes(e.category) &&
        validDay(e.day) &&
        (e.instant === undefined ||
          (Number.isFinite(e.instant) &&
            e.instant > 0 &&
            e.instant < 4102531200 &&
            tradingDay(e.instant) === e.day)) &&
        e.day >= from &&
        e.day <= to &&
        (e.category === 'Economy' ? e.symbol === undefined : !!e.symbol && symbols.includes(e.symbol)),
    ) &&
    [data.restricted, data.unavailable, data.partial].every(
      (v) => Array.isArray(v) && v.every((k) => eventKinds.includes(k)),
    )
  )
}

export function sampleStories(symbols: string[], asOf: number): DigestArticle[] {
  const stories: DigestArticle[] = []
  const at = (minutes: number) => new Date((asOf - minutes * 60) * 1000).toISOString()
  const add = (title: string, tickers: string[], ago: number) =>
    stories.push({ title, symbols: tickers, publisher: 'Demo wire', date: at(ago) })
  if (symbols.length > 1) add('Midday volume picks up across the watch group', symbols, 58)
  symbols.forEach((s, i) => {
    add((names[s] ?? s) + ' trades into the final hour of the session', [s], 7 + i * 2)
    add(s + ' opens in a wider range as traders assess the morning data', [s], 330 + i * 2)
  })
  return stories
}

export function sampleSchedule(symbols: string[], month: string): MarketEvent[] {
  const publisher = 'Demo calendar'
  const result: MarketEvent[] = []
  const add = (event: Omit<MarketEvent, 'publisher'>) => result.push({ ...event, publisher })
  const macro = (stamp: string, title: string, when: string) => {
    const instant = Date.parse(stamp) / 1000
    add({ category: 'Economy', title, day: tradingDay(instant), when, instant })
  }
  macro('2026-12-10T13:30:00Z', 'Consumer prices', '8:30 AM ET')
  macro('2026-12-17T13:30:00Z', 'Initial jobless claims', '8:30 AM ET')
  macro('2026-12-18T13:30:00Z', 'Personal income and spending', '8:30 AM ET')
  macro('2026-12-21T15:00:00Z', 'Consumer confidence survey', '10:00 AM ET')
  macro('2027-01-08T13:30:00Z', 'Employment report', '8:30 AM ET')
  for (const symbol of symbols) {
    if (!Object.hasOwn(names, symbol) || indices.has(symbol)) continue
    const seed = [...symbol].reduce((n, c) => n + c.charCodeAt(0), 0)
    const delta = symbol === 'NVDA' ? 0 : seed % 11
    const weekday = (d: string) => {
      for (let i = 0; i <= 7; i++) {
        const candidate = shiftDate(d, i)
        if (openDate(candidate)) return candidate
      }
      return d
    }
    const day = weekday(shiftDate('2026-12-18', delta))
    if (!['Funds', 'Sector ETFs'].includes(groupOf(symbol))) {
      add({
        category: 'Earnings',
        symbol,
        day,
        title: 'Earnings · EPS estimate 1.05',
        when: 'After close',
      })
      add({
        category: 'Calls',
        symbol,
        day,
        title: 'Quarterly results call',
        when: '5:00 PM ET',
        instant: Date.parse(day + 'T22:00:00Z') / 1000,
      })
      add({
        category: 'Earnings',
        symbol,
        day: '2026-11-03',
        title: 'Earnings · Reported EPS 0.94',
        when: 'After close',
      })
    }
    add({
      category: 'Dividends',
      symbol,
      day: weekday(shiftDate('2026-12-07', delta)),
      title: 'Ex-dividend · Cash per share 0.22 USD',
      detail: 'Pay date 2026-12-30',
    })
    if (symbol === 'NVDA')
      add({
        category: 'Splits',
        symbol,
        day: '2027-01-13',
        title: 'Stock split · 2 for 1',
        detail: 'Illustrative future event. Simulated holdings do not adjust.',
      })
  }
  const { from, to } = calendarWindow(month)
  return result.filter((e) => e.day >= from && e.day <= to).sort((a, b) => a.day.localeCompare(b.day))
}
