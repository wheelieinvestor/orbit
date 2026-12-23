export type EventType = 'News' | 'Economy' | 'Earnings' | 'Analysts'
export interface ResearchItem {
  date: string
  title: string
  category: EventType
  symbol?: string
  publisher: string
}
export interface ResearchFeed {
  source: 'aries'
  symbol: string
  items: ResearchItem[]
  unavailable: EventType[]
  restricted: EventType[]
  omitted: number
  updated: number
}

export const digestSize = 10
export const calendarSize = 50
export const eventKinds = ['Earnings', 'Economy', 'Dividends', 'Splits', 'Calls'] as const
export type EventKind = (typeof eventKinds)[number]
export interface MarketEvent {
  day: string
  category: EventKind
  title: string
  symbol?: string
  publisher: string
  when?: string
  detail?: string
  instant?: number
}
export interface DigestArticle {
  date: string
  symbols: string[]
  title: string
  publisher: string
  authors?: string
}
export interface DigestFeed {
  source: 'aries'
  symbols: string[]
  updated: number
  stories: DigestArticle[]
  omitted: number
}
export interface MarketSchedule {
  source: 'aries'
  symbols: string[]
  month: string
  updated: number
  events: MarketEvent[]
  restricted: EventKind[]
  unavailable: EventKind[]
  partial: EventKind[]
  omitted: number
}

// Calendar dates are UTC labels. Never run a date-only release through an ET timestamp conversion.
export const isoDay = (millis: number) => new Date(millis).toISOString().slice(0, 10)
export const shiftDate = (day: string, delta: number) => isoDay(Date.parse(day) + delta * 86400000)
export function calendarWindow(month: string) {
  const first = new Date(month + '-01T00:00Z')
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0))
  const from = shiftDate(isoDay(first.valueOf()), -first.getUTCDay())
  const to = shiftDate(isoDay(last.valueOf()), 6 - last.getUTCDay())
  return { from, to }
}
export function parseSchedule(raw: string): ResearchItem[] {
  if (raw.length > 1000000) throw Error('Import up to 1 MB.')
  const rows: unknown = JSON.parse(raw)
  if (!Array.isArray(rows) || !rows.length || rows.length > 3000)
    throw Error('Provide 1 to 3,000 entries.')
  return rows.map((row, i) => {
    if (
      !row ||
      typeof row.title !== 'string' ||
      !row.title.trim() ||
      row.title.length > 500 ||
      !['Economy', 'Earnings', 'Analysts', 'News'].includes(row.category) ||
      (row.symbol !== undefined &&
        (typeof row.symbol !== 'string' || !/^[A-Z][A-Z0-9.-]{0,14}$/.test(row.symbol))) ||
      typeof row.date !== 'string' ||
      !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\dZ)?$/.test(row.date) ||
      !Number.isFinite(Date.parse(row.date)) ||
      new Date(row.date).toISOString().slice(0, 10) !== row.date.slice(0, 10)
    )
      throw Error('Invalid research row ' + (i + 1))
    return {
      date: row.date,
      title: row.title.trim(),
      category: row.category,
      symbol: row.symbol,
      publisher: 'Imported',
    }
  })
}
