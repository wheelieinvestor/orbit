import { describe, expect, it } from 'vitest'
import {
  advance,
  flatten,
  fresh,
  parseTape,
  sampleTape,
  stage,
  type Tape,
  type Instruction,
} from '../src/tools/replay.ts'
const order: Instruction = {
  side: 1,
  qty: 2,
  kind: 'Market',
  limit: 100,
  stop: 102,
  trail: 2,
  targetTicks: 0,
  riskTicks: 0,
}
const tape: Tape = {
  label: 'Example',
  multiplier: 50,
  step: 1,
  ticks: [100, 104, 102, 97].map((p, i) => ({
    time: 1760000000000 + i * 1000,
    venue: 'SIM',
    bids: [[p, 5]],
    asks: [[p + 1, 3]],
    trade: null,
  })),
}
describe('isolated replay', () => {
  it('honors a stop-limit trigger across a gap without an early fill', () => {
    let s = stage(fresh(), tape, { ...order, kind: 'Stop limit', limit: 103 })
    s = advance(s, tape)
    expect(s.pending?.triggered).toBe(true)
    expect(s.qty).toBe(0)
    s = advance(s, tape)
    expect(s.basis).toBe(103)
    expect(s.qty).toBe(2)
    expect(advance(advance(s, tape), tape).cursor).toBe(3)
  })
  it('cancels the linked exit even when the market reverses', () => {
    let s = stage(fresh(), tape, { ...order, targetTicks: 3, riskTicks: 2 })
    expect(stage(s, tape, order).fills.length).toBe(1)
    for (let i = 0; i < 3; i++) s = advance(s, tape)
    expect(s.realized).toBe(300)
    expect(s.bracket).toBeNull()
    expect(s.qty).toBe(0)
    expect(s.fills).toHaveLength(2)
  })
  it('handles short cover, stop gaps and reversals with the instrument multiplier', () => {
    let s = stage(fresh(), tape, { ...order, side: -1, riskTicks: 2, targetTicks: 5 })
    s = advance(s, tape)
    expect(s.realized).toBe(-500)
    const buy = stage(fresh(), tape, order)
    const sell = stage(advance(buy, tape), tape, { ...order, side: -1, qty: 3 })
    expect([sell.qty, sell.basis, sell.realized]).toEqual([-1, 104, 300])
    expect(flatten(advance(sell, tape), tape).realized).toBe(350)
  })
  it('ratchets a trailing sell and rejects invalid sizes, ticks and prices', () => {
    const trailing = stage(stage(fresh(), tape, order), tape, { ...order, side: -1, kind: 'Trailing' })
    const moved = advance(trailing, tape)
    expect(moved.pending?.stop).toBe(102)
    expect(advance(moved, tape).realized).toBe(100)
    for (const bad of [
      { qty: 0 },
      { qty: Infinity },
      { qty: 100001 },
      { qty: -1 },
      { kind: 'Limit' as const, limit: 23.1 },
      { targetTicks: 1, riskTicks: 120 },
    ]) {
      expect(stage(fresh(), tape, { ...order, ...bad }).fills).toHaveLength(0)
    }
  })
  it('rejects bad depth, times and invalid imports', () => {
    expect(parseTape(JSON.stringify(tape))).toEqual(tape)
    expect(
      parseTape(JSON.stringify(sampleTape('EURUSD', 1.12, 0.00001, 1, 1760000000000))).ticks,
    ).toHaveLength(480)
    for (const bad of [
      { bids: [[500, 1]] },
      { asks: [] },
      { trade: [-1, 0] },
      { time: 0 },
      {
        asks: [
          [101, 1],
          [100, 3],
        ],
      },
    ]) {
      expect(() =>
        parseTape(JSON.stringify({ ...tape, ticks: [tape.ticks[0], { ...tape.ticks[1], ...bad }] })),
      ).toThrow()
    }
  })
})
