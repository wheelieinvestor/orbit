import { afterEach, expect, it, vi } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { simulate, initial } from '../src/strategy/backtest.ts'
import { study, examples, maxBars } from '../src/strategy/script.ts'
import { candles, scan, tickers, type ScanRow } from '../src/strategy/scan.ts'
import { demoBars } from '../src/fixtures/demo.ts'

const bars = (prices: number[]): Bar[] =>
  prices.map((v, i) => ({
    open: v,
    high: v + 1,
    low: v - 1,
    close: v,
    volume: 100 * (i + 1),
    time: 1700000000 + i * 60,
  }))
const sample = bars([10, 12, 11, 14, 16, 17])
const code = 'enter = close == 10; exit = close == 11;'
const params = { code, settings: initial }
afterEach(() => vi.useRealTimers())
it('evaluates nested math, extrema, lagged references and crossing conditions causally', () => {
  const r = study(
    `def center = sma(close, 2)
 plot green = highEst(high, 2)[1]
 plot red = lowest(low, 3)
 plot diff = (close - center) * 2 + 1
 enter = crossesAbove(close, center) and volume >= 400
 exit = crossesBelow(close,center) or close == 16`,
    sample,
  )
  expect([...r.plots[0].values]).toEqual([NaN, NaN, 13, 13, 15, 17])
  expect([...r.plots[1].values]).toEqual([NaN, NaN, 9, 10, 10, 13])
  expect([...r.plots[2].values]).toEqual([NaN, 3, 0, 4, 3, 2])
  expect([...r.enter!]).toEqual([NaN, NaN, 0, 1, 0, 0])
  expect([...r.exit!]).toEqual([NaN, NaN, 1, 0, 1, 0])
})
it('resets missing observation windows, seeds EMA and computes Wilder RSI only with enough prior closes', () => {
  const data = bars([10, 12, 14, 10, 12])
  data[2].volume = null
  const values = study('plot a=EMA(volume,2);plot b=RSI(close,2);plot c=stdev(close,2)', data).plots
  expect([...values[0].values]).toEqual([NaN, 150, NaN, NaN, 450])
  expect(values[1].values[1]).toBeNaN()
  expect(values[1].values[2]).toBe(100)
  expect(values[1].values[3]).toBeCloseTo(100 / 3)
  expect([...values[2].values]).toEqual([NaN, 1, 1, 2, 1])
})
it.each([
  'plot a = close[-1]',
  'plot a=close[0]',
  'plot a=close[251]',
  'plot a=ema(close,2.5)',
  'plot a=window.open()',
  'plot a=close.constructor',
  'plot a=close; def a=42',
  'plot a=unknown(close,2)',
  'enter = 1',
  'plot a=1;plot b=2;plot c=3;plot d=4',
  'plot a=' + '1+'.repeat(140) + '1',
  'plot a = 0' + ' '.repeat(4000),
])('rejects invalid or oversized formulas %#', (script) => {
  expect(() => study(script, sample)).toThrow()
})
it('enforces bar, position and transaction cost limits', () => {
  expect(() =>
    study(
      code,
      Array.from({ length: maxBars + 1 }, () => sample[0]),
    ),
  ).toThrow()
  for (const change of [{ fee: -1 }, { slip: NaN }, { capital: 0 }, { allocation: 101 }]) {
    expect(() => simulate(sample, code, { ...initial, ...change })).toThrow()
  }
  expect(() => simulate([...sample].reverse(), code, initial)).toThrow()
})
it('fills the next available open with adverse slippage, fees, allocation and gap risk', () => {
  const r = simulate(sample, code, { capital: 1000, allocation: 50, fee: 1, slip: 100 })
  expect(r.trades).toHaveLength(1)
  expect(r.trades[0]).toMatchObject({ entry: 1, exit: 3, quantity: 41 })
  expect(r.trades[0].buy).toBeCloseTo(12.12)
  expect(r.trades[0].sell).toBeCloseTo(13.86)
  expect(r.net).toBeCloseTo((13.86 - 12.12) * 41 - 2)
  expect(r.winRate).toBe(100)
  expect(r.drawdown).toBeCloseTo(-4.692)
  expect(r.benchmark[0]).toBeCloseTo(1000 - 98 * 0.1 - 1)
})
it('does not open on a tie or force a closing fill on the last signal', () => {
  const r = simulate(sample.slice(0, 3), code, { ...initial, slip: 0 })
  expect(r.pending).toBe('Sell')
  expect(r.closed).toBe(0)
  expect(r.trades[0].exit).toBeUndefined()
  expect(r.net).toBe(-833)
  expect(simulate(sample, 'enter=1;exit=1', initial).trades).toHaveLength(0)
  expect(simulate(sample, code, { ...initial, capital: 5 }).skipped).toBe(1)
  expect(simulate(sample, 'plot a=close/0', initial).series.plots[0].values.every(Number.isNaN)).toBe(
    true,
  )
})
it.each(Object.entries(examples))(
  'produces identical historical results for every prefix of %s',
  (_, script) => {
    const history = demoBars('NVDA', '1d', 'regular').slice(-180)
    const full = simulate(history, script, initial)
    for (const count of [1, 12, 36, 67, 121]) {
      const partial = simulate(history.slice(0, count), script, initial)
      expect(partial.equity).toEqual(full.equity.slice(0, count))
      expect(partial.series.enter).toEqual(full.series.enter?.slice(0, count))
      expect(partial.trades.filter((t) => t.exit !== undefined)).toEqual(
        full.trades.filter((t) => t.exit !== undefined && t.exit < count),
      )
    }
  },
)
const header = 'symbol,time,open,high,low,close,volume\n'
it('imports ordered local bars and rejects duplicates, invalid candles, spreadsheet instructions and oversized samples', () => {
  const a = 'AAA,2026-05-04,10,12,8,9,50'
  const b = 'AAA,2026-05-05,9,11,8,10,'
  const rows = candles(header + a + '\n' + b + '\nBBB,1710000000,15,16,13,14,250')
  expect([...rows.keys()]).toEqual(['AAA', 'BBB'])
  expect(rows.get('AAA')![1].volume).toBeNull()
  for (const input of [
    a + '\n' + a,
    b + '\n' + a,
    'AAA,2026-02-31,10,12,8,9,50',
    'AAA,2026-02-28,12,13,12,11,50',
    'AAA,2026-02-28,12,13,11,12,=3+4',
    ' '.repeat(5000000),
  ])
    expect(() => candles(header + input)).toThrow()
  expect(() => tickers(Array.from({ length: 501 }, (_, i) => 'A' + i))).toThrow()
})
it('deduplicates symbols, records individual failures, reports last-bar signals and protects the source on rate limits', async () => {
  const rows: ScanRow[] = []
  const read = vi.fn(async (s: string) => {
    if (s === 'B') throw Error('No data')
    if (s === 'C') throw Error('Aries request budget reached')
    return sample.slice(0, 3)
  })
  await expect(
    scan(
      ['a', 'B', 'A', 'c', 'd'],
      params,
      new AbortController().signal,
      read,
      (r) => rows.push(r),
      false,
    ),
  ).rejects.toThrow(/limit/)
  expect(rows.map((r) => r.signal)).toEqual(['Exit', 'Unavailable'])
  expect(read).toHaveBeenCalledTimes(3)
})
it('runs paced manual scans, cancels the active job and avoids any requests for invalid scripts', async () => {
  vi.useFakeTimers()
  const ctrl = new AbortController()
  const read = vi.fn(async () => sample)
  const list = ['AAA', 'BBB', 'CCC']
  await expect(
    scan(list, { ...params, code: 'invalid' }, ctrl.signal, read, vi.fn(), true),
  ).rejects.toThrow()
  expect(read).not.toHaveBeenCalled()
  const task = scan(list, params, ctrl.signal, read, vi.fn(), true)
  await vi.advanceTimersByTimeAsync(1099)
  expect(read).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(read).toHaveBeenCalledTimes(2)
  ctrl.abort()
  await expect(task).rejects.toThrow()
  await vi.runAllTimersAsync()
  expect(read).toHaveBeenCalledTimes(2)
})

