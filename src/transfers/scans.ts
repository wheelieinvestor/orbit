import type { Source } from '../../shared/model.ts'
import { readTemplates, savedLimit, type Template } from '../desktop/derivativeScanSaved.ts'
import { deferred } from '../desktop/derivativeScan.ts'
import { parseScans, type Saved } from '../discovery/market.ts'
import { deviceStorage } from '../lib/deviceStorage.ts'
import type { Watchlist } from '../lib/store.ts'

export type ScanTransfer =
  | ({ tool: 'Stock Hacker' } & Omit<Saved, 'alert' | 'study'>)
  | ({ tool: 'Option Hacker' | 'Spread Hacker' } & Template)
type Desk = ScanTransfer['tool']
type Store = Pick<Storage, 'getItem' | 'setItem'>
const tools = ['Stock Hacker', 'Option Hacker', 'Spread Hacker'] as const
const malformed = () => Error('Invalid saved search.')
const damaged = 'Unable to read saved searches. No searches were changed.'
const blocked = 'Could not save the search. Check browser storage and try again.'
const safe = (s: string) => !/[\p{Cc}\p{Cs}\u202a-\u202e\u2066-\u2069]/u.test(s)
const nameOK = (s: string) => !!s && s.trim() === s && s.length <= 36 && safe(s)
const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

// The type-specific readers construct new objects, drop unknown properties,
// normalize optional controls and validate every numeric bound. Files must
// agree with that exact shape including nested arrays, independent of key order.
function same(actual: unknown, allowed: unknown): boolean {
  if (actual === allowed) return true
  if (Array.isArray(allowed))
    return (
      Array.isArray(actual) &&
      actual.length === allowed.length &&
      allowed.every((item, i) => same(actual[i], item))
    )
  return (
    isRecord(allowed) &&
    isRecord(actual) &&
    Object.keys(actual).length === Object.keys(allowed).length &&
    Object.keys(allowed).every((k) => Object.hasOwn(actual, k) && same(actual[k], allowed[k]))
  )
}

export function listRefs(scan: ScanTransfer) {
  if (scan.tool === 'Stock Hacker')
    return [...new Set([scan.query.scope, scan.query.intersect, scan.query.exclude].filter(Boolean))]
  return scan.setup.scope.startsWith('list:') ? [scan.setup.scope.slice(5)] : []
}

function fromStorage(tool: Desk, raw: unknown, manual: string[] = []): ScanTransfer[] {
  if (tool === 'Stock Hacker')
    return parseScans(raw).saved.flatMap(({ name, query, sort, study }) => {
      // Version 1 files can't express a manual study. Exclude the entire
      // definition instead of exporting a less restrictive stock-only scan.
      if (study) {
        manual.push(name)
        return []
      }
      return [{ tool, name, query, sort }]
    })
  return readTemplates(raw, tool === 'Option Hacker').map(({ name, setup }) => ({ tool, name, setup }))
}

export function cleanScan(raw: unknown): ScanTransfer {
  if (!isRecord(raw)) throw malformed()
  const tool = tools.find((t) => t === raw.tool)
  if (!tool || Object.hasOwn(raw, 'study')) throw malformed()
  const scan = fromStorage(tool, tool === 'Stock Hacker' ? { saved: [raw] } : [raw])[0]
  if (
    !scan ||
    !nameOK(scan.name) ||
    !listRefs(scan).every(nameOK) ||
    !safe(scan.tool === 'Stock Hacker' ? scan.query.search : scan.setup.filter.text)
  )
    throw malformed()
  return scan
}

export function parseSharedScan(raw: unknown) {
  const clean = cleanScan(raw)
  if (!same(raw, clean)) throw malformed()
  return clean
}

const storageKey = (source: Source, tool: Desk) =>
  'current.v1.' +
  (tool === 'Stock Hacker'
    ? 'scans.' + source
    : 'derivative-scans.' + source + (tool === 'Option Hacker' ? '.options' : '.spreads'))

