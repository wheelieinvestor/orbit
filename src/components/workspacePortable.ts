import { parseWorkspace, type Workspace } from '../lib/store.ts'

const format = 'orbit.workspace'
const version = 1
const maxBytes = 64 * 1024

// Build fresh objects at every depth. Never serialize workspace storage or spread
// app objects here, including pane and list metadata added in future versions.
function portable(w: Workspace) {
  return {
    layout: w.layout,
    docks: {
      watchSide: w.docks.watchSide,
      ticketWidth: w.docks.ticketWidth,
      density: w.docks.density,
      ribbon: w.docks.ribbon,
      ticket: w.docks.ticket,
    },
    classic: w.classic,
    dense: w.dense,
    sidebar: w.sidebar,
    sideWidth: w.sideWidth,
    ticket: w.ticket,
    ladder: w.ladder,
    bottom: w.bottom,
    sizes: { x: w.sizes.x, y: w.sizes.y },
    panes: w.panes.map(({ group, interval, pinned, session }) => ({ group, interval, pinned, session })),
    columns: [w.columns[0], w.columns[1]] as Workspace['columns'],
    sort: { key: w.sort.key, direction: w.sort.direction },
    benchmark: w.benchmark,
    activeList: w.activeList,
    watchlists: w.watchlists.map(({ name, symbols }) => ({ name, symbols: [...symbols] })),
  }
}
export type PortableWorkspace = ReturnType<typeof portable>

// The app parser normally repairs unsupported settings. For imports every key
// and value must already match the validated allowlist, in any property order.
function sameShape(value: unknown, expected: unknown): boolean {
  if (value === expected) return true
  if (!value || !expected || typeof value !== 'object' || typeof expected !== 'object') return false
  if (Array.isArray(value) !== Array.isArray(expected)) return false
  return (
    Object.keys(value).length === Object.keys(expected).length &&
    Object.entries(expected).every(
      ([key, v]) => Object.hasOwn(value, key) && sameShape((value as Record<string, unknown>)[key], v),
    )
  )
}

export function parsePortable(text: string): PortableWorkspace {
  if (text.length > maxBytes || new TextEncoder().encode(text).length > maxBytes)
    throw Error('Choose a workspace file of 64 KiB or less.')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw Error('Choose a valid JSON workspace file.')
  }
  if (
    !raw ||
    typeof raw !== 'object' ||
    !('version' in raw) ||
    raw.version !== version ||
    !('format' in raw) ||
    raw.format !== format ||
    !('workspace' in raw)
  )
    throw Error('Choose a version 1 Orbit workspace file.')
  const workspace = portable(parseWorkspace(raw.workspace))
  // Original Orbit files predate the optional docking preferences. Validate all
  // other fields identically and supply defaults only if the whole group is absent.
  if (
    raw.workspace &&
    typeof raw.workspace === 'object' &&
    !Array.isArray(raw.workspace) &&
    !Object.hasOwn(raw.workspace, 'docks')
  ) {
    raw.workspace = { ...raw.workspace, docks: workspace.docks }
  }
  if (!sameShape(raw, { version, format, workspace }))
    throw Error('Unexpected fields or invalid layout, pane, column or watchlist settings.')
  const names = new Set<string>()
  for (const { name } of workspace.watchlists) {
    const key = name.toLowerCase()
    if (names.has(key) || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name))
      throw Error('Watchlist names must be unique and contain no control characters.')
    names.add(key)
  }
  return workspace
}
export function exportPortable(w: Workspace) {
  const text = JSON.stringify({ format, version, workspace: portable(w) }, null, 2)
  parsePortable(text)
  return text
}
export async function readPortable(file: File) {
  if (file.size > maxBytes) throw Error('Choose a workspace file of 64 KiB or less.')
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    throw Error('Could not read this file. Choose a UTF-8 JSON workspace.')
  }
  return parsePortable(text)
}
