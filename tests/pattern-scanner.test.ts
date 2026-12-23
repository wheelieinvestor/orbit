import { afterEach, expect, it, describe, vi } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { demoBars } from '../src/fixtures/demo.ts'
import {
  defaultPatterns,
  detectPatterns,
  minimumHistory,
  patternDetector,
  patternIds,
  patternIssue,
  patternTypes,
  recentPatterns,
  type PatternId,
} from '../src/discovery/patterns.ts'
import {
  batchIssue,
  collectPatterns,
  patternLimit,
  scanPause,
  type PatternBatch,
  type PatternSeries,
} from '../src/discovery/patternHistory.ts'

const c = (
  open: number,
  close: number,
  high = Math.max(open, close) + 0.1,
  low = Math.min(open, close) - 0.1,
): Bar => ({ open, close, high, low, time: 1, volume: null })
const dated = (bars: Bar[]) => bars.map((b, i) => ({ ...b, time: i + 1 }))
const flat = (prices: number[]) => dated(prices.map((p) => c(p, p, p + 0.2, p - 0.2)))
const mirror = (bars: Bar[]) =>
  bars.map((b) => ({
    ...b,
    open: 220 - b.open,
    close: 220 - b.close,
    high: 220 - b.low,
    low: 220 - b.high,
  }))
const falling = [c(14, 13), c(13, 12), c(11, 10)]
const config = { ...defaultPatterns, strength: 1 }
const codes = (bars: Bar[]) => detectPatterns(bars, config).map((hit) => hit.id)
const bottom = [110, 109, 107, 100, 104, 108, 105, 100, 103, 110]
const triples = [110, 109, 107, 100, 104, 108, 105, 100, 103, 107, 105, 100, 104, 110]
const inverse = [110, 109, 107, 100, 104, 108, 105, 94, 103, 108, 105, 100, 104, 110]
const triangle = [90, 93, 95, 100, 110, 105, 100, 105, 110, 107, 103, 108, 112]
const classic: [PatternId, PatternId, number[]][] = [
  ['bottom', 'top', bottom],
  ['tripleBottom', 'tripleTop', triples],
  ['inverse', 'shoulders', inverse],
  ['ascending', 'descending', triangle],
  ['symmetricUp', 'symmetricDown', [90, 93, 95, 100, 115, 105, 100, 105, 111, 107, 103, 108, 112]],
]
const candles: [PatternId, PatternId, Bar[]][] = [
  ['hammer', 'star', [...falling, c(10.2, 10.5, 10.55, 9.4)]],
  ['engulfUp', 'engulfDown', [...falling, c(9.8, 11.3)]],
  ['haramiUp', 'haramiDown', [...falling, c(10.1, 10.4)]],
  ['piercing', 'cloud', [...falling, c(9.8, 10.8)]],
  ['morning', 'evening', [...falling, c(9.5, 9.6), c(9.8, 10.9)]],
  ['soldiers', 'crows', [c(9, 10), c(9.5, 11), c(10.5, 12)]],
]
describe('confirmed candlestick and chart formations', () => {
  it.each(candles)('detects %s and its mirror %s only with enough preceding data', (rise, fall, raw) => {
    const bars = dated(raw)
    expect(codes(bars)).toContain(rise)
    expect(codes(mirror(bars))).toContain(fall)
    expect(codes(bars.slice(1))).not.toContain(rise)
    expect(codes(bars.slice(0, -1))).not.toContain(rise)
  })
  it('requires a real range and treats an inside bar as strictly inside', () => {
    expect(codes(dated([c(9, 10, 11, 8), c(10, 10, 10.5, 9)]))).toEqual(['doji', 'inside'])
    expect(codes(dated([c(9, 10, 11, 8), c(10, 10, 11, 9)]))).toEqual(['doji'])
    expect(codes([c(10, 10, 10, 10)])).toEqual([])
  })
  it.each(classic)(
    'confirms %s and %s only on a close through a known boundary',
    (rise, fall, prices) => {
      const bars = flat(prices)
      const hit = detectPatterns(bars, config).find((e) => e.id === rise)!
      expect(hit.end).toBe(bars.length - 1)
      expect(hit.guides.length).toBeGreaterThan(0)
      expect(hit.pivots.every((p) => p.index + config.strength <= hit.end)).toBe(true)
      expect(codes(mirror(bars))).toContain(fall)
      expect(codes(bars.slice(0, -1))).not.toContain(rise)
      const almost = bars.slice(0, -1)
      almost[almost.length - 1] = { ...almost.at(-1)!, high: 130 }
      expect(codes(almost)).not.toContain(rise)
    },
  )
  it('limits structural length and tolerance without changing prior confirmations', () => {
    const uneven = flat([110, 109, 107, 100, 104, 108, 105, 101.5, 103, 110])
    expect(codes(uneven)).not.toContain('bottom')
    expect(detectPatterns(uneven, { ...config, tolerance: 2 }).map((h) => h.id)).toContain('bottom')
    expect(detectPatterns(flat(bottom), { ...config, maxLength: 6 }).map((h) => h.id)).not.toContain(
      'bottom',
    )
    expect(detectPatterns(flat(bottom), { ...config, minLength: 8 }).map((h) => h.id)).not.toContain(
      'bottom',
    )
  })
  it('uses trailing highs and lows and suppresses consecutive breaks until a reset', () => {
    const bars = flat([10, 10, 10, 12, 13, 10, 14])
    for (const [data, id] of [
      [bars, 'breakUp'],
      [mirror(bars), 'breakDown'],
    ] as const) {
      const hits = detectPatterns(data, { ...config, range: 3 }).filter((h) => h.id === id)
      expect(hits.map((h) => h.end)).toEqual([3, 6])
      expect(hits[0].guides[0][0].price).toBeCloseTo(id === 'breakUp' ? 10.2 : 209.8)
    }
  })
  it('every prefix produces exactly the same historical confirmations as the longer sample', () => {
    const bars = demoBars('NVDA', '1d', 'regular').slice(-96)
    const full = detectPatterns(bars)
    expect(full.length).toBeGreaterThan(3)
    for (let i = 1; i < bars.length; i++)
      expect(detectPatterns(bars.slice(0, i))).toEqual(full.filter((h) => h.end < i))
    expect(
      recentPatterns(full, bars.length, 8, patternIds, 'All').every((h) => h.end >= bars.length - 8),
    ).toBe(true)
    expect(
      recentPatterns(full, bars.length, 20, patternIds, 'Bullish').every(
        (h) => patternTypes[h.id].direction === 'Bullish',
      ),
    ).toBe(true)
    expect(recentPatterns(full, bars.length, 1, [], 'All')).toHaveLength(0)
  })
  it('marks insufficient histories using the shortest eligible rule and full swing confirmation lag', () => {
    expect(minimumHistory(['hammer', 'doji', 'morning'], 'Bullish', config)).toBe(4)
    expect(minimumHistory(['hammer', 'doji', 'morning'], 'Neutral', config)).toBe(1)
    expect(minimumHistory(['breakDown'], 'Bearish', config)).toBe(21)
    expect(minimumHistory(['inverse'], 'All', config)).toBe(9)
    expect(minimumHistory(['inverse'], 'Bearish', config)).toBe(0)
    expect(minimumHistory(['inverse'], 'All', { ...config, strength: 5, maxLength: 12 })).toBe(Infinity)
    for (const s of [1, 2, 3, 4, 5]) {
      const options = { ...config, strength: s }
      const data = demoBars('AMD', '1d', 'regular').slice(-180)
      for (const e of detectPatterns(data, options))
        expect(e.end + 1).toBeGreaterThanOrEqual(minimumHistory([e.id], 'All', options))
    }
  })
  it('reuses detections across incremental snapshots within a single filter configuration', () => {
    const detector = patternDetector(config)
    const bars = flat(bottom)
    expect(detector(bars)).toBe(detector(bars))
    expect(detector(bars)).toEqual(detectPatterns(bars, config))
    expect(patternDetector({ ...config, maxLength: 6 })(bars)).not.toEqual(detector(bars))
  })
  it('rejects broken ordered prices, invalid widths and nonfinite settings', () => {
    for (const bars of [[c(10, 11), c(11, 12)], [c(10, 11, 9, 8)], [c(10, 11, 11, 0)], [c(NaN, 11)]])
      expect(detectPatterns(bars)).toHaveLength(0)
    for (const patch of [
      { range: 2 },
      { strength: 6 },
      { strength: 1.5 },
      { within: 101 },
      { minLength: 90, maxLength: 10 },
      { tolerance: NaN },
      { tolerance: 0 },
    ]) {
      expect(patternIssue({ ...config, ...patch })).toBeTruthy()
    }
  })
})

