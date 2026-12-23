import { describe, it, expect } from 'vitest'
import type { Bar } from '../shared/model.ts'
import {
  detectPatterns,
  defaultPatterns,
  patternIssue,
  minimumHistory,
  type PatternId,
} from '../src/discovery/patterns.ts'

const config = { ...defaultPatterns, strength: 1, minLength: 3, ratioTolerance: 0.1 }
// Flat candles isolate a known sequence of strict price turning points.
function series(points: number[]): Bar[] {
  const first = points[0] + (points[1] - points[0]) / 2
  const tail = (points.at(-1)! + points.at(-2)!) / 2
  return [first, ...points, tail].map((p, i) => ({
    time: i + 1,
    open: p,
    high: p,
    low: p,
    close: p,
    volume: null,
  }))
}
const ab = 78.6 * 0.618
const cases: [PatternId, PatternId, number[]][] = [
  ['retraceUp', 'retraceDown', [100, 200, 138.2]],
  ['extendUp', 'extendDown', [138.2, 200, 100]],
  ['abcdUp', 'abcdDown', [250, 188.2, 188.2 + 61.8 * 0.618, 188.2 + 61.8 * 0.618 - 100]],
  [
    'gartleyUp',
    'gartleyDown',
    [100, 200, 200 - ab, 200 - ab + ab * 0.618, 200 - ab + ab * 0.618 - 78.6],
  ],
  ['butterflyUp', 'butterflyDown', [100, 161.8, 121.8, 121.8 + 40 * 0.786, 61.8]],
  ['drivesUp', 'drivesDown', [250, 150, 211.8, 111.8, 173.6, 173.6 - 61.8 * 1.272]],
]
describe('Confirmed Fibonacci proportions', () => {
  it.each(cases)(
    'marks %s and mirrored %s only after the last point becomes observable',
    (bull, bear, points) => {
      for (const [levels, id] of [
        [points, bull],
        [points.map((x) => 400 - x), bear],
      ] as const) {
        const bars = series(levels)
        const hits = detectPatterns(bars, config).filter((h) => h.id === id)
        expect(hits).toHaveLength(1)
        const match = hits[0]
        expect(match.end).toBe(bars.length - 1)
        expect(match.evidence?.labels.length).toBe(points.length)
        expect(match.evidence?.checks.every((c) => Math.abs(c.target - c.actual) < 1e-8)).toBe(true)
        expect(match.pivots.map((p) => p.price)).toEqual(levels)
        expect(match.evidence?.levels.at(-1)?.price).toBeCloseTo(levels.at(-2)!)
        expect(detectPatterns(bars.slice(0, -1), config).some((h) => h.id === id)).toBe(false)
        const future = [...bars, { ...bars.at(-1)!, time: bars.length + 1, high: 400 }]
        expect(detectPatterns(future, config)).toContainEqual(match)
      }
    },
  )
  it('enforces proportional tolerance, minimum history and bounds on both sides of a swing', () => {
    const bars = series([100, 200, 137])
    const selected = (tol: number) =>
      detectPatterns(bars, { ...config, ratioTolerance: tol }).some((h) => h.id === 'retraceUp')
    expect(selected(1)).toBe(false)
    expect(selected(2)).toBe(true)
    expect(patternIssue({ ...config, ratioTolerance: NaN })).toMatch(/ratio tolerance/)
    expect(minimumHistory(['drivesUp'], 'All', config)).toBe(8)
    expect(minimumHistory(['gartleyUp'], 'Bearish', config)).toBe(0)
    expect(minimumHistory(['abcdDown'], 'All', { ...config, maxLength: 4 })).toBe(Infinity)
    expect(detectPatterns(series([100, 100, 100, 100, 100]), config).filter((h) => h.evidence)).toEqual(
      [],
    )
  })
})
