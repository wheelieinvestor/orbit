import { afterEach, describe, expect, it, vi } from 'vitest'
import { get } from '../src/lib/workstationTransport.ts'
import { DEMO_TIME, demoChain, demoQuote } from '../src/fixtures/demo.ts'
import type { OptionContract } from '../shared/model.ts'
import { expirationTime, YEAR_SECONDS } from '../src/options/payoff.ts'
import {
  bookTime,
  depthAge,
  depthDates,
  depthLines,
  depthValue,
  depthWindow,
  prepareSeries,
  readDepth,
  type DepthSnapshot,
} from '../src/options/productDepth.ts'
import {
  futuresData,
  futuresHeader,
  parseFutures,
  type FutureCurve,
} from '../src/options/depthFutures.ts'

const date = '2026-12-18'
const next = '2026-12-24'
const dates = [date, next]
const symbol = 'NVDA'
const quote = demoQuote(symbol)
const raw = demoChain(symbol, date)
const call = raw.find((c) => c.type === 'call' && c.strike === 185)!
const put = raw.find((c) => c.type === 'put' && c.strike === 185)!
const series = (data: OptionContract[], d = date) =>
  prepareSeries({ source: 'demo', at: DEMO_TIME, data }, 'demo', symbol, d)
const snapshot: DepthSnapshot = { series: [series(raw)], spot: 185, at: DEMO_TIME, spotTime: DEMO_TIME }
// Exercise the same per-expiration reads used by the offline desk.
vi.mock('../src/lib/workstationTransport.ts', async (original) => ({
  ...(await original<typeof import('../src/lib/workstationTransport.ts')>()),
  get: vi.fn(),
}))
const readMarket = vi.mocked(get)
const payload = (data: unknown) => ({ source: 'demo', at: DEMO_TIME, data })
afterEach(() => {
  readMarket.mockReset()
})

describe('manual Product Depth snapshots', () => {
  it('sorts listed dates, removes expired and duplicate entries, and freezes the matching quote', async () => {
    readMarket
      .mockResolvedValueOnce(payload([next, date, date, '2026-12-11']))
      .mockResolvedValueOnce(payload(raw))
      .mockResolvedValueOnce(payload(demoChain(symbol, next)))
    const { signal } = new AbortController()
    const listed = await depthDates('demo', symbol, DEMO_TIME, signal)
    expect(listed).toEqual(dates)
    const depth = await readDepth('demo', symbol, quote, DEMO_TIME, listed, dates, signal)
    expect(depth.series.map((s) => s.date)).toEqual(dates)
    expect(depth.spot).toBe(184.72)
    expect(readMarket).toHaveBeenCalledTimes(3)
    for (const [url, requestSignal] of readMarket.mock.calls) {
      expect(url).toMatch(/^(expirations|chain)\?source=demo&symbol=NVDA/)
      expect(requestSignal).toBe(signal)
    }
  })
  it('stops sequential requests when aborted or when an expiry fails validation', async () => {
    const controller = new AbortController()
    readMarket
      .mockImplementationOnce(async () => {
        controller.abort()
        return payload(raw)
      })
      .mockResolvedValueOnce(payload(demoChain('AAPL', date)))
    await expect(
      readDepth('demo', symbol, quote, DEMO_TIME, dates, dates, controller.signal),
    ).rejects.toThrow()
    expect(readMarket).toHaveBeenCalledTimes(1)
    await expect(
      readDepth('demo', symbol, quote, DEMO_TIME, dates, dates, new AbortController().signal),
    ).rejects.toThrow()
    expect(readMarket).toHaveBeenCalledTimes(2)
  })
  it('rejects wrong dates, unknown roots, excess dates and expired series without fetching', async () => {
    for (const selected of [
      [],
      [date, date],
      ['2026-02-29'],
      [next],
      ['2026-12-11'],
      [date, next, '2026-12-31', '2027-01-15'],
    ]) {
      await expect(
        readDepth(
          'demo',
          symbol,
          quote,
          DEMO_TIME,
          selected.length === 4 ? selected : [date, '2026-02-29', '2026-12-11'],
          selected,
          new AbortController().signal,
        ),
      ).rejects.toThrow()
    }
    await expect(depthDates('demo', '/ES', DEMO_TIME, new AbortController().signal)).rejects.toThrow()
    expect(readMarket).not.toHaveBeenCalled()
    expect(() => series([{ ...call, expiration: next }])).toThrow()
    expect(() => series(Array(4001).fill(call))).toThrow()
    expect(() => series([{ ...call, strike: NaN }])).toThrow()
    expect(() =>
      prepareSeries({ source: 'aries', at: DEMO_TIME, data: raw }, 'demo', symbol, date),
    ).toThrow()
  })
  it('keeps empty or sparse chains distinct and leaves missing spot unfilled', async () => {
    readMarket.mockResolvedValueOnce(payload([])).mockResolvedValueOnce(payload(demoChain(symbol, next)))
    const depth = await readDepth(
      'demo',
      symbol,
      demoQuote('AAPL'),
      DEMO_TIME,
      dates,
      dates,
      new AbortController().signal,
    )
    expect(depth.spot).toBeNull()
    expect(depth.series[0].rows.size).toBe(0)
    const lines = depthLines(depth, [185], 'Calls', 'delta', 'intrinsic')
    expect(lines[0].samples[0].upper).toBeNull()
    expect(lines[1].samples[0].upper).toBeGreaterThan(0)
    expect(lines[1].samples[0].lower).toBeNull()
  })
})

