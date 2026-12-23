import { expect, it, vi } from 'vitest'
import {
  dimensions,
  readWall,
  wallConfig,
  fillWall,
  uniqueFeeds,
  wallFeed,
  splitPair,
} from '../src/desktop/wallModel.ts'
import { loadWall } from '../src/desktop/wallFeeds.ts'
import { parseWorkspace } from '../src/lib/store.ts'
it('sanitizes private grid inputs and supports all 32 slots with mixed links', () => {
  const raw = wallConfig({
    rows: 4,
    columns: 8,
    tiles: [
      { pinned: 'SPY', secret: 'omitted' },
      { group: 1, interval: '1m' },
    ],
    heights: [0.2, 0, 1, 2],
  })
  expect(raw.tiles).toHaveLength(32)
  expect(raw.heights).toEqual([1, 1, 1, 1])
  expect(JSON.stringify(raw)).not.toContain('secret')
  expect(
    readWall({ active: raw, saved: [null, { name: ' ' }, { name: 'My prices', config: raw }] }, [])
      .saved,
  ).toHaveLength(1)
  expect(wallConfig({ rows: 5, columns: 9, tiles: [{ pinned: 'bad.' }] })).toMatchObject({
    rows: 2,
    columns: 3,
  })
  expect(
    fillWall(raw, ['SPY', 'AAPL', 'AAPL', 'TSLA'])
      .tiles.slice(0, 3)
      .map((t) => t.pinned),
  ).toEqual(['SPY', 'AAPL', 'TSLA'])
  const w = parseWorkspace(null)
  const one = wallFeed(w, { pinned: 'SPY', interval: '1d', session: 'extended', group: 0 })
  expect(one.session).toBe('regular')
  expect(uniqueFeeds([one, one])).toEqual([one])
})
it('resizes neighboring tracks without changing the weight total and preserves scrollable minimums', () => {
  const weights = splitPair([1, 1, 1], 0, 65)
  expect(weights).toEqual([1.3, 0.7, 1])
  const { total, starts, sizes } = dimensions(1380, weights, 300)
  expect(total).toBeCloseTo(1380)
  expect(starts[1]).toBe(sizes[0] + 6)
  expect(sizes[0]).toBeGreaterThan(sizes[1])
  const narrow = dimensions(400, weights, 300)
  expect(narrow.sizes.every((s) => s >= 300)).toBe(true)
  expect(narrow.sizes[0]).toBeGreaterThan(narrow.sizes[1])
  expect(narrow.total).toEqual(dimensions(400, [1, 1, 1], 300).total)
  expect(dimensions(400, weights, 300, false).total).toBe(912)
})
const feeds = ['A', 'A', 'B', 'C', 'D'].map((symbol) => ({
  symbol,
  interval: '1d' as const,
  session: 'regular' as const,
  key: symbol,
}))
it('deduplicates identical requests, spaces reads, halts on throttling and cancels before the next request', async () => {
  const order: string[] = []
  const read = vi.fn(async (_source: string, symbol: string) => {
    order.push(symbol)
    if (symbol === 'B') throw Error('Rate limit')
    return { bars: [], at: 100 }
  })
  const wait = vi.fn(async (_signal: AbortSignal, ms: number) => {
    order.push('wait ' + ms)
  })
  const out = vi.fn()
  await expect(loadWall(feeds, new AbortController().signal, out, read, wait)).rejects.toThrow(
    'data limit',
  )
  expect(order).toEqual(['A', 'wait 1250', 'B'])
  expect(out).toHaveBeenCalledTimes(2)
  const stop = new AbortController()
  await expect(loadWall(feeds, stop.signal, () => stop.abort(), read, wait)).rejects.toThrow()
  expect(read).toHaveBeenCalledTimes(3)
})
