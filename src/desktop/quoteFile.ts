import { marketName } from '../../shared/model.ts'
import type { Quote, Source } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { maxColumns } from '../lib/quoteColumns.ts'
import { quoteFields, type WatchField } from '../lib/store.ts'
import { watchLabel, watchValue } from '../lib/watchlists.ts'

export interface Sheet {
  symbols: readonly string[]
  columns: readonly WatchField[]
  source: Source
  closeDate?: string
  custom?: ReadonlyMap<string, number | null>
}

const utc = (v: number | null) =>
  v !== null && v > 0 && v < 253402300800 ? new Date(v * 1000).toISOString() : ''
const number = (v: number | null | undefined) =>
  typeof v === 'number' && Number.isFinite(v)
    ? String(Number.isSafeInteger(v) ? v : Number(v.toPrecision(12)))
    : ''

// Keep column labels, source and value types independent of user-supplied list names,
// formulas, notes and account fields. The CSV and clipboard table contain values only.
export function quoteTable(plan: Sheet, quotes: ReadonlyMap<string, Quote>) {
  const { symbols, columns, source, closeDate, custom } = plan
  if (
    !symbols.length ||
    symbols.length > 1024 ||
    new Set(symbols).size !== symbols.length ||
    !symbols.every(isSymbol) ||
    !columns.length ||
    columns.length > maxColumns ||
    new Set(columns).size !== columns.length ||
    columns.some((f) => !quoteFields.includes(f)) ||
    (source !== 'demo' && source !== 'aries' && source !== 'public') ||
    (closeDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(closeDate))
  )
    throw new Error('Review the symbol and column selection again.')
  const fields: WatchField[] = columns.includes('lastTime') ? [...columns] : [...columns, 'lastTime']
  const times =
    !closeDate &&
    columns.some((c) =>
      ['bid', 'ask', 'bidSize', 'askSize', 'mark', 'spread', 'spreadPct', 'imbalance'].includes(c),
    )
  const header = [
    'Symbol',
    ...(custom ? ['Custom snapshot'] : []),
    ...fields.map((key) => (key === 'lastTime' ? 'Trade UTC' : watchLabel(key, !!closeDate))),
    ...(times ? ['Bid UTC', 'Ask UTC'] : []),
    'Session close date',
    'Source',
  ]
  const rows = symbols.map((symbol) => {
    const q = quotes.get(symbol)
    if (
      !q ||
      q.symbol !== symbol ||
      q.closeDate !== closeDate ||
      !Number.isFinite(q.last) ||
      q.last === null ||
      q.last < 0
    )
      throw new Error('A quote or market session changed. Review a new snapshot.')
    return [
      symbol,
      ...(custom ? [number(custom.get(symbol))] : []),
      ...fields.map((field) =>
        field === 'lastTime' ? utc(watchValue(field, q)) : number(watchValue(field, q)),
      ),
      ...(times ? [utc(q.bidTime), utc(q.askTime)] : []),
      closeDate ?? '',
      source === 'demo' ? 'Simulated' : marketName(source),
    ]
  })
  const serialize = (separator: ',' | '\t') =>
    [header, ...rows].map((row) => row.join(separator)).join('\r\n') + '\r\n'
  return { header, rows, csv: serialize(','), tsv: serialize('\t') }
}

// Generated only for a separate, explicit copy action. Neither an arbitrary string
// nor a cell from the export can become executable input. A dedicated worksheet
// keeps the lookup independent of the CSV file name, path and refresh method.
export function excelLookup(plan: Sheet, symbol: string, field: WatchField) {
  if (
    plan.closeDate !== undefined ||
    (plan.source !== 'aries' && plan.source !== 'public' && plan.source !== 'demo') ||
    !isSymbol(symbol) ||
    !plan.symbols.includes(symbol) ||
    !quoteFields.includes(field) ||
    !plan.columns.includes(field) ||
    field === 'lastTime'
  )
    return null
  const label = watchLabel(field, false)
  if (!/^[A-Za-z0-9 %Δ×]+$/.test(label)) return null
  const source = plan.source === 'demo' ? 'Simulated' : marketName(plan.source)
  const symbols = 'OrbitQuotes!$A$2:$A$1025'
  // Max 12 value columns plus Symbol, custom snapshot, up to three timestamps,
  // session date and source. Avoid full-sheet searches on every recalc.
  const headers = 'OrbitQuotes!$A$1:$T$1'
  const row = 'MATCH("' + symbol + '",' + symbols + ',0)'
  const lookup = (column: string) =>
    'INDEX(OrbitQuotes!$A$2:$T$1025,' + row + ',MATCH("' + column + '",' + headers + ',0))'
  const value = lookup(label)
  const checks = [
    'OrbitQuotes!$A$1="Symbol"',
    'COUNTIF(' + symbols + ',"' + symbol + '")=1',
    'COUNTIF(' + headers + ',"' + label + '")=1',
    'COUNTIF(' + headers + ',"Source")=1',
    'COUNTIF(' + headers + ',"Session close date")=1',
    lookup('Source') + '="' + source + '"',
    'COUNTBLANK(' + lookup('Session close date') + ')=1',
    'COUNT(' + value + ')=1',
  ]
  return '=IFERROR(IF(AND(' + checks.join(',') + '),' + value + ',NA()),NA())'
}

export interface LocalQuoteFile {
  name: string
  getFile(): Promise<Blob>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  createWritable(options: { mode: 'exclusive' }): Promise<{
    write(text: string): Promise<void>
    close(): Promise<void>
    abort(): Promise<void>
  }>
}

export async function requireSnapshot(file: LocalQuoteFile, expected: string) {
  const mismatch = 'Choose the unchanged CSV you downloaded from this window.'
  if (!/\.csv$/i.test(file.name)) throw new Error(mismatch)
  const current = await file.getFile()
  const bytes = new TextEncoder().encode(expected)
  if (current.size !== bytes.length) throw new Error(mismatch)
  const actual = new Uint8Array(await current.arrayBuffer())
  if (!bytes.every((b, i) => actual[i] === b)) throw new Error(mismatch)
}

// The handle stays in the mounted Quotes view. Check for edits even if the
// quotes haven't moved, and re-check after acquiring a browser writer lock.
export function linkSnapshot(file: LocalQuoteFile, initial: string, signal: AbortSignal) {
  let last = initial
  let busy = false
  return async (next: string) => {
    if (busy || signal.aborted) return false
    busy = true
    try {
      await requireSnapshot(file, last)
      if (next === last || signal.aborted) return false
      const writer = await file.createWritable({ mode: 'exclusive' })
      try {
        signal.throwIfAborted()
        await requireSnapshot(file, last)
        signal.throwIfAborted()
        await writer.write(next)
        signal.throwIfAborted()
        await requireSnapshot(file, last)
        signal.throwIfAborted()
        await writer.close()
        last = next
        return true
      } catch (e) {
        await writer.abort().catch(() => {})
        throw e
      }
    } finally {
      busy = false
    }
  }
}
