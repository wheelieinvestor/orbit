import { describe, expect, it } from 'vitest'
import { demoBars } from '../src/fixtures/demo.ts'
import type { Bar } from '../shared/model.ts'
import { initial, simulate } from '../src/strategy/backtest.ts'
import { study } from '../src/strategy/script.ts'
import {
  buildPreset,
  companions,
  presetRole,
  presetSides,
  strategyPresets,
  strategyPresetMap,
  type Side,
} from '../src/strategy/strategyPresets.ts'

const preset = (title: string) => strategyPresets.find((p) => p.title === title)!
function generate(title: string, inputs: Record<string, string> = {}, side?: Side, companion = '') {
  const p = preset(title)
  return buildPreset(p, side ?? presetSides(p)[0], inputs, companion)
}
function candles(prices: number[]): Bar[] {
  return prices.map((close, i) => ({
    time: 1700000000 + 86400 * i,
    open: close,
    close,
    high: close + 0.5,
    low: close - 0.5,
    volume: 100 + i,
  }))
}
function signal(name: string, bars: Bar[], inputs: Record<string, string> = {}) {
  return [...study(generate(name, inputs), bars, '1d').plots[0].values]
}
const hits = (readings: Float64Array) => [...readings].flatMap((n, i) => (n ? [i] : []))

describe('Named presets and compatible directional tests', () => {
  it('runs every offered variant on a local sample, with identical decisions on replay prefixes', () => {
    const sample = demoBars('SPY', '1d', 'regular').slice(-435)
    const index = new Set()
    for (const p of strategyPresets) {
      expect(index.has(p.title)).toBe(false)
      index.add(p.title)
      const entry = strategyPresetMap.find((t) => t.title === p.title)!
      expect(entry.kind).toBe(presetRole(p))
      for (const side of presetSides(p))
        for (const companion of ['', ...companions(p).map((c) => c.name)]) {
          const key = [p.title, side, companion].join(' ')
          const code = buildPreset(p, side, {}, companion)
          const result = study(code, sample, '1d')
          expect(result.alerts, key).toBeUndefined()
          const paired = entry.kind === 'Strategy' || !!companion
          if (paired) {
            expect(result.side, key).toBe(side.toLowerCase())
            expect(result.fixedShares, key).toBeUndefined()
            expect(result.enter!.some(Number.isFinite), key).toBe(true)
            expect(result.exit!.some(Number.isFinite), key).toBe(true)
          } else {
            expect(result.enter, key).toBeUndefined()
            expect(result.exit, key).toBeUndefined()
            expect(result.plots[0].name, key).toBe('scan')
            expect(result.plots[0].values.some(Number.isFinite), key).toBe(true)
          }
          for (const n of [1, 83, 320]) {
            const prefix = study(code, sample.slice(0, n), '1d')
            if (paired) {
              expect(prefix.enter, key).toEqual(result.enter!.slice(0, n))
              expect(prefix.exit, key).toEqual(result.exit!.slice(0, n))
            }
            for (const [i, p] of prefix.plots.entries())
              expect(p.values, key).toEqual(result.plots[i].values.slice(0, n))
          }
        }
    }
  })
  it('rejects unsupported directions, imaginary partners and unknown controls', () => {
    expect(() => generate('KeyRevLX', {}, 'Short')).toThrow(/available side/)
    expect(() => generate('InsideBarSE', {}, 'Short', 'KeyRevLX')).toThrow(/matching/)
    expect(() => generate('VoltyExpanCloseLX', {}, 'Long', 'GapUpLE')).toThrow(/matching/)
    expect(() => generate('MovAvgStrat', { volume: '20' })).toThrow(/Unknown/)
  })
  it.each([
    ['RSIStrat', 'length', '0'],
    ['RSIStrat', 'length', '251'],
    ['RSIStrat', 'length', '2.5'],
    ['RSIStrat', 'length', '1e5'],
    ['RSIStrat', 'length', ''],
    ['RSIStrat', 'price', 'SPY'],
    ['RSIStrat', 'oversold', '70'],
    ['RSIStrat', 'overbought', '101'],
    ['MACDStrat', 'fastLength', '26'],
    ['MovAvgStrat', 'reverse', '-1'],
    ['GoldenCrossBreakouts', 'method', 'AverageType.EVIL'],
    ['Donchian', 'exitBars', '40'],
    ['SimpleMeanReversion', 'exitLevel', '1'],
    ['SimpleMeanReversion', 'length', '26'],
    ['BollingerBandsSE', 'deviations', '0'],
    ['MomentumLE', 'priceScale', '0'],
    ['TrendFollowingStrat', 'entryPercent', '100'],
    ['ConsBarsUpLE', 'price', 'close; plot x=1'],
    ['KeyRevLX', 'priorHighs', '1;exit=yes'],
    ['ThreePeriodDivergence', 'required', '1.5'],
    ['ThreePeriodDivergence', 'middle', '20'],
    ['Stochastic', 'lowPrice', 'volume'],
    ['SwingThree', 'ticks', '1.1'],
    ['SwingThree', 'tickSize', '0'],
    ['ADXBreakoutsLE', 'adxLevel', '100'],
    ['VPNStrat', 'critical', '101'],
    ['Donchian', 'atrFactor', '-1'],
  ])('rejects invalid %s input %s=%s before changing a draft', (name, key, value) => {
    expect(() => generate(name, { [key]: value })).toThrow()
  })
})

