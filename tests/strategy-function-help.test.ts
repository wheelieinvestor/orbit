import { describe, expect, it, vi } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { makeRule, observeStudy } from '../src/strategy/alertRules.ts'
import { initial, simulate } from '../src/strategy/backtest.ts'
import { formulaGroup } from '../src/strategy/formulas.ts'
import { functionTopics, searchTopics } from '../src/strategy/functionHelp.ts'
import { math, pair } from '../src/strategy/math.ts'
import { referencedStudies } from '../src/strategy/reference.ts'
import { scan } from '../src/strategy/scan.ts'
import { examples, maxBars, study } from '../src/strategy/script.ts'
import { timeSlots } from '../src/strategy/sessionClock.ts'
import { displayCommands } from '../src/strategy/studyDisplay.ts'

const time = (iso: string) => Date.parse(iso) / 1000
const start = time('2026-03-09T13:30Z')
function bar(close: number, i: number): Bar {
  return {
    time: start + 60 * i,
    open: close,
    high: close + 0.1,
    low: close - 0.1,
    close,
    volume: i * 100,
  }
}
const bars = [11, 1, 2, 5].map(bar)
const draw = (expression: string, sample = bars) => [
  ...study('AddCloud(' + expression + ',close);', sample, '1m').display!.clouds[0].first,
]
const values = (expression: string, sample = bars) => [
  ...study('plot x=' + expression, sample, '1m').plots[0].values,
]

describe('Calendar weeks', () => {
  it('uses Monday boundaries, a partial January week and the Central calendar across DST', () => {
    const dates = [
      '2026-01-01T05:59Z',
      '2026-01-01T06:00Z',
      '2026-01-05T05:59Z',
      '2026-01-05T06:00Z',
      '2026-03-09T04:59Z',
      '2026-03-09T05:00Z',
    ]
    const sample = dates.map((date, i) => ({ ...bar(10, i), time: time(date) }))
    expect(values('GetWeek()', sample)).toEqual([53, 1, 1, 2, 10, 11])
    expect(values('GetWeek() % 2 == 1', sample)).toEqual([1, 1, 1, 0, 0, 1])
    expect(values('5 + 5 % 2 * 3', sample)[0]).toBe(8)
    expect(values('5 % 0')[0]).toBeNaN()
    expect(draw('GetLastWeek()', sample)).toEqual(Array(6).fill(11))
    expect(draw('GetLastWeek()', sample.slice(0, 5))).toEqual(Array(5).fill(10))
    const label = [{ ...bars[0], time: time('2026-01-05T00:00Z') }]
    expect(study('plot w=GetWeek()', label, '1w').plots[0].values[0]).toBe(2)
    expect(study('plot w=GetWeek()', label, '1d').plots[0].values[0]).toBe(2)
    expect(values('GetWeek()', label)[0]).toBe(1)
    // A leap year starting on Sunday would otherwise count a week 54.
    expect(values('GetWeek()', [{ ...bars[0], time: time('2012-12-31T15:00Z') }])[0]).toBe(53)
    expect(values('GetWeek()', [{ ...bars[0], time: NaN }])[0]).toBeNaN()
  })
})

