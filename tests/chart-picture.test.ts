import { describe, expect, it } from 'vitest'
import { chartRange, pictureShapes } from '../src/charts/picture.ts'
import type { Drawing } from '../src/charts/settings.ts'

const bars = Array.from({ length: 6 }, (_, i) => ({
  open: 1,
  high: 2,
  low: 1,
  close: 2,
  time: 1 + i,
  volume: 100,
}))
describe('chart image boundaries', () => {
  it('omits empty margins and partial centers at both edges', () => {
    expect(chartRange(bars, { from: 1.2, to: 4.98 })).toEqual({
      first: bars[2],
      last: bars[4],
      count: 3,
    })
    expect(chartRange(bars, { from: -10, to: 100 })).toEqual(chartRange(bars, null))
    expect(chartRange(bars, { from: 4, to: 4 })).toEqual({ first: bars[4], last: bars[4], count: 1 })
  })
  it('does not invent data when the window contains no bars', () => {
    expect(chartRange([], null)).toBeNull()
    for (const range of [
      { from: 0.5, to: 0.7 },
      { from: 10, to: 12 },
      { from: -10, to: -1 },
      { from: NaN, to: 1 },
    ]) {
      expect(chartRange(bars, range)).toBeNull()
    }
  })
  it('strips all text from drawings and excludes notes and hidden marks without mutating the chart', () => {
    const from = { price: 2, time: 2 },
      to = { price: 4, time: 4 }
    const input: Drawing[] = [
      { type: 'note', from, to, label: 'Personal notes' },
      { type: 'price', price: 3, label: 'Secret label' },
      { type: 'price', price: 4, hidden: true },
      { type: 'trend', from, to, label: 'Private text' },
    ]
    expect(pictureShapes(input)).toEqual([
      { type: 'price', price: 3 },
      { type: 'trend', from, to },
    ])
    expect(input[1].label).toBe('Secret label')
  })
})