describe('strike alignment, pricing and units', () => {
  it('keeps ambiguous strikes as gaps and never averages a lone leg or unequal multipliers', () => {
    const records = series([call, call, put])
    expect(records.ambiguous).toBe(1)
    expect(records.strikes).toEqual([185])
    expect(depthWindow([records], 100, 21).strikes).toEqual([185])
    expect(depthWindow(snapshot.series, 184.72, 3).strikes).toEqual([182.5, 185, 187.5])
    expect(depthWindow(snapshot.series, 500, 3).strikes).toEqual([255, 257.5, 260])
    const compare = (chain: OptionContract[]) =>
      depthLines({ ...snapshot, series: [series(chain)] }, [185], 'Average', 'mark', 'iv')[0].samples[0]
    for (const bad of [
      [call],
      [call, call, put],
      [{ ...call, multiplier: 10 }, put],
      [{ ...call, multiplier: null }, put],
    ]) {
      expect(compare(bad).upper).toBeNull()
    }
    expect(compare([call, put]).upper).toBeCloseTo((call.bid! + call.ask! + put.bid! + put.ask!) / 4)
    expect(compare([call, { ...put, iv: null }]).lower).toBeNull()
  })
  it('keeps standard and weekly index series separate even at a common strike and expiry', () => {
    const index = { underlying: 'SPX', strike: 6000 }
    const c = { ...call, ...index, symbol: 'SPX261218C06000000', bid: 9, ask: 11 }
    const p = { ...put, ...index, symbol: 'SPXW261218P06000000', bid: 19, ask: 21 }
    const compare = (other: OptionContract) => {
      const data = [other, p]
      const s = prepareSeries({ source: 'aries', at: DEMO_TIME, data }, 'aries', 'SPX', date)
      return depthLines({ ...snapshot, series: [s] }, [6000], 'Average', 'mark', 'iv')[0].samples[0]
    }
    expect(compare(c)).toMatchObject({
      issue: 'Unmatched series',
      contracts: [],
      upper: null,
      lower: null,
    })
    expect(compare({ ...c, symbol: 'SPXW261218C06000000' })).toMatchObject({ issue: '', upper: 15 })
  })
  it('splits both sides and selects only OTM contracts without guessing at the money', () => {
    const values = depthLines(snapshot, [182.5, 185, 187.5], 'Out of the money', 'iv', 'delta')[0]
      .samples
    expect(values.map((v) => v.contracts[0]?.type)).toEqual(['put', undefined, 'call'])
    expect(values[1].lower).toBeNull()
    const both = depthLines(snapshot, [185], 'All', 'iv', 'delta')
    expect(both[0].samples[0].lower).toBe(call.delta)
    expect(both[1].samples[0].lower).toBe(put.delta)
    expect(both[0].samples[0].upper).toBeCloseTo(call.iv! * 100)
    expect(
      depthLines({ ...snapshot, spot: null }, [185], 'Out of the money', 'iv', 'delta')[0].samples[0]
        .upper,
    ).toBeNull()
  })
  it('keeps valid zero values, uses no last fallback and flags unavailable or stale quote sides', () => {
    const value = (overrides: Partial<OptionContract>, metric: Parameters<typeof depthValue>[1]) =>
      depthValue({ ...call, ...overrides }, metric, 190, DEMO_TIME)
    expect(value({ bid: 0, ask: 2 }, 'mark')).toBe(1)
    expect(value({ bid: 3, ask: 1 }, 'mark')).toBeNull()
    expect(value({ bid: null, last: 1 }, 'mark')).toBeNull()
    expect(value({ bid: 0, ask: 2 }, 'extrinsic')).toBe(-4)
    expect(value({ ask: null }, 'intrinsic')).toBe(5)
    expect(value({ volume: 0 }, 'volume')).toBe(0)
    expect(value({ openInterest: -1 }, 'openInterest')).toBeNull()
    expect(value({ iv: 0 }, 'iv')).toBeNull()
    expect(value({ delta: -0.4 }, 'delta')).toBeNull()
    expect(value({ gamma: NaN }, 'gamma')).toBeNull()
    expect(value({ vega: 0 }, 'vega')).toBe(0)
    expect(value({ theta: -0.03 }, 'theta')).toBe(-0.03)
    expect(depthAge(bookTime({ ...call, askTime: null }), DEMO_TIME)).toBe('Time unknown')
    expect(depthAge(bookTime({ ...call, bidTime: DEMO_TIME - 901 }), DEMO_TIME)).toMatch(/15 min/)
    expect(depthAge(DEMO_TIME - 91, DEMO_TIME, 90)).toMatch(/90 s/)
    expect(depthAge(DEMO_TIME + 60, DEMO_TIME)).toBe('Clock ahead')
  })
  it('calculates zero-carry estimates with signed rho, continuous touch and expiry cutoffs', () => {
    const close = expirationTime(date)
    const at = close - YEAR_SECONDS
    const c = { ...call, iv: 0.2, strike: 100 }
    const p = { ...put, iv: 0.2, strike: 100 }
    expect(depthValue(c, 'theoretical', 100, at)).toBeCloseTo(7.965567, 4)
    expect(depthValue(c, 'rho', 100, at)).toBeCloseTo(0.460172, 5)
    expect(depthValue(p, 'rho', 100, at)).toBeCloseTo(-0.539828, 5)
    expect(depthValue(c, 'itm', 100, at)).toBeCloseTo(46.017216, 4)
    expect(depthValue(c, 'otm', 100, at)).toBeCloseTo(depthValue(p, 'itm', 100, at)!, 5)
    expect(depthValue(c, 'touch', 100, at)).toBe(100)
    expect(depthValue({ ...c, strike: 110 }, 'touch', 100, at)).toBeCloseTo(60.326116, 4)
    expect(depthValue({ ...c, strike: 90 }, 'touch', 100, at)).toBeCloseTo(62.964415, 4)
    expect(depthValue(c, 'itm', 100, close)).toBeNull()
    expect(depthValue({ ...p, iv: null }, 'rho', 100, at)).toBeNull()
  })
})

