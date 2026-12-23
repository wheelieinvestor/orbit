import { isSymbol } from '../../shared/symbols.ts'
import { coverage } from './market.ts'
import { sizzleColumns, sizzleMetrics, sizzleTime, type SizzleSnapshot } from './sizzle.ts'
import type { StockRow } from './stockMetrics.ts'
import type { Quote } from '../../shared/model.ts'

const fileLimit = 4 * 1024 * 1024
const rowLimit = 10_000
const fields = {
  symbol: ['symbol', 'ticker'],
  last: ['last', 'price', 'lastprice', 'close'],
  previousClose: ['previousclose', 'prevclose', 'priorclose'],
  pct: ['change%', '%change', 'changepercent', 'percentchange', 'changepct', 'day%', 'pctchange'],
  bid: ['bid', 'bidprice'],
  ask: ['ask', 'askprice'],
  volume: ['volume', 'vol'],
  lastTime: ['lasttime', 'timestamp', 'tradetime'],
  optionsAsOf: ['optionsasof'],
  marketCapUSD: ['marketcapusd'],
}
type Field = keyof typeof fields
class CsvError extends Error {}
function fail(line: number, reason: string): never {
  throw new CsvError('Line ' + line + ' · ' + reason)
}

// No quoted newlines. Parse comma-separated quoted strings and escaped quotes in one pass.
function cells(line: string, n: number) {
  if (line.length > 2048) fail(n, 'Limit each row to 2,048 characters.')
  const result: string[] = []
  let i = 0
  while (i <= line.length) {
    if (result.length >= 64) fail(n, 'Limit each row to 64 columns.')
    let cell = ''
    while (line[i] === ' ' || line[i] === '\t') i++
    if (line[i] === '"') {
      i++
      while (true) {
        if (i >= line.length) fail(n, 'Unclosed quote or multiline field.')
        const c = line[i++]
        if (c !== '"') cell += c
        else if (line[i] === '"') {
          cell += '"'
          i++
        } else break
      }
      while (line[i] === ' ' || line[i] === '\t') i++
      if (i < line.length && line[i] !== ',') fail(n, 'Unexpected text after a quote.')
    } else {
      while (i < line.length && line[i] !== ',') {
        if (line[i] === '"') fail(n, 'Unexpected quote.')
        cell += line[i++]
      }
    }
    result.push(cell.trim())
    i++
  }
  return result
}
const missing = (s: string) => /^(?:-|—|n\/?a|null)?$/i.test(s)
function numeric(raw: string, n: number, k: Field) {
  if (missing(raw)) return null
  const pct = k === 'pct'
  const text = pct ? raw.replace(/%$/, '') : k === 'volume' ? raw : raw.replace(/^\$/, '')
  if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(text)) fail(n, 'Invalid ' + k + '.')
  const value = Number(text.replaceAll(',', ''))
  if (
    !Number.isFinite(value) ||
    value < (pct ? -100 : 0) ||
    (k === 'volume' || k === 'marketCapUSD' ? !Number.isSafeInteger(value) : value > 1e9)
  )
    fail(n, 'Out of range ' + k + '.')
  return value
}
function tradeTime(raw: string, n: number, strict = false) {
  if (missing(raw)) return null
  if (/^\d{1,10}$/.test(raw) && Number(raw) > 0) return Number(raw)
  if (
    /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
      raw,
    )
  ) {
    const t = Date.parse(raw)
    const day = Date.parse(raw.slice(0, 10) + 'T00:00:00Z')
    if (
      Number.isFinite(t) &&
      t > 0 &&
      Number.isFinite(day) &&
      new Date(day).toISOString().slice(0, 10) === raw.slice(0, 10)
    )
      return t / 1000
  }
  fail(
    n,
    'Use Unix seconds or a full ISO timestamp with time zone' + (strict ? ' for optionsAsOf.' : '.'),
  )
}

