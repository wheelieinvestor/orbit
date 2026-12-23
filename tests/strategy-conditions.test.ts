import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { demoBars } from '../src/fixtures/demo.ts'
import {
  buildScript,
  choices,
  operand,
  presets,
  type Field,
  type Plan,
} from '../src/strategy/conditions.ts'
import { signalAt, study } from '../src/strategy/script.ts'
import { initial, simulate } from '../src/strategy/backtest.ts'
import { scan, sortRows, type ScanRow } from '../src/strategy/scan.ts'

const data = (closes: number[]): Bar[] =>
  closes.map((close, i) => ({
    close,
    open: close,
    high: close + 1,
    low: close - 1,
    time: 1_700_000_000 + 60 * i,
    volume: 10 * (i + 1),
  }))
const bars = data([10, 13, 12, 16, 14, 18])
const plot = (formula: string, history = bars) => [
  ...study('plot result = ' + formula + ';', history).plots[0].values,
]

describe('Expanded study calculations', () => {
  it('includes gaps in true range and uses a seeded Wilder average for ATR', () => {
    expect(plot('TrueRange(high, close, low)')).toEqual([NaN, 4, 2, 5, 3, 5])
    expect(plot('TrueRange(low=low, high=high, close=close)')).toEqual([NaN, 4, 2, 5, 3, 5])
    expect(plot('ATR(2)')).toEqual([NaN, NaN, 3, 4, 3.5, 4.25])
    expect(plot('ATR(length=2, averageType=AverageType.SIMPLE)')).toEqual([NaN, NaN, 3, 3.5, 4, 4])
  })
  it('preserves weighted and rolling calculations after a gap and over a full history', () => {
    const history = data([1, 2, 3, 4, 5, 6, 7])
    history[2].volume = null
    expect(plot('Sum(volume,2)', history)).toEqual([NaN, 30, NaN, NaN, 90, 110, 130])
    expect(plot('WMA(volume,2)', history)).toEqual([NaN, 50 / 3, NaN, NaN, 140 / 3, 170 / 3, 200 / 3])
    expect(plot('WildersAverage(volume,2)', history)).toEqual([NaN, 15, NaN, NaN, 45, 52.5, 61.25])
    const long = data(Array.from({ length: 2500 }, (_, i) => 5 + ((i * 7) % 13)))
    const weighted = plot('WMA(close,250)', long)
    for (const i of [249, 250, 987, 2499]) {
      const reference =
        long.slice(i - 249, i + 1).reduce((sum, b, j) => sum + b.close * (j + 1), 0) / 31375
      expect(weighted[i]).toBeCloseTo(reference, 10)
    }
  })
  it('supports average-type inputs and Hull against its explicit weighted formula', () => {
    const r = study(
      'input averageType=AverageType.HULL; plot hull=MovingAverage(averageType,close,4);plot manual=WMA(2*WMA(close,2)-WMA(close,4),2);plot single=MovingAverage(AverageType.WEIGHTED,close,1)',
      bars,
    )
    expect(r.plots[0].values).toEqual(r.plots[1].values)
    expect([...r.plots[2].values]).toEqual(bars.map((b) => b.close))
    expect(plot('MovingAverage(data=close,length=2)')).toEqual(plot('SMA(close,2)'))
  })
  it('returns the selected MACD series with independent signal warm-up', () => {
    const r = study(
      'declare lower; plot val=MACD(2,3,2).Value;plot avg=MACD(fastLength=2,slowLength=3,macdLength=2).Avg;plot diff=MACD(2,3,2).Diff;',
      bars,
    )
    const reference = study('plot a=EMA(close,2)-EMA(close,3);plot b=EMA(a,2);plot c=a-b;', bars)
    expect(r.pane).toBe('lower')
    expect(r.plots.map((p) => p.values)).toEqual(reference.plots.map((p) => p.values))
    expect(plot('MACD(2,3,2,AverageType.SIMPLE)')).toEqual(plot('SMA(close,2)-SMA(close,3)'))
    expect(r.plots[1].values[2]).toBeNaN()
  })
  it('uses finite math and inputs whose logarithm or root is undefined stay missing', () => {
    expect(plot('Max(AbsValue(close-13), Min(open, 2))')).toEqual([3, 2, 2, 3, 2, 5])
    expect(plot('Sqr(Sqrt(4))')).toEqual(bars.map(() => 4))
    expect(plot('Log(0)').every(Number.isNaN)).toBe(true)
    expect(plot('Sqrt(-1)').every(Number.isNaN)).toBe(true)
    expect(plot('not (close > 14)')).toEqual([1, 1, 1, 0, 1, 0])
  })
  it('uses inclusive current-bar windows with correct crossing precedence and missing history', () => {
    expect(plot('close crosses above 12 within 2 bars')).toEqual([NaN, 1, 1, 1, 1, 0])
    expect(plot('close == 10 within 1 bar')).toEqual([1, 0, 0, 0, 0, 0])
    expect(plot('close == 16 within 3 bars and close > 15')).toEqual([NaN, NaN, 0, 1, 0, 1])
    const s = study('input n=3;plot scan=close==13 within n bars;', bars)
    expect([...s.plots[0].values]).toEqual([NaN, 1, 1, 1, 0, 0])
    expect(signalAt(s, 0)).toBe('Warm-up')
    expect(signalAt(s, 1)).toBe('Match')
    expect(signalAt(s, 5)).toBe('No match')
  })
  it('does not authorize a new entry until exit data is available and agrees with scan status', async () => {
    const code = 'enter=1;exit=Average(close,3)<0;'
    const prefix = simulate(bars.slice(0, 2), code, initial)
    expect(prefix.pending).toBeNull()
    expect(simulate(bars, code, initial).trades[0].entry).toBe(3)
    const signals: string[] = []
    await scan(
      ['A', 'B'],
      { code, settings: initial },
      new AbortController().signal,
      async (symbol) => bars.slice(0, symbol === 'A' ? 2 : 3),
      (row) => signals.push(row.signal),
      false,
    )
    expect(signals).toEqual(['Warm-up', 'Entry'])
  })
  it.each([
    'declare upper;declare lower;plot a=1',
    'declare hidden;plot a=1',
    'def a=1;declare lower;plot b=a',
    'plot a=MACD().constructor',
    'plot a=MACD().Value.foo',
    'plot a=MACD(1,2,3,4)',
    'plot a=ATR(251)',
    'plot a=ATR(1,2)',
    'plot a=ATR(length=2,length=3)',
    'plot a=ATR(length=3,AverageType.SIMPLE)',
    'plot a=TrueRange(high,close)',
    'plot a=MovingAverage(AverageType.constructor,close,5)',
    'input method=AverageType.HULL;plot a=method',
    'plot a=close within 0 bars',
    'plot a=close within 3 bar',
    'plot a=close within -3 bars',
    'plot a=close within 250',
    'plot a=Log(close,2)',
    'plot a=MACD().Avg[-1]',
  ])('rejects undeclared, noncausal or invalid syntax %#', (invalid) => {
    expect(() => study(invalid, bars)).toThrow()
  })
})

