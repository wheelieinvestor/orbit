import { describe, expect, it } from 'vitest'
import { formulaGroup } from '../src/strategy/formulas.ts'
import { study } from '../src/strategy/script.ts'
import { initial, simulate } from '../src/strategy/backtest.ts'
import { reportCsv, tradeReport } from '../src/strategy/tradeReport.ts'
import type { Bar } from '../shared/model.ts'

const start = Date.parse('2026-12-10T14:30:00Z') / 1000
const bars: Bar[] = [
  [10, 11, 9, 10, 100],
  [10, 13, 9, 12, 200],
  [12, 13, 11, 12, 300],
  [11, 18, 10, 17, 400],
  [17, 18, 9, 10, 500],
].map(([open, high, low, close, volume], i) => ({
  open,
  high,
  low,
  close,
  volume,
  time: start + i * 60,
}))
const calc = (expression: string, data = bars) => [
  ...study('plot x=' + expression, data, '1m').plots[0].values,
]

describe('Functions and plot rendering', () => {
  it('supports OHLCV holders and candle calculations in declarative expressions', () => {
    expect(calc('open()')).toEqual(bars.map((b) => b.open))
    expect(calc('close()')).toEqual(bars.map((b) => b.close))
    expect(calc('volume()')).toEqual(bars.map((b) => b.volume))
    expect(calc('hl2()')).toEqual(bars.map((b) => (b.high + b.low) / 2))
    expect(calc('hlc3()')).toEqual(bars.map((b) => (b.high + b.low + b.close) / 3))
    expect(calc('ohlc4()')).toEqual(bars.map((b) => (b.open + b.high + b.low + b.close) / 4))
    expect(calc('BodyHeight()')).toEqual([0, 2, 0, 6, 7])
    expect(calc('MidBodyVal()')).toEqual([10, 11, 12, 14, 13.5])
    expect(calc('IsDoji(2)')).toEqual([NaN, 0, 1, 0, 0])
    expect(calc('IsLongWhite(2)')).toEqual([NaN, NaN, 0, 1, 0])
    expect(calc('IsLongBlack(2)')).toEqual([NaN, NaN, 0, 0, 1])
    expect(calc('IsAscending(close,2)')).toEqual([NaN, NaN, 1, 1, 0])
    expect(calc('IsDescending(value=close,length=2)')).toEqual([NaN, NaN, 0, 0, 1])
  })
  it('handles flat bars, zero volumes, missing values and the first genuine observation', () => {
    expect(calc('FastKCustom(close,2)')).toEqual([NaN, 100, 0, 100, 0])
    expect(calc('LinDev(close,3)')[2]).toBeCloseTo(8 / 9)
    expect(calc('LinDev(close,3)')[3]).toBeCloseTo(20 / 9)
    expect(calc('First(close)')).toEqual([10, 10, 10, 10, 10])
    expect(calc('First(close[1])').every(Number.isNaN)).toBe(true)
    expect(calc('Lg(100)')).toEqual([2, 2, 2, 2, 2])
    expect(calc('Lg(0)').every(Number.isNaN)).toBe(true)
    expect(calc('MoneyFlow(high,close,low,volume,2)')[2]).toBeCloseTo(100)
    expect(calc('MoneyFlow(high,close,low,volume,2)')[4]).toBeCloseTo(
      (100 * 45 * 400) / (45 * 400 + 37 * 500),
    )
    expect(
      calc(
        'MoneyFlow(high,close,low,volume,2)',
        bars.map((b) => ({ ...b, volume: 0 })),
      ),
    ).toEqual([NaN, NaN, 0, 0, 0])
    const acc = calc('AccumDist(high,close,low,open,volume)')
    expect(acc.slice(0, 4)).toEqual([0, 100, 100, 400])
    expect(acc[4]).toBeCloseTo(400 - (7 / 9) * 500)
    const withGap = bars.map((b, i) => (i === 2 ? { ...b, volume: null } : b))
    expect(calc('AccumDist(high,close,low,open,volume)', withGap).slice(2).every(Number.isNaN)).toBe(
      true,
    )
    expect(calc('LinDev(volume,2)', withGap)).toEqual([NaN, 50, NaN, NaN, 50])
  })
  it('distinguishes conditional functions from grouped expressions and evaluates missing operands honestly', () => {
    expect(calc('If(Between(close,10,12),1,-1)')).toEqual([1, 1, 1, -1, 1])
    expect(calc('if (Between(parameter=close,value1=10,value2=12)) then 1 else -1')).toEqual([
      1, 1, 1, -1, 1,
    ])
    expect(calc('If(close[1]>0,1,0)')).toEqual([NaN, 1, 1, 1, 1])
    expect(calc('If(close>12,Double.NaN,close)')).toEqual([10, 12, 12, NaN, 10])
    expect(calc('Between(close,Double.NaN,20)').every(Number.isNaN)).toBe(true)
    expect(calc('fold i=0 to 3 with s do s+If(i>0,1,0)')).toEqual([2, 2, 2, 2, 2])
    const r = study(
      'rec timer=CompoundValue(1,If(SecondsFromTime(0930)>=60,timer[1]+1,0),0);plot elapsed=timer;',
      bars,
      '1m',
    )
    expect([...r.plots[0].values]).toEqual([0, 1, 2, 3, 4])
  })
  it('weights each historical value by its lag and the current coefficient', () => {
    for (const [name, choose] of [
      ['HighestWeighted', Math.max],
      ['LowestWeighted', Math.min],
    ] as const) {
      const actual = calc(name + '(close,3,open-close)')
      expect(actual.slice(0, 2).every(Number.isNaN)).toBe(true)
      for (let i = 2; i < bars.length; i++) {
        const { open, close } = bars[i]
        const step = open - close
        expect(actual[i]).toBe(choose(close, bars[i - 1].close + step, bars[i - 2].close + 2 * step))
      }
    }
    expect(calc('HighestWeighted(close,coefficient=0)').every(Number.isNaN)).toBe(true)
    expect(calc('LowestWeighted(close,length=2,coefficient=0)')).toEqual(calc('Lowest(close,2)'))
  })
  it('measures RMS pullbacks and seeds fixed-factor smoothing after missing bars', () => {
    const dd = calc('Ulcer(close,2)')
    expect(dd.slice(0, 4)).toEqual([NaN, NaN, 0, 0])
    expect(dd[4]).toBeCloseTo(700 / 17 / Math.sqrt(2))
    expect(calc('Ulcer(0,1)').every(Number.isNaN)).toBe(true)
    expect(calc('EMA2(close,0,0.5)')).toEqual([10, 11, 11.5, 14.25, 12.125])
    expect(calc('EMA2(if BarNumber()==3 then Double.NaN else close, smoothingFactor=0.5)')).toEqual([
      10,
      11,
      NaN,
      17,
      13.5,
    ])
    const many = Array.from({ length: 17 }, () => 'HighestWeighted(close,250,1)').join('+')
    expect(() => study('plot result=' + many, [])).toThrow('Reduce the total')
  })
  it('preserves independently chosen strokes through the chart binding and parser', () => {
    const code =
      'input weight=5;plot p=close\np.SetLineWeight(weight)\np.SetStyle(Curve.SHORT_DASH)\np.SetDefaultColor(Color.CYAN);plot p2=low'
    const group = formulaGroup({ id: 'mine', name: 'Mine', code, favorite: false }, bars, 'auto', '1m')!
    expect(group.lines[0]).toMatchObject({ stroke: { pattern: 'Dashed', width: 5 }, color: '#00FFFF' })
    expect(group.lines[1].stroke).toBeUndefined()
    expect([...group.lines[0].values]).toEqual(bars.map((b) => b.close))
  })
  it.each([
    'plot p=close;p.SetLineWeight(6)',
    'plot p=close;p.SetLineWeight(1.1)',
    'plot p=close;p.SetLineWeight(1);p.SetLineWeight(1)',
    'plot p=close;p.SetStyle(Curve.NO_STYLE)',
    'plot p=close;p.SetStyle(Curve.constructor)',
    'plot p=close;p.SetStyle(Curve.FIRM);p.SetStyle(Curve.LONG_DASH)',
    'plot p=IsDoji(3,-1)',
    'plot p=MoneyFlow(close,low)',
    'plot p=EMA2(close,1,0.2)',
    'plot p=EMA2(close,0,0)',
    'plot p=EMA2(close,0,1.1)',
    'plot p=EMA2(close,0,0.5,1)',
    'plot p=EMA2(close)',
    'plot p=HighestWeighted(close,2)',
    'plot p=LowestWeighted(length=2,coefficient=1)',
    'plot p=Ulcer(close,251)',
    'plot p=AccumDist(1,2,3)',
    'plot p=if(close,high)',
    'plot p=close(symbol=msft)',
    'plot p=First(high[-1])',
    'plot p=Between(close,low,high,open)',
    'plot p=LinDev(low,400)',
    'plot p=First(close)[-1]',
    'plot p=GetAggregationPeriod(Symbol)',
    'plot p=HighestAll(close)',
    'plot p=IsAscending(close,251)',
    'plot p=moneyflow(close,low,open,volume,-1)',
  ])('rejects unsupported arguments before saving %s', (code) => {
    expect(() => study(code, [])).toThrow()
  })
})
describe('Strategy report', () => {
  const settings = { ...initial, fee: 1, capital: 1000, slip: 100 }
  const input =
    'input qty=4;AddOrder(OrderType.BUY_TO_OPEN, BarNumber()==1 or BarNumber()==4, open[-1],qty);AddOrder(OrderType.SELL_TO_CLOSE, BarNumber()==3, open[-1],qty);'
  it.each([false, true])(
    'reconciles every fill, signed position, open mark and both fees for a short=%s simulation',
    (short) => {
      const code = short
        ? input.replace('BUY_TO_OPEN', 'SELL_TO_OPEN').replace('SELL_TO_CLOSE', 'BUY_TO_CLOSE')
        : input
      const r = simulate(bars, code, settings, '1m')
      const data = tradeReport(r, bars, settings, 'ABC', '1m', 'CSV')
      expect(data.fills.map((x) => x.time)).toEqual([bars[1].time, bars[3].time, bars[4].time])
      expect(data.fills.map((x) => x.position)).toEqual(short ? [-4, 0, -4] : [4, 0, 4])
      expect(data.fills.map((x) => x.leg)).toEqual(
        short
          ? ['Sell to open', 'Buy to close', 'Sell to open']
          : ['Buy to open', 'Sell to close', 'Buy to open'],
      )
      expect(data.realized).toBeCloseTo(data.fills[0].cash + data.fills[1].cash)
      expect(data.average).toBe(data.realized)
      expect(data.best).toBe(data.realized)
      expect(data.worst).toBe(data.realized)
      expect(data.profitFactor).toBe(short ? 0 : null)
      expect(data.cost).toBe(3)
      expect(data.closed).toBe(1)
      expect(data.exposure).toBe(60)
      expect(data.open + data.realized).toBeCloseTo(r.net)
      expect(data.fills[1].realized).toBeCloseTo(data.realized)
      expect(data.fills[2].realized).toBeCloseTo(data.realized)
      expect(data.fills[0].net).toBeNull()
      const csv = reportCsv(data)
      expect(csv.split('\r\n').filter(Boolean)).toHaveLength(4)
      expect(csv).toContain(
        'Orbit,CSV,ABC,1m,1,' +
          (short ? 'Sell to open' : 'Buy to open') +
          ',2026-12-10T14:31:00.000Z,4,',
      )
      expect(csv).not.toContain('AddOrder')
      expect(csv.split('\r\n')[1].split(',').slice(-3)).toEqual(['1000', '100', '100'])
      expect(() => reportCsv({ ...data, settings: { ...settings, slip: Infinity } })).toThrow()
      expect(() => reportCsv({ ...data, symbol: '=EXPRESSION' })).toThrow()
    },
  )
  it('never invents a closing fill or leverage when the last bar is pending, truncated, or too small to size', () => {
    const sample = bars.slice(0, 1)
    const pending = tradeReport(simulate(sample, input, settings), sample, settings, 'SPY', '1d', 'demo')
    expect(pending.fills).toHaveLength(0)
    expect(pending.pending).toBe('Buy')
    expect(pending.cost).toBe(0)
    expect(pending.profitFactor).toBeNull()
    expect(pending.average).toBeNull()
    expect(() => simulate([{ ...bars[0], open: 1e-30, low: 1e-30 }], input, settings)).toThrow('sizing')
    expect(() => simulate([{ ...bars[0], time: NaN }], input, settings)).toThrow()
    expect(() => simulate([{ ...bars[0], volume: -1 }], input, settings)).toThrow()
    expect(() => simulate([{ ...bars[0], volume: Infinity }], input, settings)).toThrow()
  })
})