export function parseSnapshot(content: string, now = Date.now() / 1000): StockRow[] {
  if (content.length > fileLimit) throw new CsvError('Choose a CSV of 4 MiB or less.')
  if (/[^\P{Cc}\t\r\n]/u.test(content))
    throw new CsvError('Unexpected control characters. Choose a UTF-8 CSV.')
  // Bound the number of allocated lines even for a malformed file full of newlines.
  const lines = content.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/, rowLimit + 3)
  if (lines.length > rowLimit + 2 || (lines.length === rowLimit + 2 && lines.at(-1) !== ''))
    throw new CsvError('Use at most 10,000 data rows.')
  const headers = cells(lines[0], 1)
  const fieldsAt = new Map<Field, number>()
  headers.forEach((header, i) => {
    const field = (Object.keys(fields) as Field[]).find((k) =>
      fields[k].includes(header.toLowerCase().replace(/[ _.-]/g, '')),
    )
    if (!field) return
    if (fieldsAt.has(field)) fail(1, 'Duplicate ' + field + ' column.')
    fieldsAt.set(field, i)
  })
  if (!fieldsAt.has('symbol') || !fieldsAt.has('last')) fail(1, 'Include symbol and last columns.')
  let window: ReturnType<typeof sizzleColumns>
  try {
    window = sizzleColumns(headers, now)
  } catch (e) {
    fail(1, e instanceof Error ? e.message : 'Invalid option sessions.')
  }
  if (window && !fieldsAt.has('optionsAsOf')) fail(1, 'Include optionsAsOf for a dated Sizzle snapshot.')
  let optionWindow: SizzleSnapshot | undefined
  const additions = new Map<string, ReturnType<typeof sizzleMetrics>>()
  const quotes = new Map<string, Quote>()
  const changes = new Map<string, number>()
  for (let i = 1; i < lines.length; i++) {
    const n = i + 1
    if (!lines[i].trim()) continue
    const values = cells(lines[i], n)
    if (values.length !== headers.length) fail(n, 'Column count differs from header.')
    const raw = (key: Field) => values[fieldsAt.get(key) ?? -1] ?? ''
    const num = (key: Field) => numeric(raw(key), n, key)
    const symbol = raw('symbol').toUpperCase()
    if (!isSymbol(symbol)) fail(n, 'Invalid symbol.')
    if (quotes.has(symbol)) fail(n, 'Duplicate symbol.')
    const last = num('last')
    if (last === null) fail(n, 'Each symbol needs a last price.')
    const previousClose = num('previousClose')
    const pct = num('pct')
    const lastTime = tradeTime(raw('lastTime'), n)
    if (window) {
      const asOf = tradeTime(raw('optionsAsOf'), n, true)
      const problem = sizzleTime(window.dates[0], asOf, lastTime, optionWindow?.asOf, now)
      if (problem || asOf === null) fail(n, problem)
      optionWindow ??= { dates: window.dates, asOf }
      try {
        additions.set(
          symbol,
          sizzleMetrics(window, (i) => numeric(values[i], n, 'volume'), num('marketCapUSD')),
        )
      } catch (e) {
        if (e instanceof CsvError) throw e
        fail(n, 'Invalid option count.')
      }
    }
    if (!previousClose && pct !== null) changes.set(symbol, pct)
    quotes.set(symbol, {
      symbol,
      last,
      previousClose,
      bid: num('bid'),
      ask: num('ask'),
      volume: num('volume'),
      lastTime,
      bidSize: null,
      askSize: null,
      bidTime: null,
      askTime: null,
    })
  }
  if (!quotes.size) throw new CsvError('The file contains no prices.')
  const { rows } = coverage({ quotes, universe: [...quotes.keys()], lists: [] }, '')
  for (const row of rows) {
    row.pct = changes.get(row.symbol) ?? row.pct
    if (optionWindow) {
      row.metrics = { ...row.metrics, ...additions.get(row.symbol) }
      row.optionWindow = optionWindow
    }
  }
  return rows
}

export async function readSnapshot(file: File) {
  if (file.size > fileLimit) throw new CsvError('Choose a CSV of 4 MiB or less.')
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    return parseSnapshot(text)
  } catch (e) {
    if (e instanceof CsvError) throw e
    throw new CsvError('Unable to read the file. Choose a UTF-8 CSV.')
  }
}
