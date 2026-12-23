import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import { replayBars, replayReducer, type Replay } from '../src/charts/replay.ts'
import { movingAverage, sessionVWAP } from '../src/charts/studies.ts'

const scope = 'NVDA|5m|regular'
const bars: Bar[] = Array.from({ length: 10 }, (_, i) => ({
  time: 1797523200 + i * 300,
  open: i + 1,
  high: i + 1,
  low: i + 1,
  close: i + 1,
  volume: 100,
}))
function begin(data = bars): Replay {
  return replayReducer(null, { type: 'start', scope, bars: data })!
}

describe('Historical chart replay', () => {
  it('requires at least two bars and begins paused with a detached, immutable snapshot', () => {
    expect(replayReducer(null, { type: 'start', scope, bars: bars.slice(0, 1) })).toBeNull()
    const data = bars.map((b) => ({ ...b }))
    const state = begin(data)
    expect(state).toMatchObject({ scope, count: 6, speed: 1, running: false })
    data[1].close = 400
    data.pop()
    expect(state.snapshot[1].close).toBe(2)
    expect(state.snapshot).toHaveLength(10)
    expect(Object.isFrozen(state.snapshot)).toBe(true)
    expect(Object.isFrozen(state.snapshot[0])).toBe(true)
  })
  it('exposes the prefix only and never computes study values at future timestamps', () => {
    const state = begin()
    const prefix = replayBars(state)
    expect(prefix).toEqual(bars.slice(0, 6))
    expect([...movingAverage(prefix, 2, 'ema').keys()].at(-1)).toEqual(bars[5].time)
    expect([...sessionVWAP(prefix).values()].at(-1)).toEqual(3.5)
    const earlier = replayBars(replayReducer(state, { type: 'seek', count: 2 })!)
    expect(earlier).toEqual(bars.slice(0, 2))
    expect(movingAverage(earlier, 3, 'sma').size).toBe(0)
    expect(sessionVWAP(earlier).has(bars[2].time)).toBe(false)
  })
  it('pauses when seeking and stepping and clamps the cursor to the available history', () => {
    const play = replayReducer(begin(), { type: 'toggle' })!
    const seek = replayReducer(play, { type: 'seek', count: -3 })!
    expect(seek).toMatchObject({ count: 1, running: false })
    expect(replayReducer(seek, { type: 'step', by: -1 })?.count).toBe(1)
    expect(replayReducer(play, { type: 'step', by: 1 })).toMatchObject({ count: 7, running: false })
    expect(replayReducer(play, { type: 'seek', count: NaN })).toBe(play)
    expect(replayReducer(play, { type: 'seek', count: 1000 })?.count).toBe(10)
  })
  it('stops at the end, restarts explicitly and discards ticks after closing or changing snapshots', () => {
    const state = begin(bars.slice(0, 2))
    const play = replayReducer(state, { type: 'toggle' })!
    const fast = replayReducer(play, { type: 'speed', speed: 8 })!
    expect(fast.speed).toBe(8)
    const tick = { type: 'tick', snapshot: state.snapshot } as const
    const ended = replayReducer(fast, tick)!
    expect(ended).toMatchObject({ count: 2, running: false })
    expect(replayReducer(ended, tick)).toBe(ended)
    expect(replayReducer(ended, { type: 'toggle' })).toMatchObject({ count: 1, running: true })
    const paused = replayReducer(play, { type: 'pause' })!
    expect(replayReducer(paused, tick)).toBe(paused)
    expect(replayReducer(replayReducer(play, { type: 'close' }), tick)).toBeNull()
    const other = replayReducer(begin(), { type: 'toggle' })!
    expect(replayReducer(other, tick)).toBe(other)
  })
})
