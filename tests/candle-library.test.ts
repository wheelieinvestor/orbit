import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import {
  additionalCandles,
  candleDefaults,
  isLibraryCandle,
  type CandleId,
} from '../src/discovery/candleLibrary.ts'
import {
  defaultPatterns,
  detectPatterns,
  minimumHistory,
  patternIds,
  patternIssue,
  patternTypes,
  recentPatterns,
  usableBars,
  type PatternConfig,
} from '../src/discovery/patterns.ts'

const c = (
  open: number,
  close: number,
  high = Math.max(open, close) + 0.2,
  low = Math.min(open, close) - 0.2,
): Bar => ({ open, close, high, low, time: 1, volume: null })
const m = (open: number, close: number) => c(open, close, Math.max(open, close), Math.min(open, close))
const dated = (bars: Bar[]) => bars.map((v, i) => ({ ...v, time: i + 1 }))
const mirror = (bars: Bar[]) =>
  bars.map((b) => ({
    ...b,
    open: 200 - b.open,
    close: 200 - b.close,
    high: 200 - b.low,
    low: 200 - b.high,
  }))
const seed = (up: boolean) =>
  Array.from({ length: 20 }, (_, i) => {
    const close = 100 + (up ? 1 : -1) * (i - 19)
    return c(close - (up ? 2 : -2), close)
  })
const rise = seed(true),
  fall = seed(false),
  D = c(100, 94),
  U = c(100, 106)
const low = (n: number) => c(100, 101, 102, n)
const fractal = [99, 98, 96, 97, 99].map(low)
const step = [c(100, 101), c(102, 103, 104, 101), c(101, 99, 102, 95), c(100, 103, 104, 98)]
type Case = { id: CandleId; pass: Bar[]; miss: Bar[] }
const cases: Case[] = []
// Near misses change one OHLC candle and keep both histories structurally valid.
function one(id: CandleId, prior: Bar[], formation: Bar[], changed: Bar, inverse?: CandleId) {
  const pass = dated([...prior, ...formation])
  const miss = dated([...pass.slice(0, -1), changed])
  cases.push({ id, pass, miss })
  if (inverse) cases.push({ id: inverse, pass: mirror(pass), miss: mirror(miss) })
}

one('abandonedBabyUp', fall, [D, c(91, 91), c(93, 99)], c(93, 99, 100, 91.1), 'abandonedBabyDown')
one('beltHoldUp', rise, [c(94, 99)], c(96, 101))
one('beltHoldDown', rise, [c(104, 99)], c(102, 97))
one('breakawayUp', fall, [D, c(90, 88), c(87, 86), c(85, 84), c(84, 92)], c(84, 94), 'breakawayDown')
one('haramiCrossUp', fall, [D, c(96, 96)], c(96, 96.02), 'haramiCrossDown')
one('kickingUp', fall, [m(100, 96), m(101, 105)], m(100, 105), 'kickingDown')
one('longLeggedDojiUp', fall, [c(95, 95, 100, 90)], c(95, 95, 99, 90), 'longLeggedDojiDown')
one('marubozuUp', fall, [m(96, 101)], c(96, 101), 'marubozuDown')
one('meetingLinesUp', fall, [D, c(90, 94)], c(90, 94.2), 'meetingLinesDown')
one('separatingLinesUp', rise, [D, m(100, 105)], m(101, 105), 'separatingLinesDown')
one('sideBySideWhiteLinesUp', rise, [U, c(108, 110), c(108, 110)], c(108.2, 110.2))
one('sideBySideWhiteLinesDown', fall, [D, c(90, 92), c(90, 92)], c(90.2, 92.2))
one(
  'threeLineStrikeUp',
  rise,
  [U, c(104, 110), c(108, 114), c(116, 99)],
  c(116, 100),
  'threeLineStrikeDown',
)
one('triStarUp', fall, [c(94, 94), c(91, 91), c(94, 94)], c(91, 91), 'triStarDown')
one('williamsFractalUp', [], fractal, low(96), 'williamsFractalDown')
one('zigZagStepPatternUp', [], step, c(100, 101, 104, 98), 'zigZagStepPatternDown')
one('advanceBlock', rise, [c(99, 106), c(104, 109, 115), c(107, 111, 118)], c(107, 111, 112))
one('deliberation', rise, [U, c(104, 110), c(112, 112.5)], c(112, 114))
one('upsideGapThreeMethods', rise, [U, c(110, 116), c(114, 105)], c(114, 107), 'downsideGapThreeMethods')
one('upsideTasukiGap', rise, [U, c(110, 116), c(114, 108)], c(114, 105), 'downsideTasukiGap')
one(
  'risingThreeMethods',
  rise,
  [U, c(105, 104.5), c(104, 103.5), c(103, 102.5), c(102, 109)],
  c(102, 106),
  'fallingThreeMethods',
)
one('hangingMan', rise, [c(102, 102.5, 102.5, 99)], c(102, 102.5, 102.7, 99))
one('identicalThreeCrows', rise, [D, c(94, 88), c(88, 82)], c(87.9, 82))
one('inNeck', fall, [D, c(91, 94.05)], c(91, 94.3))
one('onNeck', fall, [D, c(91, 93.8)], c(91, 93.81))
one('thrusting', fall, [D, c(91, 95)], c(91, 97))
one(
  'highPriceGappingPlay',
  rise,
  [m(100, 106), c(106, 106.05), c(106, 106.05), c(106, 106.05), c(108, 113)],
  c(106, 113),
  'lowPriceGappingPlay',
)
one('oneWhiteSoldier', fall, [D, c(96, 102)], c(96, 100), 'oneBlackCrow')
one('threeInsideUp', fall, [D, c(95, 95.5), c(95.25, 97)], c(95.25, 95.5), 'threeInsideDown')
one('threeOutsideUp', fall, [D, c(93, 102), c(101, 104)], c(101, 102), 'threeOutsideDown')
one('twoCrows', rise, [U, c(111, 109), c(110, 105)], c(110, 106))
one('upsideGapTwoCrows', rise, [U, c(111, 109), c(112, 107)], c(112, 109))
one('concealingBabySwallow', fall, [m(100, 94), m(94, 90), c(88, 86, 95, 85), m(96, 84)], m(95, 84))
one('homingPigeon', fall, [D, c(99, 98.5)], c(99, 97))
one('invertedHammer', fall, [D, c(94, 94.5, 97, 94)], c(94, 94.5, 97, 93.8))
one('matchingLow', fall, [D, c(98, 94)], c(98, 94.2))
one('matHold', rise, [U, c(111, 109), c(105, 104.5), c(104, 103.5), c(108, 112)], c(108, 111))
one('morningDojiStar', fall, [D, c(91, 91), c(93, 99)], c(93, 97), 'eveningDojiStar')
one('stickSandwich', fall, [D, c(95, 98), c(98, 94)], c(98, 94.2))
one('threeStarsInTheSouth', fall, [c(100, 94, 100, 84), c(97, 93, 97, 86), m(93, 92.5)], c(93, 92.5))
one('uniqueThreeRiverBottom', fall, [D, c(99, 96, 100, 88), c(95, 95.5)], c(95, 96.5))

