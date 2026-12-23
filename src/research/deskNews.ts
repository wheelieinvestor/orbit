import type { DigestArticle, ResearchItem } from '../../shared/research.ts'
import { isSymbol, names } from '../../shared/symbols.ts'
import { groupOf } from '../discovery/market.ts'
import type { Watchlist } from '../lib/store.ts'
import { validDay } from './model.ts'

export const topics = [
  'Any topic',
  'Analysts',
  'Earnings',
  'Deals',
  'Dividends',
  'Macro',
  'Trading activity',
] as const
export type NewsTopic = (typeof topics)[number]
export type NewsQuery = { scope: string; words: string; topic: NewsTopic; oldest: boolean }
export type SavedQuery = NewsQuery & { name: string }
export type DeskStory = DigestArticle & { category?: 'Analysts' | 'News' }
export const baseNews: NewsQuery = { scope: 'current', words: '', topic: 'Any topic', oldest: false }
export const maxSearches = 12
export const readTerm = (v: unknown, max = 64) =>
  typeof v === 'string' && v.length <= max && !/[\p{Cc}\p{Cf}]/u.test(v) ? v.trim() : ''

export function savedNews(raw: unknown) {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const result: SavedQuery[] = []
  for (const entry of raw.slice(0, maxSearches)) {
    const name = readTerm(entry?.name, 32)
    const scope = readTerm(entry?.scope, 84)
    const words = readTerm(entry?.words)
    if (
      !name ||
      seen.has(name.toLowerCase()) ||
      !(scope === 'current' || scope === 'paper' || /^(list|group)\/.+/.test(scope)) ||
      !topics.includes(entry.topic) ||
      typeof entry.oldest !== 'boolean' ||
      typeof entry.words !== 'string' ||
      entry.words.trim() !== words
    )
      continue
    seen.add(name.toLowerCase())
    result.push({ name, scope, words, topic: entry.topic, oldest: entry.oldest })
  }
  return result
}
export function newsScopes(selected: string, lists: readonly Watchlist[], held: string[]) {
  const groups = new Map<string, string[]>()
  for (const symbol of Object.keys(names)) {
    const group = groupOf(symbol)
    if (['Other', 'Indices'].includes(group)) continue
    groups.set(group, [...(groups.get(group) ?? []), symbol])
  }
  return [
    { id: 'current', label: 'Selected · ' + selected, symbols: [selected] },
    { id: 'paper', label: 'Paper stock positions', symbols: held },
    ...lists.map((l) => ({ id: 'list/' + l.name, label: 'Watchlist · ' + l.name, symbols: l.symbols })),
    ...Array.from(groups, ([group, symbols]) => ({
      id: 'group/' + group,
      label: 'Group · ' + group,
      symbols,
    })),
  ]
}

export function linkedNews(items: ResearchItem[], symbol: string): DeskStory[] {
  const result: DeskStory[] = []
  for (const item of items.slice(0, 300)) {
    if (
      !item ||
      !isSymbol(symbol) ||
      !['News', 'Analysts'].includes(item.category) ||
      (item.symbol !== undefined && item.symbol !== symbol) ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      typeof item.publisher !== 'string' ||
      typeof item.date !== 'string' ||
      !validDay(item.date.slice(0, 10)) ||
      !Number.isFinite(Date.parse(item.date))
    )
      continue
    result.push({
      category: item.category === 'Analysts' ? 'Analysts' : 'News',
      date: item.date,
      title: item.title,
      publisher: item.publisher,
      symbols: item.symbol ? [item.symbol] : [],
    })
  }
  return result
}

const topicsByTitle: Record<Exclude<NewsTopic, 'Any topic'>, RegExp> = {
  Analysts: /\b(analysts?|brokerage|price target|ratings?|upgrade[sd]?|downgrade[sd]?)\b/i,
  Earnings: /\b(earnings|eps|quarterly|guidance|revenue|profits?|sales|outlook)\b/i,
  Deals: /\b(deal|merger|acqui[rs]\w*|takeover|buyout|spin[- ]?off|ipo)\b/i,
  Dividends: /\b(dividends?|distribution|ex[- ]date|payouts?|buybacks?)\b/i,
  Macro: /\b(fed|treasury|cpi|inflation|gdp|jobs|payrolls?|oil|fomc|rates?|bonds?)\b/i,
  'Trading activity':
    /\b(trades?|trading|volume|turnover|range|stocks?|shares?|halt(?:ed)?|surge[sd]?)\b/i,
}
export function filterNews(input: DeskStory[], query: NewsQuery) {
  const words = query.words.toLowerCase().trim().split(/\s+/).filter(Boolean)
  const seen = new Set<string>()
  return input
    .filter((row) => {
      if (
        query.topic !== 'Any topic' &&
        !(query.topic === 'Analysts' && row.category === 'Analysts') &&
        !topicsByTitle[query.topic].test(row.title)
      )
        return false
      const body = [row.title, row.publisher, row.authors, ...row.symbols].join(' ').toLowerCase()
      if (!words.every((word) => body.includes(word))) return false
      const id = JSON.stringify([row.date, row.publisher, row.title, row.symbols])
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    .sort(
      (a, b) =>
        (Date.parse(a.date) - Date.parse(b.date)) * (query.oldest ? 1 : -1) ||
        a.title.localeCompare(b.title),
    )
    .slice(0, 100)
}
