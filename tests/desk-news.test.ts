import { describe, expect, it } from 'vitest'
import {
  baseNews,
  filterNews,
  linkedNews,
  maxSearches,
  newsScopes,
  savedNews,
  type DeskStory,
} from '../src/research/deskNews.ts'
import { sample } from '../src/tools/researchFeed.ts'
import { symbolPage } from '../src/research/model.ts'

describe('sidebar news queries', () => {
  it('keeps only bounded unique preferences and rejects a corrupted source', () => {
    const q = { ...baseNews, name: 'Morning' }
    expect(
      savedNews([
        null,
        {},
        q,
        { ...q, name: 'morning' },
        { ...q, name: 'extra', scope: 'cash' },
        { ...q, name: 'bad', words: '\u0001secret' },
        { ...q, name: 'missing', topic: 'Fed' },
        { ...q, name: 'good', scope: 'list/Leaders', words: 'chips', key: 'ignored' },
      ]),
    ).toEqual([q, { ...q, name: 'good', scope: 'list/Leaders', words: 'chips' }])
    expect(savedNews(Array.from({ length: 99 }, (_, i) => ({ ...q, name: 'n' + i })))).toHaveLength(
      maxSearches,
    )
  })
  it('separates groups, lists, paper and linked selections, with no fallback for missing lists', () => {
    const scopes = newsScopes('NVDA', [{ name: 'Semiconductors', symbols: ['VIX'] }], [])
    expect(scopes.find((s) => s.id === 'group/Semiconductors')?.symbols).toContain('NVDA')
    expect(scopes.find((s) => s.id === 'list/Semiconductors')?.symbols).toEqual(['VIX'])
    expect(scopes.find((s) => s.id === 'paper')?.symbols).toHaveLength(0)
    expect(scopes.find((s) => s.id === 'list/lost')).toBeUndefined()
    expect(symbolPage(['NVDA', 'BAD/NAME', 'NVDA'], 10, 3).symbols).toEqual(['NVDA'])
  })
  it('excludes calendar entries, invalid dates and other tickers, and preserves analyst labels', () => {
    const data = sample('NVDA')
    const rows = linkedNews(
      [...data, { ...data[0], date: '2026-02-30' }, { ...data[1], symbol: 'GOOG' }],
      'NVDA',
    )
    expect(rows).toHaveLength(3)
    expect(filterNews(rows, { ...baseNews, topic: 'Analysts' })[0].symbols).toEqual(['NVDA'])
    expect(
      filterNews(rows, { ...baseNews, topic: 'Macro', words: 'Inflation DEMO' })[0].title,
    ).toContain('Treasury')
    expect(filterNews(rows, { ...baseNews, topic: 'Deals' })).toHaveLength(0)
  })
  it('sorts by instant, supports terms across columns and omits duplicate publications', () => {
    const first: DeskStory = {
      title: 'ABC reports earnings',
      publisher: 'Newswire',
      authors: 'Anne',
      symbols: ['ABC'],
      date: '2026-12-17T13:45:00Z',
    }
    const last = { ...first, title: 'ABC results', date: '2026-12-17T16:00:00Z' }
    expect(
      filterNews([first, last, first], { ...baseNews, words: 'anne abc news', oldest: true }),
    ).toEqual([first, last])
    expect(filterNews([first, last, first], baseNews)).toEqual([last, first])
  })
})
