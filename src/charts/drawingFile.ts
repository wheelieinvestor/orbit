import { isSymbol } from '../../shared/symbols.ts'
import { MAX_DRAWINGS, readDrawings, type Drawing } from './settings.ts'

const format = 'orbit.drawing-set'
const version = 1
export const maxDrawingBytes = 96 * 1024
const invalid = () => new Error('Choose a valid Orbit drawing file for this symbol.')

// A file is a local exchange of geometry only. Watch identities, price alert
// state, book names, quote histories and other workspace data never transfer.
function documentFor(symbol: string, input: unknown, text: boolean) {
  if (!isSymbol(symbol) || !Array.isArray(input) || input.length > MAX_DRAWINGS) throw invalid()
  const items = readDrawings(input)
  if (items.length !== input.length) throw invalid()
  const drawings: Drawing[] = []
  for (const item of items) {
    delete item.drawingId
    if (!text) {
      if (item.type === 'note') continue
      delete item.label
    }
    drawings.push(item)
  }
  if (!drawings.length) throw invalid()
  return { format, version, symbol, drawings }
}
export function exportDrawingFile(symbol: string, drawings: Drawing[], includeText = false) {
  const json = JSON.stringify(documentFor(symbol, drawings, includeText))
  if (new TextEncoder().encode(json).length > maxDrawingBytes) throw invalid()
  return json
}

// Walk the reconstructed schema only, never arbitrary nested file content.
function matches(raw: unknown, expected: unknown): boolean {
  if (raw === expected) return true
  if (!raw || !expected || typeof raw !== 'object' || typeof expected !== 'object') return false
  if (Array.isArray(raw) !== Array.isArray(expected)) return false
  return (
    Object.keys(raw).length === Object.keys(expected).length &&
    Object.entries(expected).every(
      ([key, value]) => Object.hasOwn(raw, key) && matches((raw as Record<string, unknown>)[key], value),
    )
  )
}
export function parseDrawingFile(text: string, symbol: string) {
  if (text.length > maxDrawingBytes || new TextEncoder().encode(text).length > maxDrawingBytes)
    throw invalid()
  try {
    const raw = JSON.parse(text)
    const clean = documentFor(symbol, raw?.drawings, true)
    if (!matches(raw, clean)) throw invalid()
    return clean.drawings
  } catch {
    throw invalid()
  }
}
