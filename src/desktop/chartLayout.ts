import type { Layout, Workspace } from '../lib/store.ts'

export const chartCounts: Record<Layout, number> = {
  Single: 1,
  'Side by side': 2,
  Stacked: 2,
  Triple: 3,
  'Three stacked': 3,
  'Four charts': 4,
}
export type Axis = 'x' | 'y'
export type Arrangement = 'rows' | 'across' | 'left' | 'top' | 'matrix'
export type Orientation = 'fit' | Arrangement
export const availableShapes = (count: number): Orientation[] =>
  count === 1
    ? ['fit']
    : count === 2
      ? ['fit', 'rows', 'across']
      : count === 3
        ? ['fit', 'rows', 'across', 'left', 'top']
        : ['fit', 'rows', 'across', 'left', 'top', 'matrix']
export const shapeNames: Record<Orientation, string> = {
  fit: 'Auto fit',
  rows: 'Rows',
  across: 'Columns',
  left: 'Main left',
  top: 'Main above',
  matrix: '2 × 2',
}
export type Band = 'x3' | 'x4' | 'y3' | 'y4'
export interface PaneSetup {
  orientation: Orientation
  bands: Partial<Record<Band, number[]>>
  summary?: number
}
export function readPaneSetup(data: unknown, count: number): PaneSetup {
  const setup: PaneSetup = { orientation: 'fit', bands: {} }
  if (!data || typeof data !== 'object') return setup
  const row = data as Partial<PaneSetup>
  setup.orientation = availableShapes(count).find((k) => k === row.orientation) ?? 'fit'
  if (
    typeof row.summary === 'number' &&
    Number.isFinite(row.summary) &&
    row.summary >= 12 &&
    row.summary <= 62
  )
    setup.summary = row.summary
  for (const key of ['x3', 'x4', 'y3', 'y4'] as const) {
    const n = Number(key[1])
    const values = row.bands?.[key]
    if (
      n <= count &&
      Array.isArray(values) &&
      values.length === n &&
      values.every((v) => typeof v === 'number' && v >= 1 && v <= 100) &&
      Math.abs(values.reduce((sum, v) => sum + v, 0) - 100) < 0.01
    )
      setup.bands[key] = values.slice()
  }
  return setup
}

export interface Box {
  left: number
  top: number
  width: number
  height: number
}
export interface Seam extends Box {
  axis: Axis
  band: Axis | Band
  index: number
  value: number
  min: number
  max: number
  label: string
  segments: number[]
  range: number
}
export interface ChartPlan {
  shape: Arrangement | 'solo'
  width: number
  height: number
  panes: Box[]
  dividers: Seam[]
}
export const gap = 7
const naturalWidth = 274
const naturalHeight = 173
const minHeight = 129
const fixed: Record<Layout, Arrangement> = {
  Single: 'rows',
  Stacked: 'rows',
  'Side by side': 'across',
  'Three stacked': 'rows',
  Triple: 'left',
  'Four charts': 'matrix',
}
const extent = (n: number, axis: Axis) =>
  n * (axis === 'x' ? naturalWidth : naturalHeight) + (n - 1) * gap
const rounded = (n: number) => Math.round(n * 1000) / 1000
export function shapeFor(
  layout: Layout,
  choice: Orientation,
  width: number,
  height: number,
): Arrangement {
  const n = chartCounts[layout]
  if (choice !== 'fit' && availableShapes(n).includes(choice)) return choice
  if (width < extent(2, 'x')) return 'rows'
  // In a single row of space, scroll horizontally instead of pushing the
  // lead chart's time axis and lower studies below the visible grid.
  if (height < extent(2, 'y')) return 'across'
  if (height < Math.min(360, extent(n, 'y')) && width >= extent(n, 'x')) return 'across'
  // On a short laptop, give one chart the full height and stack the other two
  // beside it. Return to the user's stacked arrangement when there is room.
  if (layout === 'Three stacked' && height < extent(3, 'y')) return 'left'
  if (layout === 'Triple' && height > width * 1.25) return 'top'
  return fixed[layout]
}