describe('local futures observations', () => {
  const today = '2026-12-21'
  const first = '/ES,2026-12-20,2027-03,90,'
  const rows = [
    futuresHeader,
    first,
    '/ES,2026-12-20,2027-06,80,',
    '/ES,2026-12-21,2027-06,110,',
    '/ES,2026-12-21,2027-03,100,101',
  ]
  const curves = (): FutureCurve[] =>
    parseFutures(rows.join('\r\n'), today).map((c) => ({
      ...c,
      color: '#ffffff',
      hidden: false,
      price: 'last',
      excluded: [],
    }))
  it('sorts months and compares exact deliveries across dates in both axis modes', () => {
    const data = curves()
    const months = futuresData(data, false, false)
    expect(months.labels).toEqual(['2027-03', '2027-06'])
    expect(months.axis[1] - months.axis[0]).toBe(3)
    expect(months.differences[0].values).toEqual([10, 30])
    expect(futuresData(data, true, true).plotted[1].values).toEqual([0, 10])
    data[1].excluded = ['2027-03']
    expect(futuresData(data, false, true).differences[0].values).toEqual([null, 30])
    data[1].root = '/NQ'
    expect(futuresData(data, false, false).differences).toHaveLength(0)
    data[0].hidden = true
    expect(futuresData(data, false, true).labels).toEqual(['#1'])
  })
  it('does not invent missing marks, percent baselines, or reject negative raw prices', () => {
    const data = curves()
    data[1].price = 'mark'
    expect(futuresData(data, false, false).plotted[1].values).toEqual([101, null])
    data[0].contracts[0].last = -3
    expect(futuresData(data, false, false).plotted[0].values).toEqual([-3, 80])
    expect(futuresData(data, true, false).plotted[0].blocked).toBe(true)
    data[0].contracts[0].last = 0
    expect(futuresData(data, true, false).plotted[0].values).toEqual([null, null])
  })
  it('rejects malformed, duplicate, future, historical-mark, oversized and incomplete imports', () => {
    for (const bad of [
      first,
      first + '98',
      first.replace('2026-12-20', '2026-12-22'),
      first.replace('2026-12-20', '2026-02-29'),
      first.replace('2026-12-20', '2016-12-20'),
      first.replace('2027-03', '2026-11'),
      first.replace('2027-03', '2027-13'),
      first.replace('/ES', '=X'),
      first.replace('90', '1e3'),
      first.replace('90', 'Infinity'),
      first.replace('90', ''),
      first + ',',
    ]) {
      expect(() => parseFutures([...rows, bad].join('\n'), today)).toThrow()
    }
    expect(() => parseFutures([futuresHeader, first].join('\n'), today)).toThrow()
    expect(() => parseFutures('q'.repeat(90001), today)).toThrow()
    expect(() =>
      parseFutures(
        [futuresHeader, ...Array.from({ length: 11 }, (_, i) => first.replace('/ES', '/S' + i))].join(
          '\n',
        ),
        today,
      ),
    ).toThrow(/10 curves/)
  })
})
