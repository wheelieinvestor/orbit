import { describe, expect, it } from 'vitest'
import { defaultAppearance, readAppearance } from '../src/charts/appearance.ts'
import { heikinAshi } from '../src/charts/chartModes.ts'
import { readStyle, stylePatch } from '../src/charts/chartSets.ts'
import { extremes, fitRange, includeRange } from '../src/charts/priceAxis.ts'
import { replayBars, replayReducer } from '../src/charts/replay.ts'
import { defaults } from '../src/charts/settings.ts'

const bars = [
  { time: 60, open: 100, high: 110, low: 92, close: 100, volume: 10 },
  { time: 120, open: 100, high: 105, low: 95, close: 102, volume: 50 },
  { time: 180, open: 102, high: 110, low: 96, close: 98, volume: 50 },
  { time: 240, open: 98, high: 200, low: 80, close: 101, volume: 20 },
]
const custom = {
  ...defaultAppearance,
  scale: 'percent',
  fitStudies: false,
  fitLevels: true,
  fitHighLow: true,
  inverted: true,
  bubbles: 'visible',
  percentBubbles: true,
  wicks: false,
  matchVolume: true,
  lineWidth: 4,
  colors: { cursor: '#f01234' },
}
describe('price-axis and appearance controls', () => {
  it('fits only plotted values and respects visible, flat, tied, partial and empty windows', () => {
    expect(extremes(bars, false)).toEqual({
      high: { time: 240, price: 200 },
      low: { time: 240, price: 80 },
    })
    expect(extremes(bars, true)).toEqual({
      high: { time: 120, price: 102 },
      low: { time: 180, price: 98 },
    })
    expect(extremes(bars, false, -5, 2.99)).toEqual({
      high: { time: 60, price: 110 },
      low: { time: 60, price: 92 },
    })
    expect(extremes(bars, false, 0.1, 2.9)).toEqual({
      high: { time: 180, price: 110 },
      low: { time: 120, price: 95 },
    })
    expect(extremes(bars, true, 1, 1)).toEqual({
      high: { time: 120, price: 102 },
      low: { time: 120, price: 102 },
    })
    expect(extremes(bars, false, 0.1, 0.9)).toBeNull()
    expect(extremes(bars, false, 5, 8)).toBeNull()
    expect(extremes([], true)).toBeNull()
    expect(extremes([{ ...bars[0], high: Infinity }], false)).toBeNull()
    expect(extremes([{ ...bars[0], high: 1 }], false)).toBeNull()
  })
  it('uses calculated Heikin Ashi bounds only for the displayed prices without touching source bars', () => {
    const gap = [bars[0], { ...bars[1], open: 70, close: 68, high: 71, low: 65 }]
    expect(extremes(heikinAshi(gap), false, 1, 1)?.high.price).toBe(100.25)
    expect(extremes(gap, false, 1, 1)?.high.price).toBe(71)
    expect(gap[1].high).toBe(71)
  })
  it('never includes future prices in loaded extremes, including a rewind after the high', () => {
    const state = replayReducer(null, { type: 'start', scope: 'x', bars })!
    const range = (count: number) =>
      fitRange(extremes(replayBars(replayReducer(state, { type: 'seek', count })!), false), [])
    expect(range(4)).toEqual({ minValue: 80, maxValue: 200 })
    expect(range(3)).toEqual({ minValue: 92, maxValue: 110 })
    expect(range(1)).toEqual({ minValue: 92, maxValue: 110 })
  })
  it('fits optional levels alongside existing margins, and leaves an empty price pane empty', () => {
    const visible = { priceRange: { minValue: 90, maxValue: 110 }, margins: { above: 15, below: 6 } }
    const extra = fitRange(extremes(bars, false), [
      { price: 500 },
      { price: 0 },
      { price: NaN },
      { price: -1 },
    ])
    expect(includeRange(visible, extra)).toEqual({
      ...visible,
      priceRange: { minValue: 80, maxValue: 500 },
    })
    expect(visible.priceRange).toEqual({ minValue: 90, maxValue: 110 })
    expect(includeRange(visible, fitRange(null, [{ price: 5 }]))?.priceRange).toEqual({
      minValue: 5,
      maxValue: 110,
    })
    expect(includeRange(null, extra)).toBeNull()
    expect(includeRange(visible, fitRange(null, []))).toBe(visible)
  })
  it('preserves defaults for legacy panes and accepts only well-typed values on hydration', () => {
    expect(readAppearance({ scale: 'linear', hollow: false })).toEqual(defaultAppearance)
    expect(
      readAppearance({
        fitHighLow: 1,
        fitStudies: 'false',
        fitLevels: [],
        inverted: 'true',
        bubbles: 'left',
        percentBubbles: 12,
        wicks: 0,
        matchVolume: 'true',
        lineWidth: 5,
        colors: { cursor: 'not-a-color' },
      }),
    ).toEqual(defaultAppearance)
    expect(readAppearance(custom)).toEqual(custom)
    for (const lineWidth of [1, 2, 3, 4]) expect(readAppearance({ lineWidth }).lineWidth).toBe(lineWidth)
    expect(readAppearance({ lineWidth: '4' }).lineWidth).toBe(2)
  })
  it('round-trips a named style independently from manual limits, account overlays or study settings', () => {
    const copy = readStyle(
      JSON.parse(
        JSON.stringify({
          chart: {
            ...defaults,
            appearance: { ...custom, private: 1 },
            bounds: { from: 40, to: 80 },
            lines: [{ price: 2 }],
          },
          withStudies: false,
        }),
      ),
    )!
    expect(stylePatch(copy)).toEqual({ appearance: custom, span: undefined, style: 'candles' })
    expect(readStyle({ chart: { style: 'area' }, withStudies: true })?.chart.appearance).toEqual(
      defaultAppearance,
    )
  })
})
