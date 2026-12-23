import { describe, expect, it } from 'vitest'
import {
  colorInput,
  defaultAppearance,
  displayColors,
  priceMargins,
  readAppearance,
  rightEdge,
  slots,
  toggles,
} from '../src/charts/appearance.ts'
import { chartColors } from '../src/charts/palette.ts'
import { defaults, readSettings } from '../src/charts/settings.ts'

describe('Per-chart appearance', () => {
  it.each([false, true])(
    'preserves existing colors and spacing for untouched panes (classic %s)',
    (classic) => {
      expect(displayColors(classic, defaultAppearance)).toBe(chartColors(classic))
      expect(readSettings({ volume: false, sma: true })).toEqual({
        ...defaults,
        volume: false,
        sma: true,
      })
      expect(priceMargins(defaultAppearance, true, true)).toEqual({ top: 0.12, bottom: 0.22 })
      expect(priceMargins(defaultAppearance, false, false)).toEqual({ top: 0.1, bottom: 0.08 })
      expect(rightEdge(100, defaultAppearance.expansion)).toBe(102.5)
      for (const slot of slots) expect(colorInput(chartColors(classic)[slot])).toMatch(/^#[\da-f]{6}$/i)
    },
  )
  it('allows independent candle colors, grid and gradient overrides without altering the theme', () => {
    const changes = {
      colors: { up: '#EE4400', volumeDown: '#0cf234', grid: '#113355', blue: '#00aa55' },
      scale: 'log',
      background: 'black',
      crosshair: 'ohlc',
      hollow: true,
      legend: false,
      upperMargin: 15,
      lowerMargin: 30,
      expansion: 25,
    }
    const prefs = readSettings({ appearance: changes, style: 'area', smaPeriod: 100 })
    const palette = displayColors(true, prefs.appearance)
    expect(prefs).toMatchObject({
      style: 'area',
      smaPeriod: 100,
      appearance: { ...changes, colors: { ...changes.colors, up: '#ee4400' } },
    })
    expect(palette).toMatchObject({
      up: '#ee4400',
      background: '#000000',
      volumeDown: '#0cf234',
      grid: '#113355',
      areaTop: '#00aa5555',
      areaBottom: '#00aa5505',
    })
    expect(chartColors(true).up).toBe('#36dc51')
    expect(readSettings(JSON.parse(JSON.stringify(prefs)))).toEqual(prefs)
    expect(displayColors(false, prefs.appearance).down).toBe(chartColors(false).down)
    expect(displayColors(true, defaultAppearance).down).toBe('#ff5959')
  })
  it('accepts exact display toggles and discards extraneous fields or malformed styles', () => {
    const flags = Object.fromEntries(toggles.map((name) => [name, !defaultAppearance[name]]))
    expect(readAppearance(flags)).toMatchObject(flags)
    for (const bad of [
      0,
      -3,
      NaN,
      null,
      [],
      false,
      'navy',
      {
        priceAxis: 0,
        legend: 'false',
        ohlc: null,
        hollow: 1,
        expansion: 1001,
        upperMargin: -1,
        lowerMargin: 0.5,
        scale: 'inverted',
        background: 'url(example)',
        colors: {
          up: '#abc',
          down: 'rgba(3,4,5,0)',
          volumeDown: '#abcdef00',
          grid: 'red',
          line: 'anything',
        },
        related: 'ignored',
      },
    ]) {
      expect(readAppearance(bad)).toEqual(defaultAppearance)
    }
    expect(
      readAppearance({ colors: { up: '#123456', macd: '#880099' }, unrelated: 'ignored' }).colors,
    ).toEqual({ up: '#123456' })
  })
  it('keeps a usable price pane and reserves enough room for visible volume', () => {
    for (const value of [0, 5, 10, 17, 30]) {
      const prefs = readAppearance({ upperMargin: value, lowerMargin: value })
      expect(priceMargins(prefs, false, false)).toEqual({ top: value / 100, bottom: value / 100 })
      const margin = priceMargins(prefs, true, true)
      expect(margin.top + margin.bottom).toBeLessThan(1)
      expect(margin.bottom).toBeGreaterThanOrEqual(0.2)
    }
  })
  it('keeps data visible while zooming or replaying with a large expansion area', () => {
    expect(rightEdge(100, 0)).toBe(99.5)
    expect(rightEdge(100, 30)).toBe(129.5)
    for (const span of [3, 8, 10, 24, 120]) {
      const end = rightEdge(100, 30, span)
      expect(end - span).toBeLessThanOrEqual(98.5)
      expect(end).toBeLessThanOrEqual(129.5)
    }
  })
})