describe('Crossing and next-open behavior', () => {
  it('uses an upward oversold recovery, a downward overbought return and only later opens', () => {
    const bars = candles([5, 4, 3, 4, 5, 4, 3])
    const code = generate('RSIStrat', { length: '2' })
    const r = simulate(bars, code, { ...initial, slip: 0 }, '1d')
    expect([...r.series.plots[0].values]).toEqual([NaN, NaN, 0, 50, 75, 37.5, 18.75])
    expect(hits(r.series.enter!)).toEqual([3])
    expect(hits(r.series.exit!)).toEqual([5])
    expect(r.trades).toHaveLength(1)
    expect(r.trades[0]).toMatchObject({ entry: 4, buy: 5, exit: 6, sell: 3 })
    expect(simulate(bars.slice(0, 4), code, initial).pending).toBe('Buy')
    const alternate = study(
      generate('RSIStrat', { length: '2', oversold: '10', overbought: '80' }),
      bars,
    )
    expect(hits(alternate.exit!)).toEqual([])
  })
  it('checks MACD histogram zero crossings and Golden Cross exits against the fast line', () => {
    const m = study(
      generate('MACDStrat', { fastLength: '2', slowLength: '3', signalLength: '2' }),
      candles([9, 8, 7, 6, 9, 11, 7, 6]),
    )
    expect(hits(m.enter!)).toEqual([4])
    expect(hits(m.exit!)).toEqual([6])
    const g = study(
      generate('GoldenCrossBreakouts', { fastLength: '2', slowLength: '3' }),
      candles([10, 8, 7, 8, 10, 11, 9, 8]),
    )
    expect(hits(g.enter!)).toEqual([4])
    expect(hits(g.exit!)).toEqual([6])
    expect(g.plots[0].values[6]).toBeGreaterThanOrEqual(g.plots[1].values[6])
  })
  it('switches moving average directions and uses the correct Bollinger boundary', () => {
    const bars = candles([10, 8, 9, 7])
    const trend = study(generate('MovAvgStrat', { length: '2' }), bars)
    const reversal = study(generate('MovAvgStrat', { length: '2', reverse: 'yes' }), bars)
    expect(hits(trend.enter!)).toEqual([2])
    expect(hits(trend.exit!)).toEqual([3])
    expect(reversal.enter).toEqual(trend.exit)
    expect(reversal.exit).toEqual(trend.enter)
    const params = { length: '2', deviations: '0.5' }
    expect(signal('BollingerBandsLE', bars, params)).toEqual([NaN, NaN, 1, 0])
    expect(signal('BollingerBandsSE', bars, params)).toEqual([NaN, NaN, 0, 1])
  })
  it('breaks the prior channel, opens the selected short side and covers at the following open', () => {
    const bars = candles([10, 11, 13, 12, 8, 10, 15, 14])
    const inputs = { entryBars: '2', exitBars: '1' }
    const result = simulate(bars, generate('Donchian', inputs, 'Short'), { ...initial, slip: 0 }, '1d')
    expect(result.series.plots[0].values[4]).toBe(11.5)
    expect(result.series.plots[1].values[5]).toBe(8.5)
    expect(result.trades[0]).toMatchObject({ entry: 5, sell: 10, exit: 6, buy: 15 })
    const long = study(generate('Donchian', inputs, 'Long'), bars)
    expect(hits(long.enter!)[0]).toBe(2)
    expect(hits(long.exit!)[0]).toBe(3)
  })
  it('does not fabricate volume or outcomes for a constant price series', () => {
    const bars = candles([10, 10, 10, 10, 10]).map((b) => ({ ...b, volume: 0 }))
    const vwma = study(generate('VWMABreakouts', { volumeLength: '2', trendLength: '2' }), bars)
    expect(vwma.plots[0].values.every(Number.isNaN)).toBe(true)
    expect(vwma.enter!.every(Number.isNaN)).toBe(true)
    const fixed = study(generate('SimpleMeanReversion', { length: '2', slowFactor: '2' }), bars)
    expect(fixed.plots[0].values.every(Number.isNaN)).toBe(true)
  })
  it('uses the prior range for the optional Donchian filter and permits exits even when the filter vetoes entry', () => {
    const bars = candles([10, 12, 12, 20, 13, 15])
    const opts = {
      entryBars: '2',
      exitBars: '1',
      atrLength: '2',
      atrFactor: '1',
      atrMethod: 'AverageType.SIMPLE',
    }
    const filtered = study(generate('Donchian', opts, 'Long'), bars)
    expect(filtered.enter![3]).toBe(1)
    expect(filtered.exit![4]).toBe(1)
    const veto = study(generate('Donchian', { ...opts, atrFactor: '0.5' }, 'Long'), bars)
    expect(veto.enter![3]).toBe(0)
    expect(veto.exit![4]).toBe(1)
    expect(
      study(generate('Donchian', { ...opts, atrFactor: '0', atrLength: '200' }, 'Long'), bars).enter![3],
    ).toBe(1)
  })
  it('takes the instrument increment explicitly for SwingThree and checks the prior EMA direction', () => {
    const bars = candles([10, 12, 16, 14])
    const opts = { emaLength: '2', smaLength: '2', ticks: '5', tickSize: '0.25' }
    const narrow = study(generate('SwingThree', opts), bars)
    expect(narrow.enter![2]).toBe(1)
    expect(narrow.exit![3]).toBe(1)
    const wide = study(generate('SwingThree', { ...opts, tickSize: '0.5' }), bars)
    expect(wide.enter![2]).toBe(0)
    const reversed = study(generate('SwingThree', opts), candles([13, 12, 16]))
    expect(reversed.enter![2]).toBe(0)
    const short = study(generate('SwingThree', opts, 'Short'), candles([16, 14, 10, 13]))
    expect(short.enter![2]).toBe(1)
    expect(short.exit![3]).toBe(1)
  })
})

