import { intervals } from '../../shared/symbols.ts'
import type { Pane } from '../lib/store.ts'

export type Bounds = { left: number; top: number; width: number; height: number }
export const gadgets = [
  'Time & Sales',
  'Level II',
  'Market Depth',
  'Market events',
  'FX Currency Map',
  'FX Currency Map · sidebar',
  'Financing Rates',
  'Portfolio Digest',
] as const
export type GadgetName = (typeof gadgets)[number]
export type Slot = 0 | 1 | 2 | 3 | GadgetName
export type WindowRecord = {
  slot: Slot
  bounds: Bounds
  pane?: Omit<Pane, 'pinned'> & { pinned?: string | null }
}

export function windowName(slot: Slot) {
  return typeof slot === 'string' ? slot : slot === 3 ? 'Order gadget' : 'Chart ' + (slot + 1)
}

function validBox(box: Bounds) {
  const coordinate = (v: number) => Number.isInteger(v) && Math.abs(v) <= 131072
  return (
    coordinate(box.left) &&
    coordinate(box.top) &&
    coordinate(box.width) &&
    coordinate(box.height) &&
    box.width > 0 &&
    box.height > 0
  )
}

// Use the same whitelist in both directions. No ticker, title, ticket state,
// page reference or other desk data may travel in a saved layout.
export function readLayout(raw: unknown): WindowRecord[] {
  if (!Array.isArray(raw) || raw.length > gadgets.length + 4) return []
  const result: WindowRecord[] = []
  for (const row of raw) {
    if (!row || !row.bounds || !validBox(row.bounds)) return []
    const { slot, pane } = row
    if (
      (![0, 1, 2, 3].includes(slot) && !gadgets.includes(slot)) ||
      result.some((entry) => entry.slot === slot)
    )
      return []
    const { left, top, width, height } = row.bounds
    const entry: WindowRecord = { slot, bounds: { left, top, width, height } }
    if (typeof slot === 'number' && slot < 3) {
      if (
        !pane ||
        ![0, 1, 2].includes(pane.group) ||
        !intervals.includes(pane.interval) ||
        !['regular', 'extended'].includes(pane.session)
      )
        return []
      const { group, interval, session } = pane
      entry.pane = { group, interval, session }
    }
    result.push(entry)
  }
  return result
}

export function displayBounds(view: Window): Bounds {
  const screen = view.screen as Screen & { availLeft?: number; availTop?: number }
  return {
    left: Math.round(screen.availLeft ?? 0),
    top: Math.round(screen.availTop ?? 0),
    width: Math.round(screen.availWidth || view.innerWidth),
    height: Math.round(screen.availHeight || view.innerHeight),
  }
}

export function overlaps(a: Bounds, b: Bounds) {
  return (
    a.left < b.left + b.width &&
    a.top < b.top + b.height &&
    a.left + a.width > b.left &&
    a.top + a.height > b.top
  )
}

// Snap a missing display's windows back onto the current display. Keep
// negative coordinates when they belong to an available monitor.
export function fit(box: Bounds, display: Bounds, center = false): Bounds {
  const width = Math.min(Math.max(320, box.width), display.width)
  const height = Math.min(Math.max(240, box.height), display.height)
  const dx = display.width - width
  const dy = display.height - height
  const centered = center || !overlaps(box, display)
  return {
    left:
      display.left +
      (centered ? Math.floor(dx / 2) : Math.min(dx, Math.max(0, box.left - display.left))),
    top:
      display.top + (centered ? Math.floor(dy / 2) : Math.min(dy, Math.max(0, box.top - display.top))),
    width,
    height,
  }
}

export function arrange(display: Bounds, count: number, mode: 'Tile' | 'Cascade'): Bounds[] {
  const { width, height, left, top } = display
  if (count <= 0) return []
  if (mode === 'Cascade') {
    const step = Math.max(0, Math.min(32, Math.floor(Math.min(width - 420, height - 320) / count)))
    const offset = step * (count - 1)
    const w = Math.min(1180, width - offset)
    const h = Math.min(820, height - offset)
    return Array.from({ length: count }, (_, i) => ({
      left: left + Math.floor((width - w - offset) / 2) + i * step,
      top: top + Math.floor((height - h - offset) / 2) + i * step,
      width: w,
      height: h,
    }))
  }
  // Prefer a grid of roughly landscape panes. Expand an incomplete final row.
  const columns = Math.min(count, Math.max(1, Math.round(Math.sqrt((count * width) / (1.4 * height)))))
  const rows = Math.ceil(count / columns)
  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / columns)
    const col = i % columns
    const cells = Math.min(columns, count - row * columns)
    const x = Math.floor((width * col) / cells)
    const y = Math.floor((height * row) / rows)
    return {
      left: left + x,
      top: top + y,
      width: Math.floor((width * (col + 1)) / cells) - x,
      height: Math.floor((height * (row + 1)) / rows) - y,
    }
  })
}

export type ChildView = { page: Document; view: Window; close: () => void }

export function measure({ view, page }: ChildView): Bounds | null {
  try {
    if (view.closed || view.document !== page) return null
    const box = {
      left: Math.round(view.screenX),
      top: Math.round(view.screenY),
      width: Math.round(view.outerWidth),
      height: Math.round(view.outerHeight),
    }
    return validBox(box) ? box : null
  } catch {
    return null
  }
}

// Browser methods return void even when ignored. Re-read the outer frame
// after the window manager settles before reporting any success.
export function requestBounds(child: ChildView, box: Bounds) {
  const current = measure(child)
  if (!current) return
  try {
    if (current.width !== box.width || current.height !== box.height)
      child.view.resizeTo(box.width, box.height)
  } catch {
    // The browser may still allow a move when resize is unavailable.
  }
  try {
    if (measure(child)) child.view.moveTo(box.left, box.top)
  } catch {
    // Verify both dimensions and position even when a method is unavailable.
  }
}
export function matches(box: Bounds | null, target: Bounds) {
  return (
    !!box &&
    (['width', 'height', 'left', 'top'] as const).every((key) => Math.abs(box[key] - target[key]) <= 2)
  )
}
