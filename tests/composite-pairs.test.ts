import { describe, expect, it } from 'vitest'
import type { Bar, Interval, Session } from '../shared/model.ts'
import { demoBars, DEMO_TIME } from '../src/fixtures/demo.ts'
import { loadComposite, recipe } from '../src/composite/model.ts'
import {
  alignPair,
  defaults,
  measurePair,
  pairLimit,
  pairStudies,
  type PairHistory,
  type Kind,
  type PairSpec,
} from '../src/composite/pairStudies.ts'

const epoch = (s: string) => Date.parse(s) / 1000
const minute = epoch('2026-12-14T14:30:00Z')
const bar = (time: number, close: number): Bar => ({
  time,
  open: close,
  high: 2 * close,
  low: close / 2,
  close,
  volume: 1,
})
function chart(
  data: Record<string, Bar[]>,
  interval: Interval = '1m',
  session: Session = 'regular',
  at = DEMO_TIME,
  firstAt = at,
) {
  return loadComposite(
    recipe(data.C ? '2*A-B+C' : '2*A-B', interval, session),
    'demo',
    async (symbol) => ({ source: 'demo', at: symbol === 'A' ? firstAt : at, data: data[symbol] }),
    new AbortController().signal,
  )
}
async function pair(a: number[], b: number[], times?: number[]) {
  const bars = (v: number[]) => v.map((n, i) => bar(times?.[i] ?? minute + i * 60, n))
  const c = await chart({ A: bars(a), B: bars(b) })
  return alignPair(c, c.rows[0], c.rows[1])
}
function read(input: PairHistory, kind: Kind, opts: Partial<PairSpec> = {}) {
  const result = measurePair(input, { ...defaults, kind, ...opts })
  expect(result.error).toBe('')
  return result.points
}

