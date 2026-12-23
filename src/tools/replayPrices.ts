import { prices, type Tape } from './replay.ts'

export const priceTypes = ['Last', 'Bid', 'Ask', 'Mark', 'Spread'] as const
export type PriceType = (typeof priceTypes)[number]
export type ReplayProduct = 'forex' | 'futures'

export const volumeAvailable = (product: ReplayProduct, type: PriceType) =>
  product === 'futures' || type === 'Last'

// Keep a half tick in Mark and small realized amounts on one-unit FX fills.
export function replayNumber(value: number) {
  const rounded = Number(value.toFixed(10))
  return String(rounded || (value === 0 ? 0 : Number(value.toPrecision(8))))
}

export function replayPrices(tape: Tape, cursor: number, type: PriceType, frames: number) {
  // Take a bounded observed prefix before computing *any* range, scale or data
  // label. A missing print leaves a gap and never borrows either book side.
  if (
    !Number.isInteger(cursor) ||
    cursor < 0 ||
    cursor >= tape.ticks.length ||
    !Number.isInteger(frames) ||
    frames < 1 ||
    frames > 480
  )
    return []
  const first = Math.max(0, cursor - frames + 1)
  return tape.ticks.slice(first, cursor + 1).map((tick, i) => {
    const { bid, ask } = prices(tick)
    const last = tick.trade?.[0] ?? null
    const value = type === 'Bid' ? bid : type === 'Ask' ? ask : type === 'Mark' ? (bid + ask) / 2 : last
    return { index: first + i, time: tick.time, bid, ask, value, volume: tick.trade?.[1] ?? null }
  })
}

export function replayScale(rows: ReturnType<typeof replayPrices>, type: PriceType) {
  const values: number[] = []
  let maxVolume = 0
  for (const row of rows) {
    if (type === 'Spread') values.push(row.bid, row.ask)
    if (row.value !== null) values.push(row.value)
    if (row.volume !== null) maxVolume = Math.max(maxVolume, row.volume)
  }
  return {
    high: values.length ? Math.max(...values) : null,
    low: values.length ? Math.min(...values) : null,
    maxVolume,
  }
}
