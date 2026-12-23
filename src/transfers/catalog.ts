import type { Source } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { parsePortable, type PortableWorkspace } from '../components/workspacePortable.ts'
import { parseDisplay, type DisplayFile } from '../desktop/displayFile.ts'
import { read, write, type Watchlist } from '../lib/store.ts'
import { validateList } from '../lib/watchlists.ts'
import { cleanScan, parseSharedScan, type ScanTransfer } from './scans.ts'

export type Item =
  | { kind: 'Workspace'; data: PortableWorkspace }
  | { kind: 'Chart settings'; data: DisplayFile }
  | { kind: 'Watchlist'; data: Watchlist }
  | { kind: 'Saved scan'; data: ScanTransfer }
export type Direction = 'Exported' | 'Imported'
export type Receipt = { at: number; id: string; action: Direction; item: Item }
export const maxBytes = 65536
export const maxHistory = 24
const budget = 512 * 1024
const eventName = 'orbit-transfer'
const size = (text: string) => new TextEncoder().encode(text).length
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const fields = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length && keys.every((key) => Object.hasOwn(v, key))
const invalid = () => Error('Choose an Orbit workspace, chart settings, watchlist or saved scan file.')
const key = (source: Source) => 'transfers.v1.' + source

export function invalidName(name: string) {
  return !name || name.trim() !== name || /[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(name)
}
export function parseItem(text: string): Item {
  if (text.length > maxBytes || size(text) > maxBytes) throw invalid()
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw invalid()
  }
  if (!object(raw) || raw.version !== 1) throw invalid()
  if (raw.format === 'orbit.workspace') return { kind: 'Workspace', data: parsePortable(text) }
  if (raw.format === 'orbit.chart-display') return { kind: 'Chart settings', data: parseDisplay(text) }
  if (raw.format === 'orbit.scan' && fields(raw, ['format', 'version', 'scan']))
    return { kind: 'Saved scan', data: parseSharedScan(raw.scan) }
  if (
    raw.format !== 'orbit.watchlist' ||
    !fields(raw, ['format', 'version', 'watchlist']) ||
    !object(raw.watchlist) ||
    !fields(raw.watchlist, ['name', 'symbols'])
  )
    throw invalid()
  const { name, symbols } = raw.watchlist
  if (
    typeof name !== 'string' ||
    invalidName(name) ||
    !Array.isArray(symbols) ||
    !symbols.length ||
    symbols.length > 50 ||
    !symbols.every(isSymbol) ||
    new Set(symbols).size !== symbols.length ||
    validateList(name, [], symbols)
  )
    throw invalid()
  return { kind: 'Watchlist', data: { name, symbols } }
}

// A receipt only contains a newly serialized, allowed document. It cannot
// retain an untrusted source filename, original bytes or extra object keys.
export function encode(item: Item) {
  if (item.kind === 'Saved scan')
    return JSON.stringify({ format: 'orbit.scan', version: 1, scan: cleanScan(item.data) })
  if (item.kind === 'Chart settings') return JSON.stringify(item.data)
  if (item.kind === 'Workspace')
    return JSON.stringify({ format: 'orbit.workspace', version: 1, workspace: item.data })
  const { name, symbols } = item.data
  return JSON.stringify({ format: 'orbit.watchlist', version: 1, watchlist: { name, symbols } })
}
export function summary(item: Item) {
  switch (item.kind) {
    case 'Saved scan':
      return item.data.name + ' · ' + item.data.tool
    case 'Watchlist':
      return item.data.name + ' · ' + item.data.symbols.length + ' symbols'
    case 'Workspace':
      return item.data.layout + ' · ' + item.data.watchlists.length + ' lists'
    case 'Chart settings':
      return (
        (item.data.flexible ? 'Flexible Grid' : item.data.desk.layout) +
        ' · ' +
        (item.data.desk.classic ? 'Classic' : 'Modern')
      )
  }
}
export function parseHistory(input: unknown, now = Date.now()) {
  const rows: Receipt[] = []
  if (!Array.isArray(input)) return rows
  let bytes = 0
  const ids = new Set<string>()
  for (const row of input.slice(0, maxHistory)) {
    if (
      !object(row) ||
      typeof row.id !== 'string' ||
      !/^[a-z0-9-]{1,64}$/i.test(row.id) ||
      ids.has(row.id) ||
      typeof row.at !== 'number' ||
      !Number.isSafeInteger(row.at) ||
      row.at <= 0 ||
      row.at > now ||
      (row.action !== 'Imported' && row.action !== 'Exported') ||
      typeof row.text !== 'string' ||
      row.text.length > maxBytes
    )
      continue
    bytes += size(row.text)
    if (bytes > budget) break
    try {
      rows.push({ at: row.at, id: row.id, action: row.action, item: parseItem(row.text) })
      ids.add(row.id)
    } catch {
      /* Skip damaged receipts without blocking the rest of the library. */
    }
  }
  return rows
}
export const historyFor = (source: Source) => read(key(source), parseHistory, true)
export function saveHistory(source: Source, rows: Receipt[]) {
  let bytes = 0
  const clean = []
  for (const { at, id, action, item } of rows.slice(0, maxHistory)) {
    const text = encode(item)
    bytes += size(text)
    if (bytes > budget) break
    clean.push({ at, id, action, text })
  }
  const ok = write(key(source), clean, true)
  if (ok && typeof window !== 'undefined') window.dispatchEvent(new Event(eventName))
  return ok
}
export function subscribe(refresh: () => void) {
  window.addEventListener(eventName, refresh)
  return () => window.removeEventListener(eventName, refresh)
}
export function record(source: Source, action: Direction, input: Item | string) {
  try {
    const item = parseItem(typeof input === 'string' ? input : encode(input))
    const row = { at: Date.now(), id: crypto.randomUUID(), action, item }
    return saveHistory(source, [row, ...historyFor(source)])
  } catch {
    // A blocked storage write must never turn a successful import into a retry.
    return false
  }
}
