import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import {
  canForm,
  classicMeasures,
  passesSensitivity,
  reviewBreakouts,
  standard,
} from '../src/discovery/classicReview.ts'
import {
  defaultPatterns,
  detectPatterns,
  patternIds,
  recentPatterns,
  type PatternId,
} from '../src/discovery/patterns.ts'

const data = (prices: number[]): Bar[] =>
  prices.map((close, i) => ({
    open: close,
    close,
    low: close - 0.2,
    high: close + 0.2,
    volume: 100,
    time: i + 1,
  }))
const opposite = (prices: number[]) => prices.map((c) => 220 - c)
const cfg = { ...defaultPatterns, strength: 1 }
const bottom = [110, 109, 107, 100, 104, 108, 105, 100, 103]
const triple = [110, 109, 107, 100, 104, 108, 105, 100, 103, 107, 105, 100, 104]
const inverse = [110, 109, 107, 100, 104, 108, 105, 94, 103, 108, 105, 100, 104]
const triangle = [90, 93, 95, 100, 110, 105, 100, 105, 110, 107, 103, 108]
const symmetric = [90, 93, 95, 100, 115, 105, 100, 105, 111, 107, 103, 108]
const rectangle = [105, 100, 106, 112, 108, 100, 106, 112, 106, 106]
const channel = [105, 100, 106, 112, 108, 104, 110, 116, 112, 112]
const flag = [90, 78, 100, 122, 116, 110, 114, 118, 112, 106, 110, 110]
const wedge = [90, 78, 100, 124, 116, 108, 111, 118, 113, 106, 109, 112, 107, 107]
const cases: [PatternId[], number[]][] = [
  [['bottom'], bottom],
  [['top'], opposite(bottom)],
  [['tripleBottom'], triple],
  [['tripleTop'], opposite(triple)],
  [['inverse'], inverse],
  [['shoulders'], opposite(inverse)],
  [['ascending'], triangle],
  [['descending'], opposite(triangle)],
  [['symmetricUp'], symmetric],
  [['symmetricDown'], opposite(symmetric)],
  [['rectangleBull', 'rectangleBear'], rectangle],
  [['channelUpBull', 'channelUpBear'], channel],
  [['channelDownBull', 'channelDownBear'], opposite(channel)],
  [['flagBull', 'flagBear'], flag],
  [['pennantBull', 'pennantBear'], wedge],
  [['fallingWedgeBull', 'fallingWedgeBear'], wedge],
  [['risingWedgeBull', 'risingWedgeBear'], opposite(wedge)],
]
const events = (bars: Bar[], picks: PatternId[]) =>
  recentPatterns(detectPatterns(bars, cfg, true), bars.length, 10, picks, 'All')