function load(source: Source, tool: Desk, store: Store) {
  const key = storageKey(source, tool)
  const value = store.getItem(key)
  const stock = tool === 'Stock Hacker'
  const raw: unknown = value === null ? (stock ? parseScans(null) : []) : JSON.parse(value)
  const saved = stock && isRecord(raw) ? raw.saved : raw
  const manual: string[] = []
  const scans = fromStorage(tool, raw, manual)
  if (
    (stock && !isRecord(raw)) ||
    !Array.isArray(saved) ||
    scans.length + manual.length !== saved.length
  )
    throw malformed()
  return { key, raw, saved, scans, manual }
}

export function scanLibrary(source: Source, storage?: Store) {
  const scans: ScanTransfer[] = []
  const manual: string[] = []
  const errors: Desk[] = []
  for (const tool of tools) {
    try {
      const library = load(source, tool, storage ?? deviceStorage())
      scans.push(...library.scans)
      manual.push(...library.manual)
    } catch {
      errors.push(tool)
    }
  }
  return { scans, errors, manual }
}

export function remapScan(
  original: ScanTransfer,
  name: string,
  refs: Map<string, string>,
): ScanTransfer {
  const map = (v: string) => (v ? (refs.get(v) ?? v) : '')
  if (original.tool === 'Stock Hacker') {
    const q = original.query
    return {
      ...original,
      name,
      query: { ...q, scope: map(q.scope), intersect: map(q.intersect), exclude: map(q.exclude) },
    }
  }
  const setup = { ...original.setup }
  if (setup.scope.startsWith('list:')) setup.scope = 'list:' + map(setup.scope.slice(5))
  return { ...original, name, setup }
}

export function conflictFor(
  scan: ScanTransfer,
  lists: Watchlist[],
  saved: ScanTransfer[],
  manual: readonly string[] = [],
) {
  if (!nameOK(scan.name)) return 'Enter a search name up to 36 characters.'
  const peers = saved.filter((s) => s.tool === scan.tool)
  const names = peers.map((s) => s.name)
  if (scan.tool === 'Stock Hacker') names.push(...manual)
  if (names.length >= savedLimit) return 'Delete a saved search in ' + scan.tool + ' to make room.'
  if (names.some((name) => name.toLowerCase() === scan.name.toLowerCase()))
    return 'That search name is already in use.'
  const refs = listRefs(scan)
  for (const ref of refs) {
    const list = lists.find((l) => l.name === ref)
    if (!list?.symbols.length) return 'Choose a nonempty local watchlist for each reference.'
    if (scan.tool !== 'Stock Hacker') {
      const { family, selection } = scan.setup
      const n = deferred(family) || family === 'All' ? 2 : selection === 'date' ? 1 : Number(selection)
      if (list.symbols.length * n > 50) return 'Choose a smaller list. This search exceeds 50 chains.'
    }
  }
  if (peers.some((s) => same({ ...s, name: scan.name }, scan)))
    return 'These settings are already saved in ' + scan.tool + '.'
  return ''
}

// Re-read at confirmation. Never overwrite a stale copy of the library,
// change the current filters or import a running alert.
export function addScan(source: Source, value: ScanTransfer, lists: Watchlist[], storage?: Store) {
  let dest, store
  try {
    store = storage ?? deviceStorage()
    dest = load(source, value.tool, store)
  } catch {
    return damaged
  }
  try {
    const scan = parseSharedScan(value)
    const issue = conflictFor(scan, lists, dest.scans, dest.manual)
    if (issue) return issue
    const next =
      scan.tool === 'Stock Hacker'
        ? {
            ...(dest.raw as object),
            saved: [...dest.saved, { name: scan.name, query: scan.query, sort: scan.sort }],
          }
        : [...dest.saved, { name: scan.name, setup: scan.setup }]
    store.setItem(dest.key, JSON.stringify(next))
    return ''
  } catch {
    return blocked
  }
}