describe('Matched pair studies', () => {
  it('joins only the selected raw histories, ignoring expression order, weights and holes in other legs', async () => {
    const dates = [minute, minute + 60, minute + 120, minute + 180]
    const A = dates.map((t, i) => bar(t, 2 + i))
    const B = dates.map((t, i) => bar(t, 5 - i))
    const c = await chart({ A, B, C: [bar(minute, 10)] })
    const [a, b] = c.rows
    expect(c.bars.map((v) => v.close)).toEqual([9])
    const forward = alignPair(c, a, b)
    expect(read(forward, 'ratio').map((v) => v.value)).toEqual([2 / 5, 3 / 4, 4 / 3, 5 / 2])
    expect(read(alignPair(c, b, a), 'strength').map((v) => v.value)).toEqual([
      5 / 2,
      4 / 3,
      3 / 4,
      2 / 5,
    ])
    expect(read(forward, 'spread').map((v) => v.value)).toEqual([-3, -1, 1, 3])
    expect(read(forward, 'correlation', { length: 3 }).at(-1)!.value).toBeCloseTo(-1)
    expect(() => alignPair(c, a, a)).toThrow(/distinct/)
    expect(() => alignPair(c, a, { ...b })).toThrow(/distinct/)
    expect(c.bars.map((v) => v.close)).toEqual([9])
  })
  it('uses returns for beta and levels for correlation, handles lag and weights, and never fills warm-up', async () => {
    // Changes are [1, -.5, .25] vs [.25, .5, -.5].
    const data = await pair([100, 200, 100, 125], [80, 100, 150, 75])
    const beta = read(data, 'beta', { length: 3 })
    expect(beta.slice(0, -1).every((p) => Number.isNaN(p.value))).toBe(true)
    expect(beta[3].value).toBeCloseTo(-9 / 26, 12)
    expect(read(data, 'beta2', { length: 3 }).at(-1)!.value).toBeCloseTo(-1 / 6, 12)
    expect(read(data, 'weighted', { length: 3 }).at(-1)!.value).toBeCloseTo(-0.456, 12)
    expect(read(data, 'beta', { length: 2, lag: 2 }).at(-1)!.value).toBeCloseTo(1 / 3, 12)
    expect(read(data, 'correlation', { length: 2 }).at(-1)!.value).toBeCloseTo(-1)
    expect(read(data, 'correlation', { length: 2 })[1].value).toBeCloseTo(1)
    expect(read(data, 'beta', { length: 4 })[3].issue).toContain('4 of 5')
  })
  it('reports flat denominators and numerical noise instead of inventing a coefficient', async () => {
    const constant = await pair([1, 2, 3, 4], [7, 7, 7, 7])
    for (const kind of ['correlation', 'beta', 'weighted'] as const) {
      const v = read(constant, kind, { length: 3 }).at(-1)!
      expect(v.value).toBeNaN()
      expect(v.issue).toContain('variance')
    }
    expect(read(constant, 'beta2', { length: 3 }).at(-1)!.value).toBe(0)
    const flat = await pair([1, 1.1, 1.21, 1.331], [1, 2, 4, 5])
    expect(read(flat, 'beta2', { length: 3 }).at(-1)!.value).toBeNaN()
    expect(read(flat, 'beta', { length: 3 }).at(-1)!.value).toBe(0)
    expect(read(await pair([2], [2]), 'spread')[0].value).toBe(0)
  })
  it('applies OHLC multipliers before the averages and uses trailing seeds only', async () => {
    const data = await pair([1, 2, 4, 8, 16], [1, 1, 1, 1, 1])
    const settings: Partial<PairSpec> = {
      first: 'high',
      second: 'low',
      multiplierA: 3,
      multiplierB: 2,
      fast: 2,
      slow: 3,
    }
    const v = read(data, 'price', settings)
    expect(v.map((p) => p.value)).toEqual([6, 12, 24, 48, 96])
    expect(v[0].fast).toBeNaN()
    expect(v[1].fast).toBe(9)
    expect(v[1].slow).toBeNaN()
    expect(v[2].slow).toBe(14)
    expect(read(data, 'price', { ...settings, average: 'wma' })[2].slow).toBe(17)
    expect(read(data, 'price', { ...settings, average: 'ema' })[3].slow).toBe(31)
    expect(read(data, 'price', { ...settings, average: 'wildersaverage' })[3].slow).toBeCloseTo(
      14 + 34 / 3,
    )
    const hull = read(data, 'price', { ...settings, average: 'hull' })
    expect(hull[2].slow).toBeNaN()
    expect(hull[3].slow).toBeCloseTo((31 + 2 * 62) / 3)
  })
  it('withholds empty, negative, zero and unrepresentable prices and restarts both averages after a gap', async () => {
    const data = await pair(
      [1, 2, 3, 4, 5, 6, 7],
      [1, 0, 2, 4, 5, 6, 7],
      [0, 1, 2, 3, 5, 6, 7].map((i) => minute + 60 * i),
    )
    expect(data.breaks).toBe(1)
    const price = read(data, 'price', { fast: 2, slow: 3 })
    expect(price[1].value).toBeNaN()
    expect(price[2].fast).toBeNaN()
    expect(price[3].fast).toBe(1.25)
    expect(price[4].fast).toBeNaN()
    expect(price[5].slow).toBeNaN()
    expect(price[6].slow).toBe(1)
    expect(read(data, 'beta', { length: 2 })[5].issue).toContain('2 of 3')
    data.rows[5].a!.close = -1
    data.rows[6].b!.close = Number.MIN_VALUE
    expect(read(data, 'spread')[5].value).toBeNaN()
    expect(read(data, 'ratio')[6].value).toBeNaN()
  })
  it('skips incomplete, future and off-session times and leaves unmatched timestamps inspectable', async () => {
    const c = await chart(
      {
        A: [
          bar(minute - 60, 1),
          bar(minute, 2),
          bar(minute + 60, 3),
          bar(minute + 120, 4),
          bar(minute + 180, 5),
        ],
        B: [bar(minute, 1), bar(minute + 5, 2), bar(minute + 120, 3), bar(minute + 180, 4)],
      },
      '1m',
      'regular',
      minute + 240,
      minute + 180,
    )
    const data = alignPair(c, c.rows[0], c.rows[1])
    expect(data).toMatchObject({ unmatched: 1, incomplete: 3, ignored: 0 })
    expect(data.rows.map((r) => r.time)).toEqual([minute, minute + 60, minute + 120])
    const rows = read(data, 'correlation', { length: 2 })
    expect(rows[1].issue).toBe('Missing B bar.')
    expect(rows[2].run).toBe(1)
    expect(rows[2].value).toBeNaN()
    const none = await chart({ A: [bar(minute, 1)], B: [bar(minute, 2)] }, '1m', 'regular', minute + 10)
    expect(alignPair(none, none.rows[0], none.rows[1]).rows).toEqual([])
  })
  it('crosses holidays and scheduled abbreviated extended-hour buckets but breaks on a missed bar', async () => {
    const daily = ['25', '27', '30'].map((v, i) => bar(epoch('2026-11-' + v + 'T12:00Z'), i + 2))
    const d = await chart({ A: daily, B: daily }, '1d')
    expect(alignPair(d, d.rows[0], d.rows[1]).rows.map((p) => p.start)).toEqual([true, false, false])
    const days = [
      '25T23:00',
      '26T00:00',
      '27T09:00',
      '27T14:00',
      '27T14:30',
      '27T17:30',
      '27T18:00',
      '27T21:00',
      '30T09:00',
    ].map((v, i) => bar(epoch('2026-11-' + v + 'Z'), i + 1))
    const ext = await chart({ A: days, B: days }, '1h', 'extended')
    expect(alignPair(ext, ext.rows[0], ext.rows[1]).rows.map((p) => p.start)).toEqual([
      true,
      false,
      false,
      true,
      false,
      true,
      false,
      true,
      false,
    ])
  })
  it('excludes a partial week and the current daily candle and caps the raw union before analysis', async () => {
    for (const interval of ['1d', '1w'] as const) {
      const bars = demoBars('AAPL', interval, 'regular').slice(-5)
      const c = await chart({ A: bars, B: bars }, interval)
      const data = alignPair(c, c.rows[0], c.rows[1])
      expect(data.incomplete).toBe(1)
      expect(data.rows.at(-1)!.time).toBe(bars.at(-2)!.time)
    }
    const bars = Array.from({ length: pairLimit + 3 }, (_, i) => bar(minute + i * 60, i + 10))
    const c = await chart({ A: bars, B: bars })
    const bounded = alignPair(c, c.rows[0], c.rows[1])
    expect(bounded.trimmed).toBe(3)
    expect(bounded.rows[0].time).toBe(minute + 180)
  })
  it('keeps estimates independent of future prices for every study', async () => {
    const prefix = await pair([1, 2, 4, 3], [2, 4, 3, 5])
    const later = await pair([1, 2, 4, 3, 300], [2, 4, 3, 5, 0.002])
    for (const kind of Object.keys(pairStudies) as Kind[]) {
      const opts = { length: 3, fast: 2, slow: 3 }
      expect(read(later, kind, opts).slice(0, 4)).toEqual(read(prefix, kind, opts))
    }
  })
  it('rejects invalid lookbacks, ratio fields, methods, multipliers and reversed lengths without stale output', async () => {
    const data = await pair([1, 2], [2, 3])
    const bad: Partial<PairSpec>[] = [
      { length: 1 },
      { length: 251 },
      { length: 2.5 },
      { kind: 'beta', lag: 0 },
      { kind: 'beta2', lag: NaN },
      { kind: 'price', multiplierA: -1 },
      { kind: 'price', multiplierB: Infinity },
      { kind: 'price', first: 'volume' as 'close' },
      { kind: 'price', average: 'constructor' as 'sma' },
      { kind: 'price', fast: 40 },
      { kind: 'price', slow: 1 },
      { kind: 'price', slow: 1.7 },
    ]
    for (const item of bad) {
      const result = measurePair(data, { ...defaults, ...item })
      expect(result.error).toBeTruthy()
      expect(result.points).toEqual([])
    }
  })
})