describe('Retrospective drawings', () => {
  it('fits a single least-squares line and holds the last population and residual deviations over the fitted interval', () => {
    const line = draw('InertiaAll(close,3)')
    const stdev = draw('StDevAll(data=close,length=3)')
    const error = draw('StErrAll(close,3)')
    for (const values of [line, stdev, error]) expect(values[0]).toBeNaN()
    for (let i = 1; i <= 3; i++) {
      expect(line[i]).toBeCloseTo(2 / 3 + 2 * (i - 1), 10)
      expect(stdev[i]).toBeCloseTo(Math.sqrt(26) / 3, 10)
      expect(error[i]).toBeCloseTo(Math.sqrt(2) / 3, 10)
    }
    expect(draw('InertiaAll(close,3,extendToLeft=yes)')[0]).toBeCloseTo(-4 / 3)
    expect(draw('StErrAll(close,3,0,0,1,no)')[0]).toBeCloseTo(Math.sqrt(2) / 3)
    for (const name of ['Inertia', 'StErr', 'StDev']) {
      expect(draw(name + 'All(close)').at(-1)).toBeCloseTo(values(name + '(close,4)').at(-1)!, 10)
      expect(draw(name + 'All(close,3)').at(-1)).toBeCloseTo(values(name + '(close,3)').at(-1)!, 10)
    }
  })
  it('uses only observed bars from a valid Eastern date/time, with missing incompatible or future windows', () => {
    const anchor = 'InertiaAll(close,2,startDate=20260309,startTime=0931)'
    expect(draw(anchor)).toEqual(draw('InertiaAll(close,3)'))
    expect(draw('StDevAll(close,startDate=20260308)')).toEqual(draw('StDevAll(close)'))
    expect(draw('StErrAll(close,startDate=20260310)').every(Number.isNaN)).toBe(true)
    expect(draw(anchor, bars.slice(0, 2)).every(Number.isNaN)).toBe(true)
    const saved = { code: 'AddLabel(yes,AsText(' + anchor + '));', name: 'A', id: 'A', favorite: false }
    expect(formulaGroup(saved, bars, 'auto', '1m')?.labels?.[0].text).toBe('4.67')
    expect(formulaGroup(saved, bars, 'auto', '1d')?.labels?.[0].text).toBe('N/A')
    expect(formulaGroup(saved, bars, 'auto')?.labels?.[0].text).toBe('N/A')
  })
  it('respects gaps, unavailable warm-up, constants and the maximum history', () => {
    const missing = bars.map((b, i) => (i === 1 ? { ...b, volume: null } : b))
    for (const name of ['InertiaAll', 'StDevAll', 'StErrAll']) {
      expect(draw(name + '(close,5)').every(Number.isNaN)).toBe(true)
      expect(draw(name + '(volume,3)', missing).every(Number.isNaN)).toBe(true)
      expect(
        draw(name + '(volume,2)', missing)
          .slice(-2)
          .every(Number.isFinite),
      ).toBe(true)
      expect(draw(name + '(close)', [])).toEqual([])
    }
    expect(draw('StDevAll(close,1)')).toEqual([NaN, NaN, NaN, 0])
    expect(draw('StDevAll(10)')).toEqual([0, 0, 0, 0])
    expect(draw('StErrAll(12)')).toEqual([0, 0, 0, 0])
    const long = Array.from({ length: maxBars }, (_, i) => bar(1e8 + i * 0.125, i))
    const line = draw('InertiaAll(close)', long)
    expect(line[0]).toBeCloseTo(1e8, 7)
    expect(line.at(-1)).toBeCloseTo(long.at(-1)!.close, 7)
    expect(draw('StErrAll(close)', long).every((v) => v === 0)).toBe(true)
  })
  it.each([
    'GetWeek(1)',
    'GetLastWeek(close)',
    'StDevAll()',
    'StErrAll(close,1)',
    'InertiaAll(close,251)',
    'StDevAll(close,length=0)',
    'StDevAll(close,close)',
    'StDevAll(close,3,length=3)',
    'InertiaAll(close,startDate=20260229)',
    'StDevAll(close,startDate=20260310,startTime=2400)',
    'StErrAll(close,startTime=0930)',
    'InertiaAll(close,3,extendToRight=yes)',
    'StErrAll(close,3,extendToLeft=close)',
    'StDevAll(close,3,extendToLeft=2)',
  ])('rejects invalid %s before data is loaded', (expr) => {
    expect(() => draw(expr, [])).toThrow(/Line 1/)
  })
})

describe('No hindsight in decisions', () => {
  const raw = 'plot scan=close > 1;enter=close == 11;exit=close == 2;'
  const display =
    'AddCloud(InertiaAll(close),StErrAll(close));AddLabel(yes,GetLastWeek());scan.SetHiding(StDevAll(close)>1);'
  const config = {
    symbol: 'ABC',
    index: 0,
    interval: '1m',
    threshold: 0.5,
    direction: 'either',
    duration: 0,
    repeat: true,
  } as const
  it.each(['GetLastWeek()', 'StDevAll(close)', 'StErrAll(close)', 'InertiaAll(close,3)'])(
    'cannot use %s as a numeric dependency',
    (expr) => {
      for (const code of [
        'plot scan=' + expr,
        display.split('scan.')[0] + 'def x=' + expr + ';plot p=x;',
        'enter=IsInfinite(' + expr + ');exit=no;',
        'plot x=GetValue(close,' + expr + ',10);',
        'plot x=if no then ' + expr + ' else close;',
        'plot x=fold k=0 to 2 do ' + expr + ';',
        'rec x=CompoundValue(1,x[1],' + expr + ');plot y=x;',
        'AddOrder(OrderType.BUY_TO_OPEN,close>' + expr + ');AddOrder(OrderType.SELL_TO_CLOSE,no);',
      ])
        expect(() => study(code, [])).toThrow(/drawing/i)
      expect(() => makeRule({ ...config, code: 'plot signal=' + expr }, [], 0, 'a')).toThrow(
        /drawings only/,
      )
    },
  )
  it('checks every prefix against an unannotated simulation, scans and alert observations', async () => {
    for (let i = 1; i <= bars.length; i++) {
      const sample = bars.slice(0, i)
      const baseline = simulate(sample, raw, initial, '1m')
      const drawn = simulate(sample, raw + display, initial, '1m')
      expect(drawn.trades).toEqual(baseline.trades)
      expect(drawn.equity).toEqual(baseline.equity)
      expect(drawn.series.plots[0].values).toEqual(baseline.series.plots[0].values)
    }
    const match = vi.fn()
    const getBars = vi.fn(async () => bars)
    const run = (code: string) =>
      scan(
        ['ABC'],
        { code, settings: initial },
        new AbortController().signal,
        getBars,
        match,
        false,
        0,
        '1m',
      )
    await expect(run('plot scan=StDevAll(close)>1')).rejects.toThrow(/drawings only/)
    await expect(run('AddCloud(close,InertiaAll(close))')).rejects.toThrow(/numeric plot/)
    expect(getBars).not.toHaveBeenCalled()
    await run('plot scan=close > 1;' + display)
    expect(match).toHaveBeenCalledWith(expect.objectContaining({ signal: 'Match', plot: 1 }))
    const rule = makeRule({ ...config, code: raw + display }, [], 0, 'a')
    const start = observeStudy(rule, bars.slice(0, 1), 1)
    expect(observeStudy(start.rule, bars.slice(0, 2), 2).event?.side).toBe('below')
  })
})

