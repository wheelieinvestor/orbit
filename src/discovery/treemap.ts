import { groupOf, type Row } from './market.ts'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}
export type Sizing = 'move' | 'volume' | 'equal'
type Weighted<T> = { value: T; weight: number }
type Tile<T> = { value: T; box: Box }

// Pack each strip against the shorter side. Stop when another tile would
// increase the worst aspect ratio. The final tile absorbs rounding error.
export function pack<T>(items: Weighted<T>[], bounds: Box): Tile<T>[] {
  const usable = items
    .filter((i) => i.weight > 0 && Number.isFinite(i.weight))
    .sort((a, b) => b.weight - a.weight)
  let { x, y, width, height } = bounds
  if (!usable.length || width <= 0 || height <= 0) return []
  const total = usable.reduce((sum, item) => sum + item.weight, 0)
  const scale = (width * height) / total
  const result: Tile<T>[] = []
  let i = 0
  while (i < usable.length && width > 0 && height > 0) {
    const vertical = width >= height
    const side = vertical ? height : width
    const largest = usable[i].weight * scale
    let worst = Infinity
    let area = 0
    let j = i
    while (j < usable.length) {
      const smallest = usable[j].weight * scale
      const next = area + smallest
      const ratio = Math.max(
        (side * side * largest) / (next * next),
        (next * next) / (side * side * smallest),
      )
      if (ratio > worst) break
      worst = ratio
      area = next
      j++
    }
    const thickness = j === usable.length ? (vertical ? width : height) : area / side
    let at = 0
    for (; i < j; i++) {
      const item = usable[i]
      const length = i === j - 1 ? side - at : (item.weight * scale) / thickness
      result.push({
        value: item.value,
        box: vertical
          ? { x, y: y + at, width: thickness, height: length }
          : { x: x + at, y, width: length, height: thickness },
      })
      at += length
    }
    if (vertical) {
      x += thickness
      width -= thickness
    } else {
      y += thickness
      height -= thickness
    }
  }
  return result
}

export const sizes: Record<Sizing, string> = {
  move: 'Day move',
  volume: 'Volume',
  equal: 'Equal tiles',
}
export const sizeNotes: Record<Sizing, string> = {
  move: 'Area uses 1 + absolute day change in percentage points, capped at 6 points. Only symbols with a known previous close are included.',
  volume:
    'Area uses square root of reported share volume. Instruments with unavailable or zero volume are excluded.',
  equal: 'Each symbol has equal weight inside its group.',
}
export function weight(row: Row, mode: Sizing) {
  if (mode === 'equal') return 1
  if (mode === 'move') return row.pct === null ? 0 : 1 + Math.min(Math.abs(row.pct), 6)
  return row.volume === null || row.volume <= 0 ? 0 : Math.sqrt(row.volume)
}
export function tileColor(pct: number | null) {
  if (pct === null || !Number.isFinite(pct)) return 'var(--dc-map-missing)'
  if (!pct) return 'var(--dc-map-flat)'
  // Resolve the ramp in CSS so tiles and legend both follow a live skin change.
  const intensity = Math.pow(Math.min(1, Math.abs(pct) / 3), 0.63) * 100
  const hue = pct > 0 ? 'var(--dc-map-up)' : 'var(--dc-map-down)'
  return `color-mix(in srgb, var(--dc-map-base), ${hue} ${intensity.toFixed(2)}%)`
}

export function mapLayout(
  rows: Row[],
  width: number,
  height: number,
  mode: Sizing,
  grouped: boolean,
  resolve: (symbol: string) => string = groupOf,
) {
  const groups = new Map<string, Weighted<Row>[]>()
  const source = [...rows].sort((a, b) => a.symbol.localeCompare(b.symbol))
  for (const row of source) {
    const value = weight(row, mode)
    if (!Number.isFinite(value) || value <= 0) continue
    const group = grouped ? resolve(row.symbol) : 'All covered'
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push({ value: row, weight: value })
  }
  const arranged = Array.from(groups, ([name, members]) => ({
    value: { name, members },
    weight: members.reduce((n, x) => n + x.weight, 0),
  }))
  const boxes = pack(arranged, { x: 0, y: 0, width, height })
  return boxes.map(({ value: { name, members }, box }) => {
    const showTitle = grouped && box.width > 55 && box.height > 53
    const header = showTitle ? 21 : 0
    const tiles = pack(members, { x: 0, y: header, width: box.width, height: box.height - header })
    return { name, box, showTitle, tiles }
  })
}
