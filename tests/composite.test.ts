import { describe, it, expect, vi } from 'vitest'
import { type Bar, type DataResponse } from '../shared/model.ts'
import { parseExpression, tickerText } from '../src/composite/expression.ts'
import {
  codeOf,
  historyWarning,
  loadComposite,
  maxSaved,
  readSaved,
  recipe,
  type Reader,
} from '../src/composite/model.ts'
import { DEMO_TIME, demoBars } from '../src/fixtures/demo.ts'
import { decimal, digits, overlays, preferences, readView } from '../src/composite/view.ts'

const legs = (text: string) => parseExpression(text).legs
describe('Linear composite symbols', () => {
  it('implements signed grouping, scalar precedence and fractional cancellation without evaluation', () => {
    expect(legs(' ( aaa+BBB ) / 3 – 2 × cCc ')).toEqual([
      { symbol: 'AAA', weight: 1 / 3 },
      { symbol: 'BBB', weight: 1 / 3 },
      { symbol: 'CCC', weight: -2 },
    ])
    expect(legs('-(A+2*B) + 3*C/(-2)')).toEqual([
      { symbol: 'A', weight: -1 },
      { symbol: 'B', weight: -2 },
      { symbol: 'C', weight: -1.5 },
    ])
    expect(legs('(A+B)/3 - A/3')).toEqual([{ symbol: 'B', weight: 1 / 3 }])
    expect(legs('.1*A+.2*A-.3*A+B')).toEqual([{ symbol: 'B', weight: 1 }])
    expect(legs('(2+3)*(A/2-B)÷5')).toEqual([
      { symbol: 'A', weight: 0.5 },
      { symbol: 'B', weight: -1 },
    ])
    expect(legs('A--B')).toEqual([
      { symbol: 'A', weight: 1 },
      { symbol: 'B', weight: 1 },
    ])
    expect(legs('-A*-2+B/2*3')).toEqual([
      { symbol: 'A', weight: 2 },
      { symbol: 'B', weight: 1.5 },
    ])
    expect(legs('A-2*B+B')).toEqual([
      { symbol: 'A', weight: 1 },
      { symbol: 'B', weight: -1 },
    ])
  })
  it('keeps hyphenated symbols explicit and dots literal', () => {
    expect(parseExpression('brk.b - ' + tickerText('BRK-B'))).toEqual({
      text: 'BRK.B-[BRK-B]',
      legs: [
        { symbol: 'BRK.B', weight: 1 },
        { symbol: 'BRK-B', weight: -1 },
      ],
    })
    expect(legs('BRK-B')).toEqual([
      { symbol: 'BRK', weight: 1 },
      { symbol: 'B', weight: -1 },
    ])
  })
  it.each([
    '',
    '     ',
    'A+',
    '2(A)',
    'A .B',
    'A.AA.A',
    '_ABC',
    'ALONGSYMBOL9',
    '[A-B-C]',
    '\nA',
    'A\u202eB',
    'Aß',
    '2**B',
    'A(B)',
    '(A+B',
    'A+B)',
    '()',
    'A+B*C',
    'A/B',
    'A/(B-B)',
    'A/0',
    '0*A',
    '0*B+A-A',
    '1e3*A',
    '0.00000001*A',
    'A-B+1',
    '1*A+0',
    '2+2',
    '23',
    'A A',
    'A+B?ORDER=1',
    'A+B;fetch()',
    'A+B+C+D+E+F+G+H+I',
    'A+'.repeat(50) + 'B',
    '('.repeat(13) + 'A' + ')'.repeat(13),
    'A'.repeat(161),
    '1111111*A',
    '999999*999999*A',
    '0.123456789*A',
  ])('rejects invalid or unbounded grammar %s', (text) => {
    expect(() => parseExpression(text)).toThrow()
  })
  it('keeps the full component cap, with source-specific session checks', () => {
    expect(legs('A+B+C+D+E+F+G+H')).toHaveLength(8)
    expect(recipe('TSLA-SPY', '1m', 'extended').legs).toHaveLength(2)
    expect(() => recipe('TSLA-SPX', '1m', 'extended')).toThrow('Extended')
    expect(() => recipe('TSLA-SPY', '1w', 'extended')).toThrow('Extended')
  })
  it('revalidates persisted recipes and never reads injected legs, fields, names or duplicate entries', () => {
    const expected = recipe('A+B', '1d', 'regular')
    expect(
      readSaved([
        null,
        '',
        [],
        { text: 'A', session: 'regular', interval: '1m ' },
        { text: 'A', session: 'bad', interval: '1m' },
        { ...expected, legs: [{ symbol: 'EVIL', weight: 1 }], extra: 'hidden' },
        expected,
      ]),
    ).toEqual([expected])
    const many = readSaved(Array.from({ length: 50 }, (_, i) => ({ ...expected, text: 'A' + i + '+B' })))
    expect(many).toHaveLength(maxSaved)
    expect(codeOf(many[0])).toEqual('A0+B|1d|regular')
  })
})