describe('Bounded infinity inspection', () => {
  it('supports both signs, defined intermediate values and a guarded division', () => {
    const run = study(
      'def result = close / (open - 1); plot check = IsInfinite(result); plot safe=if IsInfinite(result) then 0 else result; plot missing = result;',
      bars,
    )
    expect([...run.plots[0].values]).toEqual([0, 1, 0, 0])
    expect([...run.plots[1].values]).toEqual([1.1, 0, 2, 1.25])
    expect([...run.plots[2].values]).toEqual([1.1, NaN, 2, 1.25])
    for (const expr of [
      '1/0',
      '-1/0',
      '1/-0',
      'Double.POSITIVE_INFINITY',
      'Double.NEGATIVE_INFINITY',
      '-Double.NEGATIVE_INFINITY',
      'Log(0)',
      'Exp(1000)',
      'Power(10,500)',
    ]) {
      expect(values('IsInfinite(value=' + expr + ')')).toEqual([1, 1, 1, 1])
      expect(values(expr).every(Number.isNaN)).toBe(true)
    }
    for (const expr of ['0/0', 'Double.NaN', 'Power(10,31)', 'close[8]', 'Sqrt(-1)', '1%0', '-9'])
      expect(values('IsInfinite(' + expr + ')')).toEqual([0, 0, 0, 0])
    expect(values('IsNaN(close/0)')).toEqual([1, 1, 1, 1])
  })
  it('preserves direct values through conditional and bounded history access without leaking unbounded values into consumers', () => {
    expect(values('IsInfinite((if close==1 then -1/0 else close)[1])')).toEqual([0, 0, 1, 0])
    expect(values('IsInfinite(GetValue(close/(open-1),1,1))')).toEqual([0, 0, 1, 0])
    expect(values('IsInfinite(First(close/0))')).toEqual([1, 1, 1, 1])
    expect(values('fold k=0 to 2 with n do n+IsInfinite(1/k)')).toEqual([1, 1, 1, 1])
    expect(values('Lowest(close/0,2)').every(Number.isNaN)).toBe(true)
    expect(draw('close/0').every(Number.isNaN)).toBe(true)
    expect(study('enter=close/0;exit=no;', bars).enter!.every(Number.isNaN)).toBe(true)
    expect(simulate(bars, 'enter=close/0;exit=no;', initial).trades).toHaveLength(0)
  })
})
describe('Function help', () => {
  it('finds exact and partial names, normalized search, category filters and example text', () => {
    expect(searchTopics('getweek()', '')[0].name).toBe('GetWeek')
    expect(searchTopics(' regression line ', 'Statistics').map((x) => x.name)).toContain('Inertia')
    expect(searchTopics('StErrAll', 'Drawings')[0].name).toBe('StErrAll')
    expect(searchTopics('StErrAll', 'Statistics')).toEqual([])
    expect(searchTopics('unavailable_call', '')).toEqual([])
    expect(
      searchTopics('GetLast', 'Drawings')
        .slice(0, 4)
        .every((x) => x.name.startsWith('GetLast')),
    ).toBe(true)
  })
  it('compiles every topic, checks the bounded output and evaluates insertable expressions', () => {
    const names = new Set(functionTopics.map((t) => t.name.toLowerCase()))
    expect(names.size).toBe(functionTopics.length)
    for (const name of [
      ...timeSlots.keys(),
      ...referencedStudies,
      ...math.keys(),
      ...pair.keys(),
      ...displayCommands,
    ])
      expect(names.has(name), name).toBe(true)
    const sample = Array.from({ length: 90 }, (_, i) => bar(50 + Math.sin(i / 3), i))
    for (const topic of functionTopics) {
      expect(() => study(topic.sample, []), topic.name).not.toThrow()
      const result = study(topic.sample, sample, '1m')
      for (const p of result.plots) expect(p.values.some(Number.isFinite), topic.name).toBe(true)
      if (topic.expression)
        expect(values(topic.expression, sample).some(Number.isFinite), topic.name).toBe(true)
    }
    expect(study(examples['Fitted channel'], sample, '1m').display?.clouds).toHaveLength(1)
  })
  it('gives actionable diagnostics for unsupported functions and alternate price sources', () => {
    expect(() => study('plot x=GetPortfolioValue();', [])).toThrow(/Function help/)
    expect(() => study('plot x=close("OTHER");', [])).toThrow(/selected symbol and interval/)
  })
})
