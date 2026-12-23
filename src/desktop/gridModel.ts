import { intervals, isSymbol } from '../../shared/symbols.ts'
import { groupSymbol, groups, panelSymbol, type Link, type Pane, type Workspace } from '../lib/store.ts'

export const widgets = {
  chart: 'Chart',
  quote: 'Quote',
  watchlist: 'Watchlist',
  options: 'Option chain',
  ladder: 'Paper ladder',
  positions: 'Positions',
  orders: 'Orders',
} as const
export type Widget = keyof typeof widgets
export interface Cell extends Pane {
  kind: 'cell'
  id: number
  widget: Widget
  list: string | null
  phoneScale?: number
}
export type Direction = 'right' | 'below'
export type Grid = Cell | { kind: Direction; ratio: number; a: Grid; b: Grid }
export interface GridBook {
  layout: Grid
  saved: { name: string; layout: Grid }[]
}
export const maxCells = 8
export const maxSaved = 12
export const splitter = 7
export const clampSize = (value: number) =>
  Number.isFinite(value) ? Math.round(Math.max(15, Math.min(85, value))) : 50
function cell(id: number, widget: Widget, group: Link = 0, interval: Pane['interval'] = '5m'): Cell {
  return { kind: 'cell', id, widget, group, interval, session: 'regular', pinned: null, list: null }
}
export function templates(group: Link = 0): Record<string, Grid> {
  return {
    'Market view': {
      kind: 'right',
      ratio: 62,
      a: cell(1, 'chart', group),
      b: { kind: 'below', ratio: 40, a: cell(2, 'quote', group), b: cell(3, 'watchlist', group) },
    },
    'Chart & options': {
      kind: 'right',
      ratio: 48,
      a: cell(1, 'chart', group),
      b: cell(2, 'options', group),
    },
    'Paper trading': {
      kind: 'right',
      ratio: 65,
      a: { kind: 'below', ratio: 68, a: cell(1, 'chart', group, '1m'), b: cell(2, 'orders', group) },
      b: cell(3, 'ladder', group),
    },
    'Three symbols': {
      kind: 'right',
      ratio: 50,
      a: cell(1, 'chart', 0),
      b: { kind: 'below', ratio: 50, a: cell(2, 'chart', 1), b: cell(3, 'chart', 2) },
    },
    'Classic intervals': arrangeGrid(
      (['1m', '5m', '1d'] as const).map((interval, i) => cell(i + 1, 'chart', group, interval)),
      1,
    ),
    'Four intervals': arrangeGrid(
      (['1m', '5m', '1h', '1d'] as const).map((interval, i) => cell(i + 1, 'chart', group, interval)),
      2,
    ),
    'Six charts': arrangeGrid(
      (['1m', '5m', '15m', '1h', '1d', '1w'] as const).map((interval, i) =>
        cell(i + 1, 'chart', group, interval),
      ),
      3,
    ),
    'Compare groups': arrangeGrid(
      [0, 1, 2].flatMap((g, i) => [
        cell(2 * i + 1, 'chart', g as Link),
        cell(2 * i + 2, 'chart', g as Link, '1d'),
      ]),
      2,
    ),
    'Single cell': cell(1, 'chart', group),
  }
}
export const cells = (node: Grid): Cell[] =>
  node.kind === 'cell' ? [node] : [...cells(node.a), ...cells(node.b)]
export function editGrid(tree: Grid, path: string, update: (node: Grid) => Grid | null): Grid {
  function walk(node: Grid, index: number): Grid | null {
    if (index === path.length) return update(node)
    const side = path[index]
    if (node.kind === 'cell' || (side !== 'a' && side !== 'b')) return node
    const next = walk(node[side], index + 1)
    return next === node[side] ? node : next ? { ...node, [side]: next } : node[side === 'a' ? 'b' : 'a']
  }
  return walk(tree, 0) ?? tree
}
export function split(tree: Grid, path: string, dir: Direction) {
  const existing = new Set(cells(tree).map((c) => c.id))
  let id = 1
  while (existing.has(id)) id++
  if (id > maxCells) return tree
  return editGrid(tree, path, (node) =>
    node.kind === 'cell'
      ? {
          kind: dir,
          ratio: 50,
          a: node,
          b: { ...node, id, widget: 'chart', interval: node.interval === '5m' ? '1d' : '5m' },
        }
      : node,
  )
}

