import { describe, expect, it } from 'vitest'
import {
  buildFlow,
  profileAt,
  sizeOf,
  delta,
  imbalance,
  type FlowOptions,
} from '../src/desktop/depthFlow.ts'
import { DepthCapture, frameCap, maxDepthAge, printCap } from '../src/desktop/depthCapture.ts'
import { replayFrames, type Frame } from '../src/desktop/depthModel.ts'
import { priceAt, quote } from '../src/desktop/depthPaint.ts'
import { sampleTape } from '../src/tools/replay.ts'
import type { Depth, Print } from '../shared/stream.ts'

const options: FlowOptions = { window: 120, levels: 10, scope: 'visible', floor: 0 }
function frame(at: number, bid = 100, qty = 20): Frame {
  return {
    at,
    bids: [
      [bid, qty],
      [bid - 1, 40],
    ],
    asks: [
      [bid + 1, 10],
      [bid + 2, 50],
    ],
  }
}
const sale = (time: number, price: number, size: number) => ({ time, price, size })
const raw = (at: number, price = 100): Depth => {
  const { bids, asks } = frame(at, price)
  return { type: 'depth', symbol: 'XYZ', at, time: at, levels: { bids, asks } }
}
const print = (time: number, sequence = String(time)): Print => ({
  ...sale(time, 101, 12),
  sequence,
  exchange: 'TEST',
  tick: 'down',
  symbol: 'XYZ',
  type: 'print',
})

