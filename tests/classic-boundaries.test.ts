import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { additionalClassic, classicBoundaries } from '../src/discovery/classicBoundaries.ts'
import {
  defaultPatterns,
  detectPatterns,
  minimumHistory,
  patternTypes,
  recentPatterns,
  type PatternEvent,
  type Pivot,
} from '../src/discovery/patterns.ts'

const bars = (prices: number[]): Bar[] =>
  prices.map((close, i) => ({
    time: i + 1,
    open: close,
    close,
    high: close + 0.2,
    low: close - 0.2,
    volume: null,
  }))
const reflected = (prices: number[]) => prices.map((n) => 220 - n)
const last = (prices: number[], n: number) => [...prices.slice(0, -1), n]
const config = { ...defaultPatterns, strength: 1 }
type Id = keyof typeof additionalClassic
const find = (id: Id, prices: number[], cfg = config) =>
  detectPatterns(bars(prices), cfg).filter((e) => e.id === id && e.end === prices.length - 1)
const channel = [105, 100, 106, 112, 108, 104, 110, 116, 112, 112, 121]
const rectangle = [105, 100, 106, 112, 108, 100, 106, 112, 106, 106, 116]
const flag = [90, 78, 100, 122, 116, 110, 114, 118, 112, 106, 110, 110, 117]
const wedge = [90, 78, 100, 124, 116, 108, 111, 118, 113, 106, 109, 112, 107, 107, 115]
// Explicit final boundaries are independent of the detector. The data have
// nonzero wicks so a last price equal to the boundary still crosses by wick.
const samples: [Id, number[], number, number][] = [
  ['channelUpBull', channel, 119.2, 108.8],
  ['channelUpBear', last(channel, 105), 119.2, 108.8],
  ['channelDownBull', reflected(last(channel, 105)), 111.2, 100.8],
  ['channelDownBear', reflected(channel), 111.2, 100.8],
  ['rectangleBull', rectangle, 112.2, 99.8],
  ['rectangleBear', last(rectangle, 95), 112.2, 99.8],
  ['fallingWedgeBull', wedge, 107.7, 103.3],
  ['fallingWedgeBear', last(wedge, 99), 107.7, 103.3],
  ['risingWedgeBull', reflected(last(wedge, 99)), 116.7, 112.3],
  ['risingWedgeBear', reflected(wedge), 116.7, 112.3],
  ['flagBull', flag, 113.2, 102.8],
  ['flagBear', last(flag, 99), 113.2, 102.8],
  ['pennantBull', wedge, 107.7, 103.3],
  ['pennantBear', last(wedge, 99), 107.7, 103.3],
]
describe('confirmed Classic boundaries', () => {
  it('exercises every new formation in both breakout directions', () => {
    expect(samples.map((s) => s[0]).sort()).toEqual(Object.keys(additionalClassic).sort())
  })
  it.each(samples)(
    '%s waits for a close beyond both measured endpoints',
    (id, prices, resistance, support) => {
      const found = find(id, prices)
      expect(found).toHaveLength(1)
      const hit = found[0]
      const bullish = patternTypes[id].direction === 'Bullish'
      expect(hit.guides).toHaveLength(2)
      expect(hit.shape?.resistance).toBeCloseTo(resistance, 10)
      expect(hit.shape?.support).toBeCloseTo(support, 10)
      expect(hit.pivots.every((p) => p.index + config.strength <= hit.end)).toBe(true)
      expect(hit.end + 1).toBeGreaterThanOrEqual(minimumHistory([id], 'All', config))
      for (const [index, guide] of hit.guides.entries()) {
        expect(guide[1].index).toBe(hit.end)
        expect(guide[1].price).toBeCloseTo(index === 0 ? resistance : support, 10)
      }
      expect(find(id, last(prices, bullish ? resistance : support))).toEqual([])
      expect(find(id, prices.slice(0, -1))).toEqual([])
      expect(recentPatterns(found, prices.length, 1, [id], bullish ? 'Bearish' : 'Bullish')).toEqual([])
      expect(recentPatterns(found, prices.length, 1, [id], bullish ? 'Bullish' : 'Bearish')).toEqual(
        found,
      )
      const full = detectPatterns(bars([...prices, 106, 120, 92, 95, 100, 126, 95]), config)
      for (let n = 1; n <= prices.length; n++) {
        const expected = full.filter((e) => e.shape && e.end < n)
        expect(detectPatterns(bars(prices.slice(0, n)), config).filter((e) => e.shape)).toEqual(expected)
      }
    },
  )
  it('distinguishes parallel channels, flat rectangles and converging wedges', () => {
    const rising = find('channelUpBull', channel)[0]
    expect(rising.shape).toMatchObject({ turns: 4, lowerSlope: 1, upperSlope: 1 })
    expect(find('rectangleBull', channel)).toHaveLength(0)
    expect(find('channelUpBull', rectangle)).toHaveLength(0)
    expect(find('rectangleBull', rectangle)[0].shape).toMatchObject({
      turns: 4,
      lowerSlope: 0,
      upperSlope: 0,
    })
    expect(find('fallingWedgeBull', wedge)[0].shape).toMatchObject({
      turns: 5,
      lowerSlope: -0.5,
      upperSlope: -1.5,
    })
    expect(find('channelDownBull', wedge)).toHaveLength(0)
    // Growing instead of shrinking separation between falling edges.
    expect(
      find(
        'fallingWedgeBull',
        [90, 78, 100, 124, 116, 108, 111, 122, 113, 102, 109, 120, 107, 107, 125],
      ),
    ).toHaveLength(0)
    const missedMiddle = wedge.slice()
    missedMiddle[7] = 115
    expect(find('fallingWedgeBull', missedMiddle)).toEqual([])
    const uneven = channel.slice()
    uneven[7] = 115.6
    expect(find('channelUpBull', uneven)).toHaveLength(1)
    expect(find('channelUpBull', uneven, { ...config, tolerance: 0.1 })).toHaveLength(0)
  })
  it('requires the initial steep pole, includes its duration and preserves the independent underlying match', () => {
    const hit = find('flagBull', flag)[0]
    expect(hit.start).toBe(1)
    expect(hit.guides[0][0].index).toBe(3)
    expect(hit.shape?.pole?.height).toBeCloseTo(44.4, 10)
    expect(hit.shape?.pole?.bars).toBe(2)
    expect(find('flagBear', reflected(flag))[0].shape?.pole?.height).toBeCloseTo(-44.4, 10)
    expect(find('pennantBear', reflected(wedge))[0].shape?.pole?.height).toBeCloseTo(-46.4, 10)
    const weak = [114, 111, 116, ...flag.slice(3)]
    expect(find('flagBull', weak)).toHaveLength(0)
    expect(find('channelDownBull', weak)).toHaveLength(1)
    const absent = wedge.slice(2)
    expect(find('pennantBull', absent)).toHaveLength(0)
    expect(find('fallingWedgeBull', absent)).toHaveLength(1)
    expect(find('flagBull', flag, { ...config, maxLength: 11 })).toHaveLength(0)
    expect(find('channelDownBull', flag, { ...config, maxLength: 11 })).toHaveLength(1)
    expect(find('flagBull', flag, { ...config, minLength: 13 })).toHaveLength(0)
    expect(minimumHistory(['pennantBull'], 'All', { ...config, strength: 5, maxLength: 12 })).toBe(
      Infinity,
    )
  })
  it('rejects re-entries, crossed wedge boundaries and a pole shallower than the consolidation', () => {
    const emit = (prices: number[], swings: Pivot[]) => {
      const events: PatternEvent[] = []
      classicBoundaries(bars(prices), prices.length - 1, swings, config, events)
      return events.map((e) => e.id)
    }
    const asTurns = (prices: number[], indices: number[]) => {
      const data = bars(prices)
      return indices.map((index, n) => ({
        index,
        price: n % 2 === 0 ? data[index].low : data[index].high,
        high: n % 2 === 1,
      }))
    }
    const turns = asTurns(channel, [1, 3, 5, 7])
    expect(emit(channel, turns)).toContain('channelUpBull')
    expect(emit([...channel, 117, 130], turns)).not.toContain('channelUpBull')
    // The same fitted wedge would have crossed by the final observation.
    expect(
      emit(
        [...wedge.slice(0, 12), 107, 107, 106, 106, 105, 105, 105, 115],
        asTurns(wedge, [1, 3, 5, 7, 9, 11]),
      ),
    ).not.toContain('fallingWedgeBull')
    const slower = [110, 100, ...Array.from({ length: 23 }, (_, i) => 101 + i * 0.9), ...flag.slice(3)]
    const ids = emit(slower, asTurns(slower, [1, 25, 27, 29, 31]))
    expect(ids).toContain('channelDownBull')
    expect(ids).not.toContain('flagBull')
  })
})