describe('Visual strategy and study scan builder', () => {
  it.each(Object.entries(presets))(
    'makes causal, independently inspectable strategy and scan scripts for %s',
    (_, make) => {
      const sample = demoBars('NVDA', '1d', 'regular').slice(-120)
      const plan = make()
      const strategy = buildScript(plan, 'Strategy')
      const filter = buildScript(plan, 'Scan')
      const full = study(strategy, sample)
      const scan = study(filter, sample)
      expect(full.enter).toEqual(scan.plots[0].values)
      expect(scan.enter).toBeUndefined()
      expect(scan.plots[0].name).toBe('scan')
      for (const n of [1, 15, 39, 92]) {
        const replay = study(strategy, sample.slice(0, n))
        expect(replay.enter).toEqual(full.enter?.slice(0, n))
        expect(replay.exit).toEqual(full.exit?.slice(0, n))
        expect(replay.plots.map((p) => p.values)).toEqual(full.plots.map((p) => p.values.slice(0, n)))
      }
    },
  )
  it('compiles every available series and validates all numeric fields before generating code', () => {
    const plan: Plan = presets['EMA crossover']()
    for (const field of Object.keys(choices) as Field[]) {
      plan.entry.rules[0].right = operand(field)
      for (const mode of ['Strategy', 'Scan'] as const)
        expect(() => study(buildScript(plan, mode), bars)).not.toThrow()
    }
    for (const parameter of ['', '-', '1e6', '1;plot b=2', 'NaN', '10000000000000000']) {
      plan.entry.rules[0].right = { field: 'Value', parameter }
      expect(() => buildScript(plan, 'Scan')).toThrow()
    }
    plan.entry.rules[0].right = operand('Value', -5.2)
    plan.entry.rules[0].within = '251'
    expect(() => buildScript(plan, 'Strategy')).toThrow()
    plan.entry.rules = Array.from({ length: 4 }, () => presets['EMA crossover']().entry.rules[0])
    expect(() => buildScript(plan, 'Scan')).toThrow()
  })
  it('sorts missing and warm-up values last in both directions without mutating the scan', () => {
    const rows: ScanRow[] = [
      { symbol: 'C', signal: 'Warm-up', plot: NaN, bars: [] },
      { symbol: 'A', signal: 'Entry', plot: 4, bars },
      { symbol: 'B', signal: 'Exit', plot: 3, bars },
    ]
    expect(sortRows(rows, 'plot', true).map((r) => r.symbol)).toEqual(['A', 'B', 'C'])
    expect(sortRows(rows, 'plot', false).map((r) => r.symbol)).toEqual(['B', 'A', 'C'])
    expect(sortRows(rows, 'time', true).map((r) => r.symbol)).toEqual(['A', 'B', 'C'])
    expect(rows[0].symbol).toBe('C')
  })
})