describe('current Classic formations', () => {
  it('exercises every rule with a defined setup, excluding trailing range and non-Classic patterns', () => {
    expect(cases.flatMap(([ids]) => ids).sort()).toEqual(patternIds.filter(canForm).sort())
  })
  it.each(cases)(
    'reports the unbroken pivots for %j once after their right neighbors are known',
    (ids, prices) => {
      const bars = data(prices)
      const all = events(bars, ids)
      const found = reviewBreakouts(all, bars, 'Emerging')
      expect(found).toHaveLength(1)
      const e = found[0]
      expect(e.end).toBe(bars.length - 1)
      expect(e.emerging?.resistance).toBeGreaterThanOrEqual(prices.at(-1)!)
      expect(e.emerging?.support).toBeLessThanOrEqual(prices.at(-1)!)
      expect(e.guides).toHaveLength(2)
      expect(e.pivots.every((p) => p.index + cfg.strength <= e.end)).toBe(true)
      expect(e.descriptor?.direction).toBe('Neutral')
      expect(e.descriptor?.name).toMatch(/^Emerging/)
      if (ids.length > 1) expect(e.emerging?.side).toBe('Both')
      expect(classicMeasures(e, bars)).toMatchObject({
        reference: null,
        volume: null,
        breakout: null,
        level: null,
      })
      expect(reviewBreakouts(all, bars, 'Completed').some((e) => e.emerging)).toBe(false)
      expect(detectPatterns(bars, cfg)).toEqual(
        detectPatterns(bars, cfg, true).filter((h) => !h.emerging),
      )
    },
  )
  it('tests selected sides before grouping and does not mutate the source detections', () => {
    const bars = data(rectangle)
    const both = events(bars, ['rectangleBull', 'rectangleBear'])
    const unchanged = structuredClone(both)
    for (const [direction, side] of [
      ['Bullish', 'Above'],
      ['Bearish', 'Below'],
    ] as const) {
      const hits = recentPatterns(both, bars.length, 1, ['rectangleBull', 'rectangleBear'], direction)
      expect(reviewBreakouts(hits, bars, 'Both')[0].emerging?.side).toBe(side)
    }
    expect(reviewBreakouts(both, bars, 'Emerging')).toHaveLength(1)
    expect(both).toEqual(unchanged)
  })
  it('cannot show a pending setup before the last swing, beyond the length cap or from a stale sample', () => {
    const bars = data(bottom)
    const earlier = bars.slice(0, -1)
    expect(events(earlier, ['bottom'])).toEqual([])
    const upcoming = events(bars, ['bottom'])
    expect(upcoming).toHaveLength(1)
    expect(reviewBreakouts(upcoming, data([...bottom, 110]), 'Emerging')).toEqual([])
    expect(
      detectPatterns(bars, { ...cfg, maxLength: 5, minLength: 3 }, true).some((e) => e.id === 'bottom'),
    ).toBe(false)
    expect(detectPatterns(bars, { ...cfg, strength: 2 }, true).some((e) => e.id === 'bottom')).toBe(
      false,
    )
    expect(detectPatterns([...bars, bars[0]], cfg, true)).toEqual([])
  })
  it('treats touch and wick as unconfirmed and a close through resistance as completed', () => {
    const touch = data([...rectangle, 112.2])
    const hit = events(touch, ['rectangleBull'])[0]
    expect(hit.emerging).toBeDefined()
    expect(touch.at(-1)!.high).toBeGreaterThan(hit.emerging!.resistance)
    const confirmed = data([...rectangle, 116])
    const finished = events(confirmed, ['rectangleBull'])[0]
    expect(finished.emerging).toBeUndefined()
    expect(reviewBreakouts([finished], confirmed, 'Emerging')).toEqual([])
    const returnInside = data([...rectangle, 116, 109])
    expect(events(returnInside, ['rectangleBull']).every((e) => !e.emerging)).toBe(true)
  })
  it('never changes completed results or their measured values after appending later data', () => {
    const prices = [...bottom, 110, 104, 99, ...wedge, 115, 40, 130]
    const all = data(prices)
    const complete = detectPatterns(all, cfg, true).filter((e) => !e.emerging)
    for (let n = 1; n <= all.length; n++) {
      const subset = all.slice(0, n)
      const events = detectPatterns(subset, cfg, true)
      const confirmed = events.filter((e) => !e.emerging)
      expect(confirmed).toEqual(complete.filter((e) => e.end < n))
      expect(events.every((e) => !e.emerging || e.end === n - 1)).toBe(true)
      for (const e of confirmed.filter((e) => canForm(e.id)))
        expect(classicMeasures(e, subset)).toEqual(classicMeasures(e, all))
    }
  })
  it.each(['bottom', 'top'] as const)(
    'does not resurrect a %s that broke before the last swing was confirmed',
    (id) => {
      const detect = (prices: number[]) =>
        detectPatterns(
          data(id === 'top' ? opposite(prices) : prices),
          { ...cfg, strength: 2 },
          true,
        ).filter((e) => e.id === id)
      const pivots = bottom.slice(0, -1)
      // First crossing at 8. The low/high at 7 becomes observable only at 9.
      expect(detect([...pivots, 110, 103])).toEqual([])
      expect(detect([...pivots, 110, 103, 111])).toEqual([])
      // A wick through the neckline with an exact touch at the close remains eligible.
      expect(detect([...pivots, 108.2, 103, 111])).toMatchObject([{ end: 10 }])
    },
  )
})
describe('transparent Classic measurements', () => {
  it('measures one pre-break height and excludes the confirmation bar from volume and range', () => {
    const bars = data([...rectangle, 116])
    bars.at(-1)!.high = 700
    bars.at(-1)!.volume = 150
    const hit = events(bars, ['rectangleBull'])[0]
    const stats = classicMeasures(hit, bars)
    expect(stats.height).toBeCloseTo(12.4)
    expect(stats.reference).toBeCloseTo(124.6)
    expect(stats.volume).toBe(50)
    expect(stats.breakout).toBeCloseTo((100 * 3.8) / 112.2)
    expect(stats.uniformity).toBe(100)
    expect(stats.clarity).toBe(100)
    expect(passesSensitivity(hit, bars, { ...standard, volume: 2 })).toBe(true)
    expect(passesSensitivity(hit, bars, { ...standard, volume: 3 })).toBe(false)
    const down = data([...rectangle, 95])
    expect(classicMeasures(events(down, ['rectangleBear'])[0], down).reference).toBeCloseTo(87.4)
  })
  it('uses the observed initial move for continuation and reversal and handles missing history', () => {
    const bars = data(bottom)
    const hit = events(bars, ['bottom'])[0]
    expect(classicMeasures(hit, bars).initial).toBeCloseTo((-100 * 3) / 110)
    expect(
      passesSensitivity(hit, bars, {
        ...standard,
        initial: 5,
        trend: 'Reversal',
        volume: 5,
        breakout: 5,
      }),
    ).toBe(true)
    expect(passesSensitivity(hit, bars, { ...standard, trend: 'Continuation' })).toBe(false)
    const rect = data(rectangle)
    const early = events(rect, ['rectangleBull'])[0]
    expect(passesSensitivity(early, rect, { ...standard, initial: 1 })).toBe(false)
    const pole = data(flag)
    expect(classicMeasures(events(pole, ['flagBull'])[0], pole).trend).toBe('Continuation')
    expect(classicMeasures(events(pole, ['flagBear'])[0], pole).trend).toBe('Reversal')
  })
  it('declines unavailable volume tests, including missing, negative or invalid formation volumes', () => {
    const bars = data([...rectangle, 116])
    const hit = events(bars, ['rectangleBull'])[0]
    bars.at(-1)!.volume = 900
    for (const volume of [null, -5, NaN, Infinity]) {
      bars[5].volume = volume
      expect(passesSensitivity(hit, bars, { ...standard, volume: 1 })).toBe(false)
      expect(passesSensitivity(hit, bars, standard)).toBe(true)
    }
    for (const bar of bars) bar.volume = 0
    expect(classicMeasures(hit, bars).volume).toBeNull()
  })
  it('filters Classic per rule and leaves candle choices alone', () => {
    const bars = data([...rectangle, 116])
    const hits = events(bars, ['doji', 'rectangleBull'])
    const selected = reviewBreakouts(hits, bars, 'Both', {
      baseline: { ...standard, volume: 4 },
      custom: { rectangleBull: standard },
    })
    expect(selected.some((h) => h.id === 'rectangleBull')).toBe(true)
    expect(selected.some((h) => h.id === 'doji')).toBe(true)
    expect(
      reviewBreakouts(hits, bars, 'Both', { baseline: { ...standard, volume: 4 }, custom: {} }).every(
        (h) => h.id === 'doji',
      ),
    ).toBe(true)
  })
})
