import { describe, expect, it } from 'vitest'
import { chartColors } from '../src/charts/palette.ts'
import { barColor } from '../src/charts/macdPlot.ts'

// Relative luminance for the opaque sRGB chart labels and series.
function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('Chart color contrast', () => {
  it.each([false, true])('keeps text legible over the plot (classic %s)', (classic) => {
    const p = chartColors(classic)
    for (const color of [p.axis, p.up, p.down, p.ema, p.sma, p.vwap, p.macd.value, p.macd.signal]) {
      expect((luminance(color) + 0.05) / (luminance(p.background) + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps both volume colors and all four MACD states visible against charcoal', () => {
    const p = chartColors(true)
    const bars = [
      barColor(1, 0, p.macd),
      barColor(1, 2, p.macd),
      barColor(-1, 0, p.macd),
      barColor(-1, -2, p.macd),
    ]
    expect(new Set(bars).size).toBe(4)
    for (const color of [...bars, p.volumeUp, p.volumeDown]) {
      expect((luminance(color) + 0.05) / (luminance(p.background) + 0.05)).toBeGreaterThanOrEqual(3)
    }
  })
})