describe('synchronized flow', () => {
  it('suppresses direction when a best-price move ties a print timestamp', () => {
    const flow = buildFlow(
      {
        frames: [frame(1000), frame(1000, 102), frame(1100, 102)],
        trades: [sale(1000, 101, 7), sale(1001, 101, 6)],
      },
      { ...options, live: true },
    )!
    expect(flow.samples[0].bar).toEqual({ buy: 0, sell: 6, unknown: 7, count: 2 })
  })
  it('closes columns without lookahead and classifies against raw books, not later sampled prices', () => {
    const flow = buildFlow(
      {
        frames: [frame(1000), frame(1100, 103), frame(2000, 112)],
        trades: [
          sale(999, 101, 1),
          sale(1005, 101, 10),
          sale(1080, 101, 2),
          sale(1100, 103, 5),
          sale(1825, 104, 3),
          sale(2001, 113, 50),
        ],
      },
      { ...options, live: true },
    )!
    expect(flow.samples).toHaveLength(2)
    expect(flow.samples[0].bar).toEqual({ buy: 12, sell: 5, unknown: 0, count: 3 })
    expect(flow.samples[0].dots.get(101)).toMatchObject({ buy: 12, count: 2 })
    expect(flow.samples[1].bar).toMatchObject({ buy: 3, count: 1 })
    expect(delta(flow.samples[1].cumulative)).toBe(10)
    expect(flow.pending).toBe(1)
    expect(profileAt(flow, 0).rows.get(104)?.volume.count).toBe(0)
    expect(profileAt(flow, 1).rows.get(104)?.volume.count).toBe(1)
  })
  it('keeps ambiguous, locked, stale and packet-only prints out of the signed estimate', () => {
    const locked = frame(2000)
    locked.asks[0][0] = 100
    const flow = buildFlow(
      {
        frames: [frame(1000), locked, { ...frame(3000), packetTime: true }, frame(4000), frame(8000)],
        trades: [
          sale(1050, 100.5, 2),
          sale(2000, 100, 3),
          sale(3010, 101, 4),
          sale(6001, 101, 5),
          sale(8000, 100, 8),
        ],
      },
      options,
    )!
    expect(flow.samples.at(-1)?.cumulative).toEqual({ buy: 0, sell: 8, unknown: 14, count: 5 })
    expect(flow.samples[3].dots.get(101)?.unknown).toBe(4)
    expect(flow.samples[4].bar.count).toBe(2)
    expect(sizeOf(flow.samples[4].bar)).toBe(13)
  })
  it('keeps separate visible and captured counts across zoom, size filters, off-axis trades and manual reset', () => {
    const history = {
      frames: [frame(1000), frame(2000), frame(3000)],
      trades: [sale(1000, 100, 10), sale(2000, 101, 15), sale(3000, 128, 30)],
    }
    const visible = buildFlow(history, { ...options, window: 2, floor: 16 })!
    expect(visible.samples[1].visible.count).toBe(2)
    expect(visible.samples[1].capture.count).toBe(3)
    expect(visible.samples[1].cumulative.buy).toBe(45)
    expect(visible.samples.map((s) => s.dots.size)).toEqual([0, 0])
    expect(profileAt(visible, 1).rows.get(128)?.volume.buy).toBe(30)
    const full = buildFlow(history, { ...options, window: 2, scope: 'capture' })!
    expect(delta(full.samples[1].cumulative)).toBe(35)
    expect(profileAt(full, 0).rows.get(100)?.volume.sell).toBe(10)
    const reset = buildFlow(history, { ...options, scope: 'capture', reset: 2000 })!
    expect(reset.samples.map((s) => s.cumulative.count)).toEqual([0, 0, 1])
    expect(reset.samples[2].capture.count).toBe(3)
    expect(profileAt(reset, 2).rows.get(101)?.volume.count).toBe(0)
    expect(profileAt(reset, 2).rows.get(128)?.volume.buy).toBe(30)
    expect(
      buildFlow({ ...history, frames: [frame(1000)] }, { ...options, reset: 2000 })?.reset,
    ).toBeUndefined()
  })
  it('counts same-side size changes between observations and resets signed size at best-price moves and gaps', () => {
    const changed = frame(1050, 100, 9)
    changed.asks[1][1] = 64
    const moved = frame(1120, 101, 4)
    const gap = frame(1160, 101, 4)
    gap.bids.pop()
    const history = {
      frames: [frame(1000), changed, frame(1060, 100, 11), moved, gap, frame(1300, 101, 6)],
      trades: [],
    }
    const flow = buildFlow(history, options)!
    expect(profileAt(flow, 1).rows.get(100)?.bids).toEqual({ net: 11, count: 1 })
    expect(profileAt(flow, 1).rows.get(102)?.asks).toEqual({ net: -14, count: 1 })
    expect(profileAt(flow, 2).rows.get(100)?.bids).toEqual({ net: 9, count: 2 })
    expect(profileAt(flow, 3).rows.get(100)?.bids).toEqual({ net: null, count: 3 })
    expect(profileAt(flow, 5).rows.get(100)?.bids).toEqual({ net: null, count: 3 })
    expect(profileAt(flow, 5).rows.get(101)?.bids).toEqual({ net: -2, count: 1 })
    const coalesced = buildFlow(history, { ...options, live: true })!
    expect(profileAt(coalesced, 1).rows.get(100)?.bids.count).toBe(3)
    const manual = buildFlow(history, { ...options, reset: 1050 })!
    expect(profileAt(manual, 2).rows.get(100)?.bids).toEqual({ net: -2, count: 1 })
  })
  it('keeps the replay capture through the revealed tick only and preserves five-place FX labels', () => {
    const ticks = sampleTape('EUR', 1.1, 0.00001, 1, 1000).ticks.slice(0, 301)
    const flow = buildFlow(replayFrames(ticks), { ...options, window: 30 })!
    const last = flow.samples[29]
    expect(last.capture.count).toBe(301)
    expect(last.visible.count).toBe(30)
    expect(last.bar.count).toBe(1)
    expect(sizeOf(last.bar)).toBe(ticks[300].trade![1])
    expect(quote(1.09321)).toBe('1.09321')
    const display = { floor: 0, dots: 1, volume: true, cvd: 'net' as const, brightness: 1 }
    expect(priceAt(500, 450, display, flow)).toBeUndefined()
    expect(priceAt(500, 120, display, flow)).toBeGreaterThan(flow.chart.lo)
    expect(imbalance(frame(900), 0)).toBe(0)
    expect(imbalance(frame(900), 2)).toBe(0)
    expect(imbalance(frame(900), 1)).toBeCloseTo((40 - 35) / 75)
  })
})