describe('Standalone signals and observed levels', () => {
  it('requires strict gaps and consecutive comparisons, resetting at a tie', () => {
    const gaps = candles([10, 11, 13, 12, 9])
    expect(signal('GapUpLE', gaps)).toEqual([NaN, 0, 1, 0, 0])
    expect(signal('GapDownSE', gaps)).toEqual([NaN, 0, 0, 0, 1])
    const run = candles([10, 11, 12, 13, 14, 14, 13, 12, 11, 10])
    expect(signal('ConsBarsUpLE', run)).toEqual([NaN, NaN, NaN, NaN, 1, 0, 0, 0, 0, 0])
    expect(signal('ConsBarsDownSE', run)).toEqual([NaN, NaN, NaN, NaN, 0, 0, 0, 0, 0, 1])
    expect(simulate(run, generate('ConsBarsUpLE'), initial).trades).toHaveLength(0)
  })
  it('checks strict inside extremes, body direction and the four-bar confirmation', () => {
    const bars = candles([10, 12, 11, 12])
    Object.assign(bars[1], { low: 8, high: 14 })
    Object.assign(bars[2], { open: 10.75 })
    expect(signal('InsideBarLE', bars)[2]).toBe(1)
    expect(signal('InsideBarSE', bars)[2]).toBe(0)
    expect(signal('ThreeBarInsideBarLE', bars).at(-1)).toBe(1)
    bars[2].open = 11.4
    expect(signal('InsideBarSE', bars)[2]).toBe(1)
    bars[2].low = 8
    expect(signal('InsideBarSE', bars)[2]).toBe(0)
    expect(signal('ThreeBarInsideBarLE', bars).at(-1)).toBe(0)
  })
  it('adds a matching exit only when selected and uses directional orders without fixed sizing', () => {
    const bars = candles([10, 14, 13, 15])
    bars[2].high = 16
    const alone = generate('GapUpLE')
    const paired = generate('GapUpLE', { priorHighs: '1' }, 'Long', 'KeyRevLX')
    expect(study(alone, bars).enter).toBeUndefined()
    const result = simulate(bars, paired, initial)
    expect(result.series.enter).toEqual(study(alone, bars).plots[0].values)
    expect(result.series.exit).toEqual(
      study(generate('KeyRevLX', { priorHighs: '1' }), bars).plots[0].values,
    )
    expect(result.trades[0]).toMatchObject({ entry: 2, exit: 3 })
    const opposite = study(
      generate('GapDownSE', { exitBars: '1' }, 'Short', 'Donchian · short exit'),
      bars,
    )
    expect(opposite.side).toBe('short')
    expect(opposite.fixedShares).toBeUndefined()
  })
  it('requires a completed rising momentum setup and inspects actual touches and gaps without any fill', () => {
    const code = generate('MomentumLE', { length: '1', priceScale: '100' })
    for (const [price, hit] of [
      [13, NaN],
      [13.4, 13.51],
      [16, 16],
    ]) {
      const r = simulate(candles([10, 11, 13, price]), code, initial)
      expect(r.series.plots[0].values.at(-1)).toBe(Number(Number.isFinite(hit)))
      expect(r.series.plots[1].values.at(-1)).toBeCloseTo(13.51)
      expect(r.series.plots[2].values.at(-1)).toEqual(hit)
      expect(r.trades).toHaveLength(0)
    }
    const down = generate('VoltyExpanCloseLX', { length: '1', atrCount: '1' })
    expect(study(down, candles([10, 11, 10])).plots[0].values.at(-1)).toBe(0)
    expect(study(down, candles([10, 11, 8])).plots[2].values.at(-1)).toBe(8)
  })
  it('checks the previous bullish run and withholds daily signals on intraday bars', () => {
    const bars = candles([10, 11, 12, 13, 14, 16])
    for (const b of bars) b.open -= 0.25
    const code = generate('FourDayBreakoutLE', { length: '2', runLength: '4' })
    expect(study(code, bars, '1d').plots[0].values.at(-1)).toBe(1)
    expect(study(code, bars, '5m').plots[0].values.every(Number.isNaN)).toBe(true)
    bars[3].open = bars[3].close
    expect(study(code, bars, '1d').plots[0].values.at(-1)).toBe(0)
  })
})