it('supports inputs, named studies, conditionals, price series and equivalent references', () => {
  const r = study(
    `input source = Close; input length = 2;
    input enabled = yes;
    plot fast = ExpAverage(source, length);
    plot slow = Average(length = length, data = source);
    plot prior = if enabled then source[length]
                 else Double.NaN;
    enter = fast crosses above slow and enabled;
    exit = fast crosses below slow;`,
    sample,
  )
  const expected = study(
    'plot a=ema(close,2);plot b=sma(close,2);plot c=close[2];enter=crossesAbove(a,b);exit=crossesBelow(a,b)',
    sample,
  )
  expect(r.plots.map((p) => p.values)).toEqual(expected.plots.map((p) => p.values))
  expect(r.enter).toEqual(expected.enter)
  expect(r.exit).toEqual(expected.exit)
  expect(study('plot m=Average(close)', sample).plots[0].values.every(Number.isNaN)).toBe(true)
})

it('uses inclusive between and conventional comparison and logical forms without inventing warm-up data', () => {
  const r = study(
    `input check = no;
    plot band = if close between 11 and 14 then close
      else if close is greater than or equal to 16 then high else Double.NaN;
    plot start = IsNaN(close[1]) is true;
    plot sig = if close[1] is less than or equal to 11 then yes else no;
    enter = !check && close is not equal to 14 && close <> 17 && close is greater than 11;
    exit = check is false and (close equals 17 || close is equal to 10);`,
    sample,
  )
  expect([...r.plots[0].values]).toEqual([NaN, 12, 11, 14, 17, 18])
  expect([...r.plots[1].values]).toEqual([1, 0, 0, 0, 0, 0])
  expect([...r.plots[2].values]).toEqual([NaN, 1, 0, 1, 0, 0])
  expect([...r.enter!]).toEqual([0, 1, 0, 0, 1, 0])
  expect([...r.exit!]).toEqual([1, 0, 0, 0, 0, 1])
})
it('preserves crossing direction and exact previous-value ties', () => {
  const r = study(
    `plot either = close crosses 12;
 enter = Crosses(close, 12, CrossingDirection.ABOVE);
 exit = Crosses(close, 12, CrossingDirection.BELOW);`,
    sample,
  )
  expect([...r.plots[0].values]).toEqual([NaN, 0, 1, 1, 0, 0])
  expect([...r.enter!]).toEqual([NaN, 0, 0, 1, 0, 0])
  expect([...r.exit!]).toEqual([NaN, 0, 1, 0, 0, 0])
})
it('keeps Wilder RSI and its defaults consistent across supported call forms', () => {
  const r = study(
    `input length=2; plot a=RSI(length=length,price=close);plot b=RSI(length);plot c=RSI(close,2)`,
    sample,
  )
  expect(r.plots[0].values).toEqual(r.plots[2].values)
  expect(r.plots[1].values).toEqual(r.plots[2].values)
  expect(study('plot a=IsNaN(RSI())', sample).plots[0].values.every((x) => x === 1)).toBe(true)
})
it.each([
  'input n=-1;plot a=close[n]',
  'input n=close;plot a=Average(close,n)',
  'input n=251;plot a=RSI(n)',
  'input n=2.2;plot a=RSI(length=n)',
  'input n=1;input n=2;plot a=n',
  'plot a=if yes then close else close[-1]',
  'plot a=if yes then high',
  'plot a=Double.constructor',
  'plot a=Crosses(close,open,CrossingDirection.constructor)',
  'plot a=RSI(length=2,length=4)',
  'plot a=RSI(length=2,price=Function())',
  'plot a=close between low or high',
  'plot a=' + '!'.repeat(256) + 'close',
])('rejects unsupported or unsafe condition syntax %#', (script) => {
  expect(() => study(script, sample)).toThrow()
})
it('reports plot scan matches, misses and warm-up independently from trade simulation', async () => {
  const output: ScanRow[] = []
  await scan(
    ['A', 'B', 'C'],
    { ...params, code: 'plot scan = close crosses above Average(close,2);' },
    new AbortController().signal,
    async (s) => sample.slice(0, s === 'A' ? 4 : s === 'B' ? 3 : 1),
    (r) => output.push(r),
    false,
  )
  expect(output.map((r) => r.signal)).toEqual(['Match', 'No match', 'Warm-up'])
  expect(output.every((r) => r.closed === 0)).toBe(true)
})