const find = (id: CandleId, bars: Bar[], opts: Partial<PatternConfig> = {}) =>
  detectPatterns(dated(bars), { ...defaultPatterns, ...opts }).filter(
    (event) => event.id === id && event.end === bars.length - 1,
  )
describe('candlestick library', () => {
  it('has unambiguous names and includes positive and negative fixtures for every directional addition', () => {
    expect(cases.map((v) => v.id).sort()).toEqual(Object.keys(additionalCandles).sort())
    expect(new Set(Object.values(additionalCandles).map((v) => v.title)).size).toBe(47)
    expect(new Set(patternIds.map((k) => patternTypes[k].name.toLowerCase())).size).toBe(
      patternIds.length,
    )
  })
  it.each(cases)(
    '$id confirms on a completed bar, rejects a near miss and never backdates',
    ({ id, pass, miss }) => {
      expect(usableBars(pass) && usableBars(miss)).toBe(true)
      const matches = find(id, pass)
      expect(matches).toHaveLength(1)
      expect(matches[0].candle).toBeDefined()
      expect(find(id, miss)).toHaveLength(0)
      const n = minimumHistory([id], 'All', defaultPatterns)
      expect(n).toBeLessThanOrEqual(pass.length)
      expect(find(id, pass.slice(1 - n))).toHaveLength(0)
      const before = detectPatterns(pass).filter((v) => isLibraryCandle(v.id))
      const later = detectPatterns(dated([...pass, c(90, 125), c(104, 87), c(90, 90)])).filter(
        (v) => isLibraryCandle(v.id) && v.end < pass.length,
      )
      expect(later).toEqual(before)
      expect(recentPatterns(matches, pass.length, 1, [id], patternTypes[id].direction)).toHaveLength(1)
      expect(recentPatterns(matches, pass.length, 1, [id], 'Neutral')).toHaveLength(0)
    },
  )
  it('separates an ordered trend from the least-squares slope of the preceding closes', () => {
    const path = [...fall.slice(0, -1), c(103, 101), D, c(96, 102)]
    expect(find('oneWhiteSoldier', path)).toHaveLength(0)
    expect(find('oneWhiteSoldier', path, { trendMethod: 'slope' })[0].candle?.slope).toBe(-0.5)
    expect(
      find('oneWhiteSoldier', path, { trendMethod: 'slope', trendCloses: 4 })[0].candle?.slope,
    ).toBeCloseTo(-0.7, 10)
    expect(
      find('oneWhiteSoldier', [...fall.slice(0, -1), c(103, 102), D, c(96, 102)], {
        trendMethod: 'slope',
      }),
    ).toEqual([])
    const block = [...rise, c(99, 106), c(104, 109, 115), c(107, 111, 118)]
    expect(find('advanceBlock', block, { advanceFactor: 0.8 })).toHaveLength(1)
    expect(find('advanceBlock', block, { advanceFactor: 0.79 })).toHaveLength(0)
    expect(find('advanceBlock', [...rise, U, ...block.slice(-2)])).toHaveLength(0)
  })
  it('avoids turning exact fractional thresholds into positive signals by subtraction', () => {
    expect(find('marubozuUp', [...fall, c(97, 100, 100.1, 97)])).toHaveLength(0)
    expect(find('marubozuUp', [...fall, c(97, 100, 100.099, 97)])).toHaveLength(1)
    expect(find('longLeggedDojiUp', [...fall, c(95, 95.1, 100, 90)])).toHaveLength(0)
    expect(find('longLeggedDojiUp', [...fall, c(95, 95.099, 100, 90)])).toHaveLength(1)
  })
  it('uses the preceding mean, strict trend tests and explicit equality tolerances', () => {
    const soldier = [...fall, D, c(96, 102)]
    expect(find('oneWhiteSoldier', soldier)[0].candle).toEqual({ mean: 2, lookback: 20, trend: 3 })
    expect(find('oneWhiteSoldier', soldier.slice(-5), { bodyLookback: 3 })).toHaveLength(1)
    expect(find('oneWhiteSoldier', soldier.slice(-5), { bodyLookback: 3, trendCloses: 4 })).toHaveLength(
      0,
    )
    expect(find('oneWhiteSoldier', [...fall.slice(0, -1), c(103, 101), D, c(96, 102)])).toHaveLength(0)
    expect(find('inNeck', [...fall, D, c(91, 94.05)], { nearPercent: 0 })).toHaveLength(0)
    expect(find('inNeck', [...fall, D, c(91, 94)], { nearPercent: 0 })).toHaveLength(1)
    expect(find('hangingMan', [...rise, c(102, 102.5, 102.5, 99)], { shadowFactor: 6 })).toHaveLength(0)
    expect(find('homingPigeon', [...fall, D, c(99, 98.5)], { shortFactor: 0.2 })).toHaveLength(0)
  })
  it('delays tied fractal pivots, ignores ambiguous outside bars and honors both flanks', () => {
    const tied = [99, 98, 96, 97, 96, 97, 99].map(low)
    expect(find('williamsFractalUp', tied.slice(0, -1))).toEqual([])
    expect(find('williamsFractalUp', tied)[0]).toMatchObject({
      start: 0,
      end: 6,
      pivots: [{ price: 96, index: 4 }],
      candle: { sides: 2 },
    })
    const both = [...fractal]
    both[2] = c(100, 101, 103, 96)
    expect(find('williamsFractalUp', both)).toEqual([])
    expect(find('williamsFractalDown', both)).toEqual([])
    expect(find('williamsFractalUp', fractal, { fractalSides: 3 })).toEqual([])
    expect(find('williamsFractalUp', [low(99), ...fractal, low(98)], { fractalSides: 3 })).toHaveLength(
      1,
    )
  })
  it('requires a strict percentage plus amount plus Wilder ATR reversal, without a terminal guess', () => {
    const id = 'zigZagStepPatternUp'
    expect(find(id, step.slice(0, -1))).toEqual([])
    expect(find(id, step)[0]).toMatchObject({ end: 3, candle: { threshold: 1.04, movement: 9 } })
    expect(find(id, step, { stepPercent: 0, stepAmount: 9 })).toEqual([])
    expect(find(id, step, { stepPercent: 0, stepAmount: 8.99 })).toHaveLength(1)
    expect(find(id, step, { stepAtr: 1 })).toEqual([])
    // TRs through the low pivot are 1.4, 3, 8. The 2-bar Wilder value is 5.1.
    const opts = { stepAtr: 1, stepPeriod: 2, stepAmount: 2 }
    expect(find(id, step, opts)[0].candle?.threshold).toBeCloseTo(8.14, 10)
    expect(find(id, step, { ...opts, stepAmount: 3 })).toEqual([])
    expect(find(id, [...step.slice(0, -1), c(99, 103, 104, 98)])).toHaveLength(1)
    expect(find(id, [...step.slice(0, -1), c(101, 103, 104, 98)])).toEqual([])
  })
  it('rejects sparse, unbounded, malformed and invalid inputs without leaking a partial result', () => {
    const valid = dated([...fall, D, c(96, 102)])
    const sparse = valid.slice()
    delete sparse[2]
    for (const bars of [
      sparse,
      [...valid, { ...valid[0], time: 30, high: Infinity }],
      dated(Array(301).fill(c(1, 2))),
    ])
      expect(detectPatterns(bars)).toEqual([])
    const flat = dated(Array(300).fill(m(1, 1)))
    expect(detectPatterns(flat).filter((e) => isLibraryCandle(e.id))).toEqual([])
    for (const field of Object.keys(candleDefaults)) {
      for (const bad of [NaN, Infinity, -1, '1', null]) {
        const cfg = { ...defaultPatterns, [field]: bad }
        expect(patternIssue(cfg)).not.toBe('')
        expect(detectPatterns(valid, cfg)).toEqual([])
      }
    }
  })
})
