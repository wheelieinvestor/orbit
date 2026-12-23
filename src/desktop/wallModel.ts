import type { Interval, Session } from '../../shared/model.ts'
import { intervals, isSymbol, supportsExtended } from '../../shared/symbols.ts'
import { groups, panelSymbol, type Pane, type Workspace } from '../lib/store.ts'

export const maxRows = 4,
  maxColumns = 8,
  maxTiles = maxColumns * maxRows
export type Wall = { columns: number; rows: number; tiles: Pane[]; widths: number[]; heights: number[] }
export type WallLibrary = { active: Wall; saved: { name: string; config: Wall }[] }
export type WallFeed = { key: string; symbol: string; interval: Interval; session: Session }
const count = (v: unknown, max: number, fallback: number) =>
  Number.isInteger(v) && Number(v) > 0 && Number(v) <= max ? Number(v) : fallback
const size = (n: number) => Array.from({ length: n }, () => 1)
function weights(v: unknown, n: number) {
  if (!Array.isArray(v) || v.length !== n || v.some((k) => !Number.isFinite(k) || k < 0.2 || k > 10))
    return size(n)
  return v.slice()
}
export function wallConfig(data: unknown): Wall {
  const d = data as Partial<Wall> | null
  const columns = count(d?.columns, maxColumns, 3),
    rows = count(d?.rows, maxRows, 2)
  const tiles = Array.from({ length: maxTiles }, (_, i): Pane => {
    const tile = Array.isArray(d?.tiles) ? d.tiles[i] : undefined
    return {
      pinned: isSymbol(tile?.pinned) ? tile.pinned : null,
      group: groups.find((id) => id === tile?.group) ?? 0,
      session: tile?.session === 'extended' ? 'extended' : 'regular',
      interval: intervals.find((id) => id === tile?.interval) ?? '1d',
    }
  })
  return {
    columns,
    rows,
    tiles,
    widths: weights(d?.widths, columns),
    heights: weights(d?.heights, rows),
  }
}
export function fillWall(w: Wall, symbols: string[]) {
  const unique = [...new Set(symbols.filter(isSymbol))]
  if (!unique.length) return w
  return {
    ...w,
    tiles: w.tiles.map((t, i) =>
      i < w.columns * w.rows && unique[i] ? { ...t, pinned: unique[i] } : t,
    ),
  }
}
export function readWall(raw: unknown, initial: string[]): WallLibrary {
  const d = raw as Partial<WallLibrary> | null
  const active = d?.active ? wallConfig(d.active) : fillWall(wallConfig(null), initial)
  const saved: WallLibrary['saved'] = []
  if (Array.isArray(d?.saved)) {
    for (const item of d.saved.slice(0, 12)) {
      if (
        typeof item?.name !== 'string' ||
        !item.name.trim() ||
        item.name.length > 32 ||
        !item.config ||
        typeof item.config !== 'object' ||
        saved.some((s) => s.name.toLowerCase() === item.name.toLowerCase())
      )
        continue
      saved.push({ name: item.name, config: wallConfig(item.config) })
    }
  }
  return { active, saved }
}
export function wallFeed(w: Workspace, pane: Pane): WallFeed {
  const symbol = panelSymbol(w, pane)
  const session = supportsExtended(symbol, pane.interval) ? pane.session : 'regular'
  return { symbol, interval: pane.interval, session, key: [symbol, pane.interval, session].join('|') }
}
export function uniqueFeeds(feeds: WallFeed[]) {
  return [...new Map(feeds.map((f) => [f.key, f])).values()]
}
export function splitPair(input: number[], index: number, percent: number) {
  if (!Number.isFinite(percent) || index < 0 || index + 1 >= input.length) return input
  const ratio = Math.min(0.8, Math.max(0.2, percent / 100))
  const total = input[index] + input[index + 1]
  const next = input.slice()
  next[index] = Math.max(0.2, Math.min(total - 0.2, total * ratio))
  next[index + 1] = Math.max(0.2, total - next[index])
  return next
}
export function dimensions(available: number, weights: number[], min: number, resizable = true) {
  const gutter = 6,
    total = weights.reduce((a, b) => a + b, 0)
  // Keep a little adjustable space even when the minimum sizes need scrolling.
  // Otherwise the keyboard value changes but the separator never moves.
  const adjustable = resizable && weights.length > 1 ? 56 * weights.length : 0
  const remaining = Math.max(
    adjustable,
    available - gutter * (weights.length - 1) - min * weights.length,
  )
  const sizes = weights.map((v) => min + (remaining * v) / total)
  const starts = sizes.map((_, i) => sizes.slice(0, i).reduce((sum, v) => sum + v + gutter, 0))
  return { sizes, starts, total: starts.at(-1)! + sizes.at(-1)!, gutter }
}
