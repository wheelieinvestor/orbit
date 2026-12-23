import type { StudyCloud, StudyMarker } from './studyDisplay.ts'

export type Scale = (v: number) => number
const round = (n: number) => Number(n.toFixed(4))
const xy = (x: number, y: number) => round(x) + ' ' + round(y)

// Split trapezoids at the linear interpolation of a crossover. A gap always
// breaks the cloud. Adjacent points with a shared color form one closed area.
export function cloudPaths(cloud: StudyCloud, start: number, scale: Scale) {
  const { first, second } = cloud
  const paths = ['', '']
  let side = -1
  let top: string[] = [],
    bottom: string[] = []
  function finish() {
    if (top.length > 1) paths[side] += 'M' + top.join('L') + 'L' + bottom.reverse().join('L') + 'Z'
    side = -1
    top = []
    bottom = []
  }
  function point(x: number, a: number, b: number) {
    top.push(xy(x, scale(a)))
    bottom.push(xy(x, scale(b)))
  }
  for (let i = start; i < first.length; i++) {
    const a = first[i],
      b = second[i]
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      finish()
      continue
    }
    const x = i - start + 0.5
    const next = a > b ? 1 : 0
    if (side >= 0 && next !== side) {
      const diff = first[i - 1] - second[i - 1]
      const fraction = diff / (diff - (a - b))
      const middle = first[i - 1] + (a - first[i - 1]) * fraction
      point(x - 1 + fraction, middle, middle)
      finish()
      point(x - 1 + fraction, middle, middle)
    }
    side = next
    point(x, a, b)
  }
  finish()
  return { above: paths[1], below: paths[0] }
}
export interface StudyEvent {
  index: number
  marker: StudyMarker
}
export function eventsByBar(markers: StudyMarker[], start: number, end: number) {
  const byBar = new Map<number, StudyEvent[]>()
  for (let i = start; i < end; i++) {
    for (const marker of markers) {
      if (!Number.isFinite(marker.visible[i]) || !marker.visible[i]) continue
      if (
        marker.kind === 'bubble' &&
        (!Number.isFinite(marker.price[i]) || !Number.isFinite(marker.up[i]))
      )
        continue
      const entries = byBar.get(i) ?? []
      entries.push({ index: i, marker })
      byBar.set(i, entries)
    }
  }
  return byBar
}

export function eventJump(bars: number[], current: number, direction: -1 | 1) {
  if (!bars.length) return current
  if (direction > 0) return bars.find((index) => index > current) ?? bars[0]
  for (let j = bars.length - 1; j >= 0; j--) if (bars[j] < current) return bars[j]
  return bars[bars.length - 1]
}

// Dense runs retain their event data and keyboard navigation. Thin captions
// to fit the current pane, favoring the focused bar, then more recent bars.
export function captionLayout(
  events: Map<number, StudyEvent[]>,
  focus: number,
  first: number,
  n: number,
  width: number,
) {
  const selected: { index: number; marker: StudyMarker; center: number; width: number; text: string }[] =
    []
  if (!events.size) return selected
  const ids = Array.from(events.keys()).reverse()
  if (events.has(focus)) ids.unshift(focus)
  for (const index of ids) {
    if (selected.length >= 12) break
    const center = ((index - first + 0.5) / n) * width
    if (selected.some((c) => Math.abs(center - c.center) < c.width / 2 + 12)) continue
    for (const { marker } of events.get(index)!) {
      const text = marker.text(index)
      if (!text) continue
      const w = Math.min(
        width,
        144,
        Math.max(30, Math.max(...text.split('\n').map((s) => s.length)) * 6.7 + 15),
      )
      const x = Math.max(w / 2, Math.min(width - w / 2, center))
      if (selected.some((c) => Math.abs(x - c.center) < (w + c.width) / 2 + 4)) continue
      selected.push({ index, marker, center: x, width: w, text })
      break
    }
  }
  return selected
}
