import type { Source } from '../../shared/model.ts'
import { deviceStorage } from '../lib/deviceStorage.ts'
import { selected } from '../lib/localMarkets.ts'
import {
  applyDisplay,
  exportDisplay,
  maxDisplayBytes,
  parseDisplay,
  type DisplayFile,
} from './displayFile.ts'

export const maxDisplayPresets = 12
export const maxPresetName = 32
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
export type DisplayPreset = { name: string; file: DisplayFile }
export type PresetBook = { source: Source; raw: string | null; entries: DisplayPreset[] }
export type PresetAction =
  | { kind: 'save'; name: string }
  | { kind: 'rename'; name: string; next: string }
  | { kind: 'remove' | 'replace' | 'apply'; name: string }

const key = (source: Source) => 'current.v1.display-presets.' + source
function storage(source: Source) {
  if (source !== 'demo' && source !== selected())
    throw new Error('Open the connected desk to use these presets.')
  return deviceStorage()
}
const nameKey = (s: string) => s.toLowerCase().normalize('NFC')
function cleanName(value: string) {
  const name = value.trim().normalize('NFC')
  if (!name || name.length > maxPresetName || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(name))
    throw new Error('Choose a visible name of up to ' + maxPresetName + ' characters.')
  return name
}
function decode(raw: string | null): DisplayPreset[] {
  if (raw === null) return []
  if (raw.length > (maxDisplayBytes + 256) * maxDisplayPresets) throw new Error()
  const entries: unknown = JSON.parse(raw)
  if (!Array.isArray(entries) || entries.length > maxDisplayPresets) throw new Error()
  const names = new Set<string>()
  return entries.map((entry) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      Object.keys(entry).length !== 2 ||
      !Object.hasOwn(entry, 'file') ||
      typeof entry.name !== 'string' ||
      cleanName(entry.name) !== entry.name ||
      names.has(nameKey(entry.name))
    )
      throw new Error()
    names.add(nameKey(entry.name))
    return { name: entry.name, file: parseDisplay(JSON.stringify(entry.file)) }
  })
}

export function readDisplayPresets(source: Source, store: Store = storage(source)): PresetBook {
  const raw = store.getItem(key(source))
  try {
    return { source, raw, entries: decode(raw) }
  } catch {
    throw new Error('Saved display presets could not be read. No changes were made.')
  }
}

export class PresetChanged extends Error {}

// Keep a revision for this preview so a stale tab cannot overwrite another
// tab's newer collection. Read failures never become an implicit empty list.
export function editDisplayPresets(
  book: PresetBook,
  action: PresetAction,
  store: Store = storage(book.source),
): PresetBook {
  const current = readDisplayPresets(book.source, store)
  if (current.raw !== book.raw) throw new PresetChanged('Presets changed. Review the refreshed list.')
  const entries = current.entries
  const index = entries.findIndex((entry) => entry.name === action.name)
  if (action.kind !== 'save' && index < 0) throw new Error('That display preset no longer exists.')
  if (action.kind === 'apply') {
    applyDisplay(entries[index].file, book.source, store)
    return current
  }
  if (action.kind === 'remove') entries.splice(index, 1)
  else {
    const name = cleanName(action.kind === 'rename' ? action.next : action.name)
    if (
      entries.some(
        (e, i) => (action.kind === 'save' || i !== index) && nameKey(e.name) === nameKey(name),
      )
    )
      throw new Error('A display preset already uses this name.')
    if (action.kind === 'rename') entries[index].name = name
    else {
      if (action.kind === 'save' && entries.length >= maxDisplayPresets)
        throw new Error('Remove a display preset before adding another.')
      if (store.getItem('current.v1.wall-view.' + book.source) === 'true')
        throw new Error(
          'Use Chart grid to save this grid. Switch to fixed charts or Flexible Grid for display presets.',
        )
      const file = parseDisplay(exportDisplay(book.source, store))
      if (action.kind === 'replace') entries[index] = { name, file }
      else entries.push({ name, file })
    }
  }
  const raw = entries.length ? JSON.stringify(entries) : null
  if (raw === null) store.removeItem(key(book.source))
  else store.setItem(key(book.source), raw)
  return { source: book.source, raw, entries }
}