const batch: PatternBatch = {
  symbols: ['NVDA', 'AMD', 'AMD'],
  source: 'aries',
  interval: '1d',
  ceiling: 1000,
}
afterEach(() => vi.useRealTimers())
describe('bounded manual pattern history', () => {
  it('paces and deduplicates, omits the open demo bar exactly once and consumes all prefiltered connected bars', async () => {
    vi.useFakeTimers()
    const read = vi.fn(async () => flat([10, 11, 12]))
    const out: PatternSeries[] = []
    const signal = new AbortController().signal
    const result = collectPatterns(batch, signal, read, (row) => out.push(row))
    await vi.advanceTimersByTimeAsync(scanPause - 1)
    expect(read).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await result
    expect(out.map((o) => o.symbol)).toEqual(['NVDA', 'AMD'])
    expect(out[0].bars).toHaveLength(3)
    await collectPatterns({ ...batch, source: 'demo' }, signal, read, (row) => out.push(row))
    expect(out[2].bars).toHaveLength(2)
  })
  it('stops after a cancellation, permission failure or rate failure with no automatic retry', async () => {
    const publish = vi.fn()
    for (const message of ['429', 'Session expired', 'Source mismatch']) {
      const read = vi.fn(async () => {
        throw Error(message)
      })
      await expect(collectPatterns(batch, new AbortController().signal, read, publish)).rejects.toThrow(
        /stopped/i,
      )
      expect(read).toHaveBeenCalledTimes(1)
    }
    const controller = new AbortController()
    const read = vi.fn(async () => {
      controller.abort()
      return flat([10, 11, 12])
    })
    await expect(collectPatterns(batch, controller.signal, read, publish)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(read).toHaveBeenCalledTimes(1)
    expect(publish).not.toHaveBeenCalled()
  })
  it('separates missing or future data from genuine nonmatches and rejects an excessive universe', async () => {
    const output: PatternSeries[] = []
    await collectPatterns(
      { ...batch, source: 'demo', ceiling: 1 },
      new AbortController().signal,
      async (_, s) => (s === 'NVDA' ? flat([11, 12, 13]) : []),
      (row) => output.push(row),
    )
    expect(output.map((o) => o.reason)).toEqual(['Invalid prices or time', 'No completed bars'])
    expect(
      batchIssue({ ...batch, symbols: Array.from({ length: patternLimit + 1 }, (_, i) => 'A' + i) }),
    ).toContain('up to')
    expect(batchIssue({ ...batch, symbols: [] })).toBeTruthy()
    expect(batchIssue({ ...batch, symbols: ['/x'] })).toBeTruthy()
  })
})