const a: Bar = { time: 60, open: 10, high: 15, low: 8, close: 12, volume: 120 }
const b: Bar = { time: 60, open: 20, high: 28, low: 19, close: 25, volume: 72 }
const data = (series: Bar[], at = 600): DataResponse<Bar[]> => ({ source: 'demo', at, data: series })
function build(text: string, aa: Bar[] = [a], bb: Bar[] = [b]) {
  return loadComposite(
    recipe(text, '5m', 'regular'),
    'demo',
    async (s) => data(s === 'A' ? aa : bb),
    new AbortController().signal,
  )
}
describe('Signed OHLCV and snapshot boundaries', () => {
  it('computes signed extrema and the volume-limiting leg', async () => {
    expect((await build('A-B')).bars).toEqual([
      { time: 60, open: -10, high: -4, low: -20, close: -13, volume: 72 },
    ])
    expect((await build('A+B')).bars).toEqual([
      { time: 60, open: 30, high: 43, low: 27, close: 37, volume: 72 },
    ])
    expect((await build('A/2-3*B')).bars).toEqual([
      { time: 60, open: -55, high: -49.5, low: -80, close: -69, volume: 24 },
    ])
    expect((await build('2*A-B')).bars).toEqual([
      { time: 60, open: 0, high: 11, low: -12, close: -1, volume: 60 },
    ])
    expect((await build('A/2+B/2')).bars[0].volume).toBe(144)
    expect((await build('A/2+B/2')).bars[0].close).toBe(18.5)
    expect((await build('7*A-B')).bars[0].volume).toBeCloseTo(120 / 7)
  })
  it('keeps legitimate zero, incomplete and invalid volume apart', async () => {
    expect((await build('A+B', [{ ...a, volume: 0 }])).bars[0].volume).toBe(0)
    for (const volume of [null, Infinity, NaN, -1])
      expect((await build('A+B', [{ ...a, volume }])).bars[0].volume).toBeNull()
  })
  it('matches exact clocks only, rejects future rows, accepts corrected duplicates and reports unmatched latest timestamps', async () => {
    const aa = [
      { ...a, time: 300 },
      a,
      { ...a, close: 11 },
      { ...a, time: 1000 },
      { ...a, time: 240, low: 400 },
    ]
    const bb = [b, { ...b, time: 120 }]
    const result = await build('A-B', aa, bb)
    expect(result.bars).toHaveLength(1)
    expect(result.bars[0]).toMatchObject({ time: 60, close: -14 })
    expect(result.missing).toBe(2)
    expect(result.rows[0]).toMatchObject({ ignored: 3, latest: 300 })
    expect(result.unmatchedLatest).toBe(true)
    await expect(build('A+B', [{ ...a, time: 61 }])).rejects.toThrow('No common bars')
    await expect(build('A+B', [])).rejects.toThrow('No valid bars')
    await expect(build('A+B', [{ ...a, open: Infinity }])).rejects.toThrow('No valid bars')
    await expect(build('A+B', [{ ...a, high: 1e15 }])).rejects.toThrow('out of range')
  })
  it('ignores tampered legs, strips cancelled terms, and loads each normalized ticker only once', async () => {
    const read = vi.fn(async (s: string) => data(s === 'A' ? [a] : [b]))
    const r = recipe('2*A+B-C-A+C', '1d', 'regular')
    r.legs.push({ symbol: 'X', weight: 88 })
    await loadComposite(r, 'demo', read, new AbortController().signal)
    expect(read.mock.calls.map(([symbol]) => symbol)).toEqual(['A', 'B'])
  })
  it('stops immediately on rate limits and navigation cancellation', async () => {
    const r = recipe('A+B+C', '1d', 'regular')
    const stop = new AbortController()
    const read = vi.fn(async () => {
      throw Error('rate limit')
    })
    await expect(loadComposite(r, 'aries', read, stop.signal)).rejects.toThrow('rate limit')
    expect(read).toHaveBeenCalledTimes(1)
    const slow = vi.fn(async () => {
      stop.abort()
      return data([a])
    })
    await expect(loadComposite(r, 'demo', slow, stop.signal)).rejects.toThrow()
    expect(slow).toHaveBeenCalledTimes(1)
  })
  it('rejects mismatched, empty, out-of-range and stale provider frames', async () => {
    const r = recipe('A+B', '1d', 'regular')
    const live = (read: Reader) =>
      loadComposite(r, 'aries', read, new AbortController().signal, () => 900)
    await expect(live(async () => data([a], 900))).rejects.toThrow('invalid')
    for (const at of [900000, 0, Infinity, NaN, 299])
      await expect(live(async () => ({ ...data([a], at), source: 'aries' }))).rejects.toThrow('invalid')
    await expect(
      live(async (s) => ({ ...data([a], s === 'A' ? 779 : 900), source: 'aries' })),
    ).rejects.toThrow('too far')
    await expect(live(async () => ({ ...data([a], 719), source: 'aries' }))).rejects.toThrow('too far')
    const good = await live(async (s) => ({ ...data([a], s === 'A' ? 850 : 900), source: 'aries' }))
    expect(good).toMatchObject({ asOf: 850, until: 900, unmatchedLatest: false })
  })
  it('uses the provider aggregation before combining prices with a five-year history', async () => {
    const result = await loadComposite(
      recipe('(AAPL+MSFT)/2-2*QQQ', '1d', 'regular'),
      'demo',
      async (s, i, h) => data(demoBars(s, i, h), DEMO_TIME),
      new AbortController().signal,
    )
    expect(result.bars.length).toBeGreaterThan(1200)
    expect(result.bars.at(-1)?.close).toBeCloseTo((246.13 + 521.08) / 2 - 2 * 611.21, 4)
    expect(
      result.bars.every(
        (v) => v.high >= Math.max(v.close, v.open) && v.low <= Math.min(v.close, v.open),
      ),
    ).toBe(true)
  })
})

