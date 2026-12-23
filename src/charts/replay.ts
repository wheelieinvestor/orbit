import type { Bar } from '../../shared/model.ts'

export const speeds = [0.25, 0.5, 1, 2, 4, 8, 16] as const
type Speed = (typeof speeds)[number]
export interface Replay {
  scope: string
  snapshot: readonly Readonly<Bar>[]
  count: number
  running: boolean
  speed: Speed
  loop: { from: number; to: number } | null
}

export type ReplayAction =
  | { type: 'start'; scope: string; bars: readonly Bar[] }
  | { type: 'close' | 'pause' | 'toggle' }
  | { type: 'seek'; count: number }
  | { type: 'step'; by: -10 | -1 | 1 | 10 }
  | { type: 'loop'; from: number; to: number }
  | { type: 'unloop' }
  | { type: 'speed'; speed: Speed }
  | { type: 'tick'; snapshot: Replay['snapshot'] }

// The cursor is the count of visible bars. The chart and every study receive
// only this prefix, even when the snapshot itself is still present in memory.
export function replayBars(state: Replay): Bar[] {
  return state.snapshot.slice(0, state.count)
}

export function replayReducer(state: Replay | null, action: ReplayAction): Replay | null {
  if (action.type === 'close') return null
  if (action.type === 'start') {
    if (action.bars.length < 2) return null
    const snapshot = Object.freeze(action.bars.map((bar) => Object.freeze({ ...bar })))
    return {
      scope: action.scope,
      snapshot,
      count: Math.max(1, Math.floor(snapshot.length * 0.6)),
      running: false,
      speed: 1,
      loop: null,
    }
  }
  if (!state) return null
  const end = state.snapshot.length
  switch (action.type) {
    case 'pause':
      return { ...state, running: false }
    case 'loop':
      if (
        !Number.isInteger(action.from) ||
        !Number.isInteger(action.to) ||
        action.from < 1 ||
        action.to > end ||
        action.from >= action.to
      )
        return state
      return { ...state, loop: { from: action.from, to: action.to }, count: action.from, running: false }
    case 'unloop':
      return { ...state, loop: null, running: false }
    case 'toggle':
      return {
        ...state,
        count:
          !state.running && state.count === (state.loop?.to ?? end)
            ? (state.loop?.from ?? 1)
            : state.count,
        running: !state.running,
      }
    case 'speed':
      return speeds.includes(action.speed) ? { ...state, speed: action.speed } : state
    case 'tick': {
      if (!state.running || action.snapshot !== state.snapshot) return state
      if (state.loop)
        return { ...state, count: state.count >= state.loop.to ? state.loop.from : state.count + 1 }
      const count = Math.min(state.count + 1, end)
      return { ...state, count, running: count < end }
    }
    case 'step':
    case 'seek': {
      const next = action.type === 'step' ? state.count + action.by : action.count
      if (!Number.isFinite(next)) return state
      return {
        ...state,
        count: Math.min(state.loop?.to ?? end, Math.max(state.loop?.from ?? 1, Math.round(next))),
        running: false,
      }
    }
  }
}