function validName(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim() && value.length <= 36 && !/[\p{Cc}]/u.test(value)
}
// Only reconstruct the fields we own. Depth and cell bounds apply to every
// snapshot independently, including entries restored from local device storage.
export function decodeGrid(raw: unknown): Grid | null {
  const ids = new Set<number>()
  let chains = 0
  const read = (data: unknown, depth: number): Grid | null => {
    if (!data || typeof data !== 'object' || Array.isArray(data) || depth >= maxCells) return null
    const node = data as Record<string, unknown>
    if (node.kind === 'right' || node.kind === 'below') {
      const a = read(node.a, depth + 1)
      if (!a) return null
      const b = read(node.b, depth + 1)
      if (!b) return null
      return {
        kind: node.kind,
        a,
        b,
        ratio: clampSize(typeof node.ratio === 'number' ? node.ratio : 50),
      }
    }
    if (
      node.kind !== 'cell' ||
      typeof node.id !== 'number' ||
      !Number.isInteger(node.id) ||
      node.id < 1 ||
      node.id > maxCells ||
      ids.has(node.id)
    )
      return null
    if (typeof node.widget !== 'string' || !Object.hasOwn(widgets, node.widget)) return null
    if (node.widget === 'options' && ++chains > 1) return null
    if (node.pinned != null && !isSymbol(node.pinned)) return null
    ids.add(node.id)
    return {
      kind: 'cell',
      id: node.id,
      widget: node.widget as Widget,
      group: node.group === 1 || node.group === 2 ? node.group : 0,
      interval: intervals.find((i) => i === node.interval) ?? '5m',
      session: node.session === 'extended' ? 'extended' : 'regular',
      pinned: node.pinned ?? null,
      list: validName(node.list) ? node.list : null,
      ...(typeof node.phoneScale === 'number' &&
      Number.isInteger(node.phoneScale) &&
      node.phoneScale >= 75 &&
      node.phoneScale <= 175
        ? { phoneScale: node.phoneScale }
        : {}),
    }
  }
  return read(raw, 0)
}
export function readGrids(raw: unknown, group: Link = 0): GridBook {
  const record = raw as Partial<GridBook> | null
  const layout = decodeGrid(record?.layout) ?? templates(group)['Market view']
  const saved: GridBook['saved'] = []
  if (Array.isArray(record?.saved)) {
    for (const s of record.saved.slice(0, maxSaved)) {
      if (
        !validName(s?.name) ||
        saved.some((item) => item.name.toLowerCase() === s.name.trim().toLowerCase())
      )
        continue
      const valid = decodeGrid(s.layout)
      if (valid) saved.push({ name: s.name.trim(), layout: valid })
    }
  }
  return { layout, saved }
}
export function dimensions(node: Grid): [number, number] {
  if (node.kind === 'cell') {
    switch (node.widget) {
      case 'options':
        return [325, 420]
      case 'ladder':
        return [265, 375]
      case 'chart':
        return [280, 225]
      default:
        return [245, 175]
    }
  }
  const [aw, ah] = dimensions(node.a)
  const [bw, bh] = dimensions(node.b)
  return node.kind === 'right'
    ? [aw + bw + splitter, Math.max(ah, bh)]
    : [Math.max(aw, bw), ah + bh + splitter]
}
export function linkedSelection(w: Workspace, group: Link, symbol: string): Partial<Workspace> {
  if (!isSymbol(symbol)) return {}
  return group === w.group
    ? { symbol }
    : { links: groups.map((g) => (g === group ? symbol : groupSymbol(w, g))) }
}
export function recipients(c: Cell) {
  return c.widget === 'watchlist' || c.widget === 'positions' || c.widget === 'orders'
}
export function selectedList(w: Workspace, c: Cell) {
  return w.watchlists.find((l) => l.name === (c.list ?? w.activeList))
}
// Only poll for a pin, inactive link or list item absent from the desktop batch.
export function extraSymbols(w: Workspace, visible: Cell[], universe: string[]) {
  const have = new Set(universe)
  const out = new Set<string>()
  for (const c of visible)
    if (!recipients(c)) {
      const ticker = panelSymbol(w, c)
      if (!have.has(ticker) && isSymbol(ticker)) out.add(ticker)
    }
  for (const c of visible)
    if (c.widget === 'watchlist') {
      for (const s of selectedList(w, c)?.symbols ?? []) if (!have.has(s) && isSymbol(s)) out.add(s)
    }
  return [...out].slice(0, 100).sort()
}

