import { expect, it } from 'vitest'
import { study } from '../src/strategy/script.ts'
import { initial, simulate } from '../src/strategy/backtest.ts'
const sample = [12, 15, 14, 10, 9, 20].map((price, i) => ({
  open: price,
  close: price,
  high: price + 1,
  low: price - 1,
  time: 1700000000 + i * 60,
  volume: 100 + i,
}))
const settings = { ...initial, slip: 0, fee: 1, capital: 1000 }
const short = `input qty=4;
 AddOrder(OrderType.SELL_TO_OPEN, BarNumber()==1, open[-1], qty);
 AddOrder(OrderType.BUY_TO_CLOSE, BarNumber()==3, tradeSize=qty);`
const long = short.replace('SELL_TO_OPEN', 'BUY_TO_OPEN').replace('BUY_TO_CLOSE', 'SELL_TO_CLOSE')
it('models reserved capital, both commissions, marks, next opens and pending covers', () => {
  const r = simulate(sample, short, settings)
  expect(r.trades).toMatchObject([{ quantity: 4, entry: 1, sell: 15, exit: 3, buy: 10, pnl: 18 }])
  expect(r.equity).toEqual([1000, 999, 1003, 1018, 1018, 1018])
  expect(simulate(sample.slice(0, 1), short, settings).pending).toBe('Sell short')
  expect(simulate(sample.slice(0, 3), short, settings).pending).toBe('Cover')
  expect(simulate(sample, short, { ...settings, slip: 100 }).net).toBeCloseTo(17)
  expect(simulate(sample, long, settings).net).toBeCloseTo(-22)
  expect(simulate(sample, long, { ...settings, allocation: 6 }).skipped).toBe(1)
  expect(simulate(sample, short, { ...settings, allocation: 6 }).trades).toHaveLength(0)
})
it('seeds CompoundValue chronologically, permits only historical reads and preserves missing observations', () => {
  const r = study(
    `rec f=CompoundValue(2,f[1]+f[2],1);
 def value=CompoundValue(1,if close>close[1] then Max(value[1],close) else value[1],close);
 plot one=f;plot two=value; plot three=GetValue(TotalSum(volume),1,2);`,
    sample,
  )
  expect([...r.plots[0].values]).toEqual([1, 1, 2, 3, 5, 8])
  expect([...r.plots[1].values]).toEqual([12, 15, 15, 15, 15, 20])
  expect([...r.plots[2].values]).toEqual([NaN, 100, 201, 303, 406, 510])
  expect([...study('plot t = GetTime()', sample).plots[0].values]).toEqual(
    sample.map((b) => b.time * 1000),
  )
  expect([...study('plot n = Round(Power(close,2)/3, 1)', sample).plots[0].values]).toEqual([
    48, 75, 65.3, 33.3, 27, 133.3,
  ])
  expect([...study('plot n=Power(Double.NaN,0)', sample).plots[0].values]).toEqual(sample.map(() => NaN))
})
it.each([
  short.replace('qty=4', 'qty=4.2'),
  short.replace('tradeSize=qty', 'tradeSize=5'),
  short.replace('tradeSize=qty', 'open[-1],'),
  short.replace('SELL_TO_OPEN', 'BUY_TO_OPEN'),
  short + 'enter=1;',
  short.replace('open[-1]', 'open[-2]'),
  short.replace('open[-1]', 'high'),
  short.replace('BarNumber()==1', 'open[-1]>0'),
  short.replace('SELL_TO_OPEN', 'BUY_AUTO'),
  short.replace('tradeSize=qty', 'price=tradeSize=qty'),
  'rec a=CompoundValue(1,a[2],0);plot v=a',
  'plot f=CompoundValue(1,f+2,1)',
  'plot f=CompoundValue(1,f[-1],1)',
  'plot f=CompoundValue(1,f[1]+Function(3),1)',
  'plot f=CompoundValue(1,f[1],f[1])',
  'plot f=GetValue(close,2,1)',
  'plot f=GetValue(close,-1)',
  'plot f=Round(close,1000)',
])('rejects unsupported forms before running %#', (code) => {
  expect(() => study(code, [])).toThrow()
})
