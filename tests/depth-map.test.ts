import { it, expect } from 'vitest'
import {
  append,
  snapshot,
  viewOf,
  totals,
  replayFrames,
  historyLimit,
} from '../src/desktop/depthModel.ts'
import { sampleTape } from '../src/tools/replay.ts'
import type { Depth } from '../shared/stream.ts'
const data: Depth = {
  type: 'depth',
  symbol: 'QQQ',
  time: 1001,
  at: 1025,
  levels: {
    bids: [
      [10, 20],
      [9, 50],
    ],
    asks: [
      [11, 10],
      [12, 60],
    ],
  },
}
it('accepts two-sided books for only the active symbol and rejects crossed or misordered sides', () => {
  expect(snapshot(data, 'NVDA')).toBeUndefined()
  for (const levels of [
    undefined,
    { bids: [], asks: [[5, 1]] },
    { bids: [[6, 1]], asks: [[5, 1]] },
    {
      bids: [
        [4, 1],
        [4.5, 1],
      ],
      asks: [[5, 1]],
    },
    { bids: [[3, 100]], asks: [[6, NaN]] },
  ] as Depth['levels'][])
    expect(snapshot({ ...data, levels }, 'QQQ')).toBeUndefined()
  expect(snapshot({ ...data, time: null }, 'QQQ')!.at).toBe(1025)
  expect(totals(snapshot(data, 'QQQ')!)).toEqual({ bids: 70, asks: 70, ratio: 0.5 })
})
it('collapses bursts and skips late packets with a fixed rolling bound', () => {
  const one = snapshot(data, 'QQQ')!
  const next = append([one], { ...one, at: 1200 })
  expect(next.map((x) => x.at)).toEqual([1200])
  expect(append(next, one)).toBe(next)
  let all = next
  for (let i = 2; i <= 600; i++) all = append(all, { ...one, at: i * 1000 })
  expect(all).toHaveLength(historyLimit)
  expect(all.at(-1)?.at).toBe(600000)
})
it('assigns prints only to visible prior observations and filters by size and range', () => {
  const f = snapshot(data, 'QQQ')!
  const trade = { price: 10, time: 1090, size: 12 }
  const map = viewOf(
    {
      frames: [f, { ...f, at: 1300 }],
      trades: [
        trade,
        { ...trade, time: 1301 },
        { ...trade, time: 800 },
        { ...trade, size: 8 },
        { ...trade, price: 21 },
        { ...trade, time: 1300 },
      ],
    },
    45,
    1,
    10,
  )!
  expect(map.marks.map((m) => m.index)).toEqual([0, 1])
  expect(map.peak).toBe(20)
  expect(map.columns[0].asks).toHaveLength(1)
  expect(map.last.at).toBe(1300)
})
it('the demo replay window tracks actual frames and trade sizes', () => {
  const data = replayFrames(sampleTape('NVDA', 182, 0.01, 1, 2000).ticks)
  const view = viewOf(data, 120, 10, 0)!
  expect(view.columns).toHaveLength(120)
  expect(view.marks).toHaveLength(120)
  expect(viewOf(data, 60, 10, 181)?.marks).toEqual([])
  expect(viewOf({ frames: [], trades: [] }, 60, 10, 0)).toBeUndefined()
})
