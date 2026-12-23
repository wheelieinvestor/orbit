import { it, expect } from 'vitest'
import { volumeSlice, filledRange, hitBox } from '../src/charts/equivolume.ts'
const bars = [1, 6, 2, 1].map((volume, index) => ({
  time: 10 + index,
  open: [102, 103, 98, 97][index],
  close: [100, 101, 99, 99][index],
  high: 105,
  low: 95,
  volume,
}))
it('allocates proportional, gapless boxes by volume with exact hit boundaries and prior close direction', () => {
  const slice = volumeSlice(bars, 4, 0)!
  expect(slice).toMatchObject({ low: 95, high: 105, volume: 10, weighted: true })
  expect(slice.boxes.map((x) => [x.start, x.end, x.direction])).toEqual([
    [0, 0.1, 'flat'],
    [0.1, 0.7, 'up'],
    [0.7, 0.9, 'down'],
    [0.9, 1, 'flat'],
  ])
  expect(hitBox(slice, 0.099)?.index).toBe(0)
  expect(hitBox(slice, 0.1)?.index).toBe(1)
  expect(hitBox(slice, 0.6999)?.index).toBe(1)
  expect(hitBox(slice, 0.7)?.index).toBe(2)
  expect(hitBox(slice, 0.99)?.index).toBe(3)
  expect(hitBox(slice, 1)).toBeUndefined()
  expect(hitBox(slice, -0.1)).toBeUndefined()
})
it('fills below an up close, above a down close or entirely when closing lines are hidden', () => {
  const { boxes } = volumeSlice(bars, 4, 0)!
  expect(filledRange(boxes[1], true)).toEqual({ high: 101, low: 95 })
  expect(filledRange(boxes[2], true)).toEqual({ high: 105, low: 99 })
  expect(filledRange(boxes[3], true)).toBeNull()
  expect(filledRange(boxes[3], false)).toEqual({ high: 105, low: 95 })
})
it('uses the prior loaded close outside the visible window and clamps offsets without exposing absent replay bars', () => {
  const slice = volumeSlice(bars, 2, 1)!
  expect(slice.boxes.map((x) => x.direction)).toEqual(['up', 'down'])
  expect(slice.volume).toBe(8)
  expect(volumeSlice(bars.slice(0, 2), 100, 8)).toMatchObject({ volume: 7, first: 0, last: 1 })
  expect(volumeSlice([], 3, 0)).toBeNull()
})
it('labels incomplete volume as unweighted and preserves zero print width without fabricating volume', () => {
  const missing = volumeSlice([{ ...bars[0], volume: null }, bars[1]], 2, 0)!
  expect(missing).toMatchObject({ volume: null, weighted: false })
  expect(missing.boxes[0].end).toBe(0.5)
  const zero = volumeSlice([{ ...bars[0], volume: 0 }, bars[1]], 2, 0)!
  expect(zero.boxes[0].end).toBe(0)
  expect(hitBox(zero, 0)?.index).toBe(1)
  expect(volumeSlice([{ ...bars[0], volume: 0 }], 1, 0)).toMatchObject({ weighted: false, volume: 0 })
})