// Reflow the current cells without regenerating ids or dropping links and study settings.
export function arrangeGrid(items: Cell[], columns: number): Grid {
  if (!items.length || items.length > maxCells) throw new RangeError('Expected one to eight cells')
  function join(nodes: Grid[], kind: Direction): Grid {
    if (nodes.length === 1) return nodes[0]
    const half = Math.ceil(nodes.length / 2)
    return {
      kind,
      ratio: Math.round((100 * half) / nodes.length),
      a: join(nodes.slice(0, half), kind),
      b: join(nodes.slice(half), kind),
    }
  }
  const width = Number.isInteger(columns) ? Math.min(items.length, Math.max(1, columns)) : 1
  const rows: Grid[] = []
  for (let i = 0; i < items.length; i += width) rows.push(join(items.slice(i, i + width), 'right'))
  return join(rows, 'below')
}
export function swapCells(grid: Grid, from: number, to: number) {
  const items = cells(grid)
  const a = items.find((i) => i.id === from),
    b = items.find((i) => i.id === to)
  if (!a || !b || from === to) return grid
  const visit = (node: Grid): Grid => {
    if (node.kind === 'cell') return node === a ? b : node === b ? a : node
    return { ...node, a: visit(node.a), b: visit(node.b) }
  }
  return visit(grid)
}
export function rotateGrid(grid: Grid): Grid {
  if (grid.kind === 'cell') return grid
  return {
    ...grid,
    kind: grid.kind === 'below' ? 'right' : 'below',
    a: rotateGrid(grid.a),
    b: rotateGrid(grid.b),
  }
}
export function balanceGrid(grid: Grid): Grid {
  if (grid.kind === 'cell') {
    if (!grid.phoneScale) return grid
    const copy = { ...grid }
    delete copy.phoneScale
    return copy
  }
  const span = (node: Grid): number => (node.kind !== grid.kind ? 1 : span(node.a) + span(node.b))
  const ratio = clampSize((100 * span(grid.a)) / (span(grid.a) + span(grid.b)))
  return { ...grid, ratio, a: balanceGrid(grid.a), b: balanceGrid(grid.b) }
}
export function splitBounds(node: Exclude<Grid, Cell>, space: number) {
  const i = node.kind === 'right' ? 0 : 1
  const a = dimensions(node.a)[i],
    b = dimensions(node.b)[i]
  const range = Math.max(space - splitter, a + b)
  const left = Math.max(a, Math.min(range - b, (range * node.ratio) / 100))
  const value = Math.round((100 * left) / range)
  const min = Math.max(15, Math.ceil((100 * a) / range))
  const max = Math.min(85, Math.floor((100 * (range - b)) / range))
  return {
    range,
    left,
    right: range - left,
    value,
    min: Math.min(value, min),
    max: Math.max(value, max),
  }
}
export function compactHeight(widget: Widget, height: number) {
  if (widget === 'options') return Math.max(490, height * 0.8)
  if (widget === 'ladder') return Math.max(450, height * 0.78)
  if (widget === 'quote') return 222
  return Math.max(widget === 'chart' ? 265 : 220, Math.min(440, (height - 6) / 2))
}
