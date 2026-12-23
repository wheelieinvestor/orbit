import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { study, maxBars } from '../src/strategy/script.ts'
import { formulaGroup, saveFormula } from '../src/strategy/formulas.ts'
import { simulate, initial } from '../src/strategy/backtest.ts'

function sample(prices: number[]): Bar[] {
  return prices.map((close, i) => ({
    open: close + (i % 3) - 1,
    high: close + 2,
    low: close - 2,
    close,
    volume: (i + 1) * 10,
    time: 1_740_000_000 + i * 60,
  }))
}
const bars = sample([10, 12, 12, 9, 15, 11, 7, 10])
const values = (code: string, input = bars) => [...study('plot result=' + code, input).plots[0].values]
const scalarLoop = 'fold k=0 to n with hits do hits+GetValue(close,k,n-1)'
const average = 'input n=3; plot mean=(' + scalarLoop + ')/n;'
describe('bounded iteration and historical reads', () => {
  it('includes the starting index, excludes the end, resets the accumulator each bar and scopes local names', () => {
    const result = study(
      `
       input n=5
       plot f = fold item = 1 to n + 1
                with product = 1 do product * item;
       plot center = (fold k = 0 to (n-2) with s do
                      s+GetValue(close, k, n-3))/3;
       plot sum = fold k=0 to 1 with s=close do s+1;`,
      bars,
    )
    expect([...result.plots[0].values]).toEqual(bars.map(() => 120))
    expect(result.plots[1].values).toEqual(study('plot mean = Average(close,3)', bars).plots[0].values)
    expect([...result.plots[2].values]).toEqual(bars.map((b) => b.close + 1))
    expect(values('fold k=1 to 4 do k*2')).toEqual(bars.map(() => 6))
    expect(values('fold k=2 to 2 with v=close do v+1')).toEqual(bars.map((b) => b.close))
  })
  it('tests while before each iteration, returning the last accumulated value on a false condition', () => {
    expect(values('fold k=0 to 7 with hits while hits<3 do hits+1')).toEqual(bars.map(() => 3))
    expect(values('fold k=0 to 2 with s=4 while no do s*2')).toEqual(bars.map(() => 4))
    const distance = values(
      'fold k=0 to 3 with v=Double.NaN while IsNaN(v) do if GetValue(close,k)>10 then k else Double.NaN',
    )
    expect(distance).toEqual([NaN, 0, 0, 1, 0, 0, 1, 2])
    expect(values('fold k=0 to 2 with v while close[1] > 0 do v+1')).toEqual([NaN, 2, 2, 2, 2, 2, 2, 2])
  })
  it('allows precomputed series and scalar math inside a loop or seeded recurrence', () => {
    const r = study(
      `def prior=Average(volume,2)
      plot total = fold k=0 to 2 with s do s+GetValue(Average(volume,2),k,1)
      plot copy = prior+prior[1]
      rec acc=CompoundValue(1,acc[1]+Round(number=GetValue(close,1),numberOfDigits=1),0);
      plot check = acc;`,
      bars,
    )
    expect(r.plots[0].values).toEqual(r.plots[1].values)
    expect([...r.plots[2].values]).toEqual([0, 10, 22, 34, 43, 58, 69, 76])
    expect(
      values('fold k=0 to 4 with sum do sum+ (if k between 1 and 2 then power(k,2) else 0)'),
    ).toEqual(bars.map(() => 5))
    expect(values('fold k=0 to 3 with v do v+ (k is greater than 0)')).toEqual(bars.map(() => 2))
    expect(values('fold k=0 to 3 with v do v+ (k is false)')).toEqual(bars.map(() => 1))
  })
  it('supports the current bar, named arguments and the most recent equal extreme', () => {
    expect(values('GetValue(close,0)')).toEqual(bars.map((b) => b.close))
    expect(values('GetValue(data=close,dynamicOffset=1,maxOffset=0)')).toEqual(values('close[1]'))
    expect(values('GetMaxValueOffset(high,3)')).toEqual([NaN, NaN, 0, 1, 0, 1, 2, 2])
    expect(values('GetMinValueOffset(low,3)')).toEqual([NaN, NaN, 2, 0, 1, 2, 0, 1])
    expect(values('GetValue(volume,GetMaxValueOffset(high,3),3)')).toEqual([
      NaN,
      NaN,
      30,
      30,
      50,
      50,
      50,
      60,
    ])
    expect(
      values('GetValue(data=volume,maxOffset=2,dynamicOffset=GetMinValueOffset(length=3,data=low))'),
    ).toEqual([NaN, NaN, 10, 40, 40, 40, 70, 70])
  })
  it('does not wrap, round or read ahead on a missing, negative, non-integral or excessive dynamic offset', () => {
    const data = sample([1, 2, 3, 4, 5, 6, 7, 8])
    ;[NaN, -1, 0, 1.5, 3, 2, 1, 0].forEach((delay, i) => {
      data[i].volume = Number.isFinite(delay) ? delay : null
    })
    expect(values('GetValue(close,volume,2)', data)).toEqual([NaN, NaN, 3, NaN, NaN, 4, 6, 8])
    expect(values('fold k=0 to 1 do GetValue(close,volume+k,2)', data)).toEqual([
      NaN,
      NaN,
      3,
      NaN,
      NaN,
      4,
      6,
      8,
    ])
    const d = sample(Array.from({ length: 260 }, (_, i) => i + 1))
    expect(values('GetValue(close,250)', d).at(-1)).toBe(10)
    expect(values('GetValue(close,BarNumber()-1)', d).at(-1)).toBeNaN()
  })
  it('checks the sum of repeated work on empty input and full-length histories', () => {
    const data = sample(Array.from({ length: maxBars }, (_, i) => 10 + (i % 91)))
    const accepted = 'input n=250; plot sum=(' + scalarLoop + ')/n;'
    expect(study(accepted, data).plots[0].values).toEqual(
      study('plot simple=Average(close,250)', data).plots[0].values,
    )
    const excessive = accepted + 'plot again=' + scalarLoop + ';'
    for (const history of [[], data]) expect(() => study(excessive, history)).toThrow(/Reduce fold/)
  })
  it('preserves every prefix through a backtest, including a partial warm-up', () => {
    const script = average + 'enter=close crosses above mean; exit=close crosses below mean;'
    const full = simulate(bars, script, initial)
    for (let count = 1; count < bars.length; count++) {
      const partial = simulate(bars.slice(0, count), script, initial)
      expect(partial.series.enter).toEqual(full.series.enter!.slice(0, count))
      expect(partial.series.exit).toEqual(full.series.exit!.slice(0, count))
      expect(partial.equity).toEqual(full.equity.slice(0, count))
    }
  })
})
describe('numerically stable rolling statistics', () => {
  it('computes medians including ties, removes expired items and resets incomplete windows', () => {
    expect(values('Median(close,3)')).toEqual([NaN, NaN, 12, 12, 12, 11, 11, 10])
    expect(values('Median(close,4)')).toEqual([NaN, NaN, NaN, 11, 12, 11.5, 10, 10.5])
    const missing = structuredClone(bars)
    missing[4].volume = null
    expect(values('Median(volume,3)', missing)).toEqual([NaN, NaN, 20, 30, NaN, NaN, NaN, 70])
    expect(values('GetMaxValueOffset(volume,3)', missing)).toEqual([NaN, NaN, 0, 0, NaN, NaN, NaN, 0])
    expect(values('Covariance(data1=volume,data2=close,length=3)', missing).map(Number.isNaN)).toEqual([
      true,
      true,
      false,
      false,
      true,
      true,
      true,
      false,
    ])
  })
  it('handles flat or degenerate samples without inventing a correlation, and removes an old outlier', () => {
    const data = sample([1e14, 1, 2, 3, 3, 3, 3, 3])
    expect(values('StDev(close,3)', data)[3]).toBeCloseTo(Math.sqrt(2 / 3), 10)
    expect(values('StDev(close,3)', data)[5]).toBe(0)
    expect(values('Correlation(close,volume,3)', data)[5]).toBeNaN()
    expect(values('Correlation(close,-close,3)', data)[3]).toBeCloseTo(-1, 10)
    expect(values('Covariance(close,volume,3)', data)[3]).toBeCloseTo(20 / 3, 10)
    expect(values('StErr(close,3)', data)[3]).toBe(0)
    expect(values('Inertia(close,1)', data).every(Number.isNaN)).toBe(true)
    const large = sample([1e12 - 1, 1e12, 1e12 + 1])
    expect(values('StDev(close,3)', large)[2]).toBeCloseTo(Math.sqrt(2 / 3), 10)
  })
  it('compares selected rolling windows against independent regression, error, covariance and correlation calculations', () => {
    const data = sample(Array.from({ length: maxBars }, (_, i) => 30 + ((i * 3) % 71) + Math.cos(i)))
    for (const n of [2, 3, 24, 250]) {
      const fit = values('Inertia(close,' + n + ')', data)
      const se = values('StErr(close,' + n + ')', data)
      const cov = values('Covariance(close,volume,' + n + ')', data)
      const cor = values('Correlation(close,volume,' + n + ')', data)
      for (const end of [n - 1, n, n + 1, 2 * n - 1, 2 * n, 2 * n + 1, 871, 1930, maxBars - 1]) {
        const window = data.slice(end + 1 - n, end + 1)
        const mean = window.reduce((s, b) => s + b.close, 0) / n
        const mx = (n - 1) / 2
        const sxx = window.reduce((s, _, i) => s + (i - mx) ** 2, 0)
        const syy = window.reduce((s, b) => s + (b.close - mean) ** 2, 0)
        const sxy = window.reduce((s, b, i) => s + (i - mx) * (b.close - mean), 0)
        const slope = sxy / sxx
        const variance = window.reduce((s, b, i) => s + (b.close - mean - slope * (i - mx)) ** 2, 0) / n
        expect(fit[end]).toBeCloseTo(mean + slope * mx, 9)
        expect(se[end]).toBeCloseTo(Math.sqrt(variance), 8)
        expect(cov[end]).toBeCloseTo((sxy * 10) / n, 8)
        expect(cor[end]).toBeCloseTo(sxy / Math.sqrt(sxx * syy), 9)
      }
    }
  })
})
describe('study references and named plot presentation', () => {
  it('resolves only supported plots with a declared purpose', () => {
    expect(values('reference SimpleMovingAvg(price=close,length=3).SMA')).toEqual(
      values('Average(close,3)'),
    )
    expect(values('MovAvgExponential(close,3).AvgExp')).toEqual(values('EMA(close,3)'))
    expect(values('HullMovingAvg(length=3).HMA')).toEqual(
      values('MovingAverage(AverageType.HULL,close,3)'),
    )
    expect(values('reference MACD(2,3,2).Avg')).toEqual(values('MACD(2,3,2).Avg'))
    expect(values('reference ATR(2).ATR')).toEqual(values('ATR(2)'))
    expect(values('reference RSI(price=close,length=2).RSI')).toEqual(values('RSI(2)'))
    expect(values('RSI(2,price=close,averageType=AverageType.SIMPLE).RSI')).toEqual([
      NaN,
      NaN,
      100,
      0,
      50 * (1 + 1 / 3),
      60,
      0,
      50 * (1 - 1 / 7),
    ])
    expect(values('RSI(overBought=77).OverBought')).toEqual(bars.map(() => 77))
    expect(values('BollingerBands(length=3,price=close).UpperBand')).toEqual(
      values('Average(close,3)+2*StDev(close,3)'),
    )
    expect(values('BollingerBands(close,0,3,-1,2,AverageType.EXPONENTIAL).LowerBand')).toEqual(
      values('EMA(close,3)-StDev(close,3)'),
    )
    expect(
      values('KeltnerChannels(length=2,trueRangeAverageType=AverageType.WILDERS).Upper_Band'),
    ).toEqual(values('SMA(close,2)+2*ATR(2)'))
    expect(values('KeltnerChannels(length=3,factor=1.5).Lower_Band')).toEqual(
      values('Average(close,3)-1.5*Average(TrueRange(high,close,low),3)'),
    )
    expect(values('Momentum(2).Momentum')).toEqual(values('close-close[2]'))
    expect(values('RateOfChange(length=2,price=close).ROC')).toEqual(
      values('100*(close-close[2])/close[2]'),
    )
  })
  it('supports safe, explicitly named math arguments and complete statements split across lines', () => {
    expect(values('Power(power=2,number=close)')).toEqual(values('Sqr(value=close)'))
    expect(values('Max(value2=1,value1=close)')).toEqual(values('close'))
    expect(values('Round(numberOfDigits=0,number=close/3)')).toEqual(values('Round(close/3,0)'))
    expect(values('TotalSum(data=volume)')).toEqual(values('TotalSum(volume)'))
    expect(values('Sin(angle=ASin(value=1))')).toEqual(values('Cos(angle=ACos(value=1))'))
    expect(values('MovingAverage(\nAverageType.SIMPLE,close,3)')).toEqual(values('Average(close,3)'))
    expect(values('if yes then close else\nDouble.NaN')).toEqual(values('close'))
  })
  it('stores only six-digit named colors on the requested plots and survives save/load', () => {
    const code =
      'plot A=close;plot B=open; plot C=low\nB.SetDefaultColor(Color.CYAN); a.SetDefaultColor(Color.LIGHT_ORANGE);'
    const result = study(code, bars)
    expect(result.plots.map((p) => p.color)).toEqual(['#FFA500', '#00FFFF', undefined])
    const saved = saveFormula([], { id: 'example', favorite: false, name: 'Example', code })
    expect(formulaGroup(saved[0], bars)?.lines[0].values).toEqual(result.plots[0].values)
    expect(formulaGroup(saved[0], bars)?.lines[0].color).toBe('#FFA500')
  })
  it('retains existing variable names as contextual keywords and suppresses arithmetic overflow', () => {
    const output = study('def reference=close;def fold=1;plot x=reference + (fold);', bars)
    expect([...output.plots[0].values]).toEqual(bars.map((b) => b.close + 1))
    expect(values('Sum(Power(10,30),2)').every(Number.isNaN)).toBe(true)
  })
  it('preserves order timing and named crossing parameters in explicit order pairs', () => {
    const script = `AddOrder(type=OrderType.BUY_TO_OPEN, condition=Crosses(direction=CrossingDirection.ABOVE,data2=11,data1=close), price=open[-1], tradeSize=2);
     AddOrder(type=OrderType.SELL_TO_CLOSE,condition=CrossesBelow(data2=11,data1=close), tradeSize=2);`
    const result = simulate(bars, script, initial)
    expect(result.trades[0]).toMatchObject({ quantity: 2, entry: 2, exit: 4 })
    expect(result.series.enter).toEqual(
      study('enter=close crosses above 11;exit=close crosses below 11', bars).enter,
    )
  })
})
it.each([
  'plot x=fold k=0 to close do k;',
  'plot x=fold k=-1 to 3 do k;',
  'plot x=fold k=3 to 2 do k;',
  'plot x=fold k=0 to 251 do k;',
  'plot x=fold k=0 to 1.5 do k;',
  'plot x=fold k=0 to 1/0 do k;',
  'plot x=fold k=0 to 3 with k do k;',
  'plot x=fold k=0 to 1 with x do x;',
  'plot x=fold close=0 to 4 do close;',
  'def k=1; plot x=fold k=0 to 4 do k;',
  'plot x=fold k=0 to 4 with v=1 do v[1]+k;',
  'plot x=fold k=0 to 4 with v=1 do v+k; plot y=k;',
  'plot x=fold k=0 to 4 with v=1 do v+k; plot y=v;',
  'plot x=fold k=0 to 4 with v=1 do window.open();',
  'plot x=fold k=0 to 4 with v=1 while k<1 do v+close[-1];',
  'plot x=fold k=0 to 4 with v=1 do GetValue(close,-k);',
  'plot x=fold k=0 to 4 with v=1 do GetValue(close,k,251);',
  'plot x=fold k=0 to 4 do (fold j=0 to 5 do j);',
  'plot x=fold k=0 to 4 with v=(fold j=0 to 5 do j) do k;',
  'plot x=fold k=0 to 4 do GetValue((fold j=0 to 5 do j),k);',
  'plot x=GetValue(close,1-2);',
  'input n=-1;plot x=GetValue(close,n);',
  'plot x=GetValue(close,251);',
  'plot x=GetValue(close,0.5);',
  'plot x=GetValue(close,2,high);',
  'plot x=GetValue(close,2,1);',
  'plot x=GetValue(close,1,maxOffset=1,dynamicOffset=1);',
  'plot x=RSI(overSold=90,overBought=30);',
  'plot x=Correlation(close);',
  'plot x=Correlation(close,high,length=1,length=3);',
  'plot x=Covariance(data1=close,data2=high,3);',
  'plot x=Median(close,0);',
  'plot x=Inertia(close);',
  'plot x=Round(number=close,2);',
  'plot x=Max(value1=close,value1=low);',
  'plot x=Sqrt(typo=close);',
  'plot x=reference window.open();',
  'plot x=reference Evil();',
  'plot x=KeltnerChannels().constructor;',
  'plot x=BollingerBands(displace=1).MidLine;',
  'plot x=SimpleMovingAvg(displace=-1).SMA;',
  'plot x=reference BollingerBands().UpperBand.foo;',
  'plot x=KeltnerChannels(price=close,factor=1/0);',
  'plot x=RSI(2).constructor;',
  'plot x=Crosses(close,2,direction=3);',
  'plot x=Crosses(data1=close,direction=CrossingDirection.ANY);',
  'AddOrder(type=OrderType.BUY_TO_OPEN,condition=close[-1]>0);AddOrder(OrderType.SELL_TO_CLOSE,1);',
  'plot x=close;x.SetDefaultColor(Color.constructor);',
  'plot x=close;x.SetDefaultColor("red");',
  'plot x=close;x.SetDefaultColor(Color.CYAN);x.SetDefaultColor(Color.RED);',
  'plot x=close;x.SetDefaultColor(Color.CYAN.foo);',
  'plot x=close;close.SetDefaultColor(Color.RED);',
  'def x=close;x.SetDefaultColor(Color.RED);plot y=x;',
  'plot x=close;x.constructor(Color.RED);',
])('rejects untrusted, ambiguous, or unbounded forms during empty-data validation %#', (code) => {
  expect(() => study(code, [])).toThrow()
})
