import type { PrintWindow } from './bars.ts'

export const counterModes = ['Detailed', 'Count up', 'Count down', 'Off'] as const
export interface CounterSettings {
  mode: (typeof counterModes)[number]
  location: 'Top' | 'Bottom'
}
export function readCounter(value: unknown): CounterSettings {
  const raw = value && typeof value === 'object' ? value : {}
  return {
    mode: ('mode' in raw && counterModes.find((mode) => mode === raw.mode)) || 'Detailed',
    location: 'location' in raw && raw.location === 'Top' ? 'Top' : 'Bottom',
  }
}

// The cursor, retained buffer length and table filters have no bearing on this
// count. A closed bar resets the readout without manufacturing an empty candle.
export function tickCounter({ settings, bars, denied, overflow }: PrintWindow) {
  const last = bars.at(-1)
  if (settings.kind !== 'ticks' || !last || denied || overflow) return null
  const up = last.complete ? 0 : last.trades
  return {
    id: last.complete ? last.id + 1 : last.id,
    up,
    down: settings.target - up,
    time: last.last,
  }
}

export function printTiming(time: number, now: number) {
  if (time > now + 1000) return 'Future print'
  if (now - time > 30_000) return 'Over 30s old'
  return ''
}
