import type { Bar } from '../../shared/model.ts'

export interface VolumeBox {
  index: number
  bar: Bar
  start: number
  end: number
  direction: 'up' | 'down' | 'flat'
}
export interface VolumeSlice {
  boxes: VolumeBox[]
  first: number
  last: number
  high: number
  low: number
  volume: number | null
  weighted: boolean
}

// The horizontal axis is cumulative volume, normalized to the visible slice.
// Keep zero-volume bars keyboard accessible without inventing any width.
export function volumeSlice(bars: Bar[], count: number, offset: number): VolumeSlice | null {
  if (!bars.length) return null
  const size = Number.isFinite(count)
    ? Math.max(1, Math.min(bars.length, Math.round(count)))
    : bars.length
  const back = Number.isFinite(offset)
    ? Math.max(0, Math.min(bars.length - size, Math.round(offset)))
    : 0
  const first = bars.length - size - back,
    last = bars.length - 1 - back
  let high = -Infinity,
    low = Infinity,
    total: number | null = 0
  for (let i = first; i <= last; i++) {
    const bar = bars[i]
    high = Math.max(high, bar.high)
    low = Math.min(low, bar.low)
    if (
      total !== null &&
      bar.volume !== null &&
      Number.isFinite(bar.volume) &&
      bar.volume >= 0 &&
      Number.isFinite(total + bar.volume)
    )
      total += bar.volume
    else total = null
  }
  const weighted = total !== null && total > 0
  const boxes: VolumeBox[] = []
  let cumulative = 0
  for (let i = first; i <= last; i++) {
    const bar = bars[i],
      prior = bars[i - 1]
    const direction =
      !prior || bar.close === prior.close ? 'flat' : bar.close > prior.close ? 'up' : 'down'
    const start = cumulative
    cumulative += weighted ? bar.volume! : 1
    const denominator = weighted ? total! : size
    boxes.push({ index: i, bar, start: start / denominator, end: cumulative / denominator, direction })
  }
  return { boxes, first, last, high, low, volume: total, weighted }
}

export function hitBox(slice: VolumeSlice, x: number) {
  if (!Number.isFinite(x) || x < 0 || x >= 1) return
  let left = 0,
    right = slice.boxes.length
  while (left < right) {
    const middle = (left + right) >>> 1
    if (slice.boxes[middle].end <= x) left = middle + 1
    else right = middle
  }
  return slice.boxes[left]
}

export function filledRange(box: VolumeBox, showClose: boolean) {
  const { bar, direction } = box
  if (!showClose) return { high: bar.high, low: bar.low }
  if (direction === 'flat') return null
  return direction === 'up' ? { high: bar.close, low: bar.low } : { high: bar.high, low: bar.close }
}