// Water-fill the remaining tracks after protecting a minimum for the smallest.
// Never rewrite the user's preferred weights when the surrounding rails move.
function allocate(weights: number[], space: number, floor: number) {
  const sizes = weights.map(() => 0)
  let free = space,
    ids = weights.map((_, i) => i)
  while (ids.length) {
    const weight = ids.reduce((s, i) => s + weights[i], 0)
    const small = ids.filter((i) => (free * weights[i]) / weight < floor)
    if (!small.length) {
      for (const i of ids) sizes[i] = (free * weights[i]) / weight
      break
    }
    for (const i of small) {
      sizes[i] = floor
      free -= floor
    }
    ids = ids.filter((i) => !small.includes(i))
  }
  return sizes
}

export function planCharts(
  layout: Layout,
  setup: PaneSetup,
  sizes: Workspace['sizes'],
  bounds: { width: number; height: number },
  expanded = false,
): ChartPlan {
  const n = expanded ? 1 : chartCounts[layout]
  const panes: Box[] = [],
    dividers: Seam[] = []
  const shape = n === 1 ? 'solo' : shapeFor(layout, setup.orientation, bounds.width, bounds.height)
  const xCount =
    shape === 'across' ? n : shape === 'matrix' || shape === 'left' ? 2 : shape === 'top' ? n - 1 : 1
  const yCount =
    shape === 'rows' ? n : shape === 'matrix' || shape === 'top' ? 2 : shape === 'left' ? n - 1 : 1
  const width = Math.max(bounds.width, xCount === 1 ? 0 : extent(xCount, 'x'))
  const height = Math.max(
    bounds.height,
    shape === 'across' && setup.orientation === 'fit' ? minHeight : extent(yCount, 'y'),
  )
  const frame = { left: 0, top: 0, width, height }
  function divide(box: Box, axis: Axis, num: number) {
    const x = axis === 'x'
    const band: Axis | Band = num === 2 ? axis : ((axis + num) as Band)
    const preferred =
      band === 'x' || band === 'y'
        ? [sizes[band], 100 - sizes[band]]
        : (setup.bands[band] ?? Array(num).fill(100 / num))
    const floor = x ? 248 : minHeight
    const segments = allocate(preferred, (x ? box.width : box.height) - (num - 1) * gap, floor)
    let pos = 0
    return segments.map((value, index) => {
      const child = x
        ? { ...box, left: box.left + pos, width: value }
        : { ...box, top: box.top + pos, height: value }
      pos += value
      if (index < num - 1) {
        const range = value + segments[index + 1]
        const min = Math.max(num === 2 ? 30 : 12, Math.ceil((floor / range) * 100))
        dividers.push({
          ...box,
          ...(x ? { left: box.left + pos, width: gap } : { top: box.top + pos, height: gap }),
          axis,
          band,
          index,
          range,
          segments,
          value: rounded((100 * value) / range),
          min,
          max: 100 - min,
          label:
            (x ? 'Chart width' : 'Chart height') +
            (num > 2 ? ' ' + (index + 1) + '–' + (index + 2) : ''),
        })
        pos += gap
      }
      return child
    })
  }
  if (shape === 'solo') panes.push(frame)
  else if (shape === 'across' || shape === 'rows')
    panes.push(...divide(frame, shape === 'across' ? 'x' : 'y', n))
  else if (shape === 'matrix') {
    const [left, right] = divide(frame, 'x', 2)
    const [a, b] = divide(frame, 'y', 2)
    panes.push(
      { ...a, width: left.width },
      { ...a, left: right.left, width: right.width },
      { ...b, width: left.width },
      { ...b, left: right.left, width: right.width },
    )
  } else {
    const [lead, rest] = divide(frame, shape === 'left' ? 'x' : 'y', 2)
    panes.push(lead, ...divide(rest, shape === 'left' ? 'y' : 'x', n - 1))
  }
  return { shape, width, height, panes, dividers }
}

export function resizeBand(seam: Seam, percent: number): number[] {
  const { segments, index, range, min, max } = seam
  const values = segments.slice()
  const share = Math.max(min, Math.min(max, Number.isFinite(percent) ? percent : 50))
  values[index] = (range * share) / 100
  values[index + 1] = range - values[index]
  const total = values.reduce((sum, n) => sum + n, 0)
  return values.map((n) => rounded((100 * n) / total))
}