describe('Aries depth capture', () => {
  it('uses distinct streamed executions beyond the 250-print renderer and accepts delayed prints and same-burst books', () => {
    const c = new DepthCapture('XYZ')
    const time = 100000
    c.receive(
      [
        raw(time),
        ...Array.from({ length: 650 }, (_, i) => print(time + i)),
        print(time + 520),
        raw(time + 650),
      ],
      time + 650,
    )
    c.receive(
      [
        print(time + 1, 'late'),
        print(time + 520),
        raw(time + 300, 150),
        { ...raw(time + 700), symbol: 'ZZZ' },
      ],
      time + 700,
    )
    const flow = buildFlow(c.get(), { ...options, live: true })!
    expect(flow.chart.columns).toHaveLength(2)
    expect(flow.samples[1].capture).toEqual({ count: 651, buy: 651 * 12, sell: 0, unknown: 0 })
    expect(c.get().trades[2].sequence).toBe('late')
    expect(c.get().frames.at(-1)?.bids[0][0]).toBe(100)
  })
  it('clears stale or invalid data and does not bridge volume across a hidden gap, day change or future stamp', () => {
    const c = new DepthCapture('XYZ')
    const dayEnd = Date.UTC(2026, 11, 18, 4, 59, 59)
    c.receive([raw(dayEnd), print(dayEnd)], dayEnd)
    c.receive([raw(dayEnd + 1000)], dayEnd + 1000)
    expect(c.get().frames).toHaveLength(1)
    expect(c.get().trades).toHaveLength(0)
    c.receive([raw(dayEnd + 40000), print(dayEnd + 40000)], dayEnd + 40000)
    expect(c.get().frames).toHaveLength(1)
    c.expire(dayEnd + 40000 + maxDepthAge + 1)
    expect(c.get()).toMatchObject({ frames: [], trades: [], fault: 'stale' })
    c.receive([raw(dayEnd + 80000)], dayEnd + 71000)
    expect(c.get()).toMatchObject({ frames: [], trades: [], fault: 'future' })
    c.receive([raw(dayEnd + 71000)], dayEnd + 71000)
    expect(c.get().frames).toHaveLength(1)
    c.receive([{ ...raw(dayEnd + 72000), levels: { bids: [[100, 1]], asks: [] } }], dayEnd + 72000)
    expect(c.get().frames).toHaveLength(0)
  })
  it('preserves the latest book when print access stops and starts a fresh capture when it returns', () => {
    const c = new DepthCapture('XYZ')
    c.receive([raw(900), print(900), raw(1000)], 1000)
    c.receive([{ type: 'issue', symbol: 'XYZ', feed: 'prints' }], 1050)
    expect(c.get()).toMatchObject({ trades: [], printsBlocked: true })
    expect(c.get().frames).toHaveLength(1)
    c.receive([raw(1100), print(1100), print(1100)], 1100)
    expect(c.get().printsBlocked).toBe(false)
    expect(c.get().trades).toHaveLength(1)
    c.receive([{ type: 'issue', symbol: 'XYZ', feed: 'depth' }], 1120)
    expect(c.get()).toMatchObject({ frames: [], trades: [] })
    c.receive([raw(1200), print(1200)], 1200)
    c.clear()
    expect(c.get()).toMatchObject({ frames: [], trades: [], trimmed: false })
  })
  it('bounds raw snapshots, prints and sequence memory and marks discarded observations', () => {
    const c = new DepthCapture('XYZ')
    c.receive(
      Array.from({ length: frameCap + 1 }, (_, i) => raw(1000 + i)),
      6000,
    )
    expect(c.get().frames).toHaveLength(frameCap)
    expect(c.get().trimmed).toBe(true)
    c.clear()
    c.receive([raw(5000)], 5000)
    for (let i = 0; i < printCap / 1024; i++)
      c.receive(
        Array.from({ length: 1024 }, (_, j) => print(5000, String(i * 1024 + j))),
        5000,
      )
    c.receive([print(5001, 'last')], 5001)
    expect(c.get().trades).toHaveLength(printCap)
    expect(c.get().trimmed).toBe(true)
    expect(c.get().trades.at(-1)?.sequence).toBe('last')
  })
})