describe('Composite calculations at boundaries', () => {
  it('separates residual rounding at zero from an intentionally tiny price', async () => {
    const flat = (n: number): Bar => ({ time: 60, open: n, close: n, high: n, low: n, volume: 1 })
    const zero = await build('3*A-B', [flat(0.1)], [flat(0.3)])
    expect(zero.bars[0]).toMatchObject({ open: 0, close: 0, high: 0, low: 0 })
    const small = await build('A/1000000', [flat(0.00001)])
    expect(small.bars[0].close).toBeCloseTo(1e-11, 19)
    expect(decimal(small.bars[0].close, 8)).toBe('1.00e-11')
    expect(digits(small.rows)).toBe(8)
  })
  it('uses the relevant completed session and Monday labels, accounting for a holiday and early close', () => {
    const at = (s: string) => Date.parse(s + 'Z') / 1000
    const daily = { session: 'regular', interval: '1d' } as const
    const weekly = { session: 'regular', interval: '1w' } as const
    const thanksgiving = at('2026-11-26T18:00')
    const wednesday = at('2026-11-25T00:00')
    expect(historyWarning(wednesday, thanksgiving, daily)).toBe('')
    expect(historyWarning(wednesday, at('2026-11-27T17:59'), daily)).toBe('')
    expect(historyWarning(wednesday, at('2026-11-27T18:01'), daily)).toContain('predates')
    const monday = at('2026-11-23T00:00')
    expect(historyWarning(monday, at('2026-11-30T19:00'), weekly)).toBe('')
    expect(historyWarning(monday, at('2026-11-30T21:02'), weekly)).toContain('later week')
  })
  it('tells delayed intraday history apart from a closed market', () => {
    const minutes = { session: 'regular', interval: '5m' } as const
    expect(historyWarning(DEMO_TIME - 600, DEMO_TIME, minutes)).toBe('')
    expect(historyWarning(DEMO_TIME - 601, DEMO_TIME, minutes)).toContain('two intervals')
    expect(historyWarning(DEMO_TIME, DEMO_TIME + 3600, minutes)).toBe('')
    expect(historyWarning(DEMO_TIME, DEMO_TIME + 3600, { ...minutes, session: 'extended' })).toContain(
      'two intervals',
    )
  })
  it('calculates indicators on raw signed bars, keeps unsupported inputs isolated, and handles missing volume', () => {
    const prefs = preferences(
      readView({
        style: 'heikin',
        ema: true,
        emaPeriod: 2,
        sma: true,
        smaPeriod: 2,
        grids: false,
        macd: true,
        rsi: true,
        bands: true,
        appearance: { scale: 'log' },
        orders: ['drop'],
      }),
    )
    expect(prefs).toMatchObject({
      style: 'heikin',
      appearance: { scale: 'linear', horizontalGrid: false, verticalGrid: false },
      vwap: false,
    })
    expect(prefs).not.toHaveProperty('orders')
    const bars = Array.from({ length: 60 }, (_, i) => ({
      time: 60 + i * 60,
      open: -i - 1,
      high: -i,
      low: -i - 3,
      close: -i - 2,
      volume: null,
    }))
    const values = overlays(bars, prefs)
    expect(values.sma.get(120)).toBe(-2.5)
    expect(values.ema.get(120)).toBe(-2.5)
    expect(values.macd?.get(3600)?.diff).toBeCloseTo(0)
    expect(values.indicators.map((i) => i.id)).toEqual(['bb', 'rsi'])
    expect(values.indicators[1].lines[0].values[59]).toBe(0)
    expect(readView({ style: 'constructor', emaPeriod: -4, study: 'untrusted' }).style).toBe('candles')
  })
})
