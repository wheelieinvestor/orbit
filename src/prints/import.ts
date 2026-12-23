import type { Print } from '../../shared/stream.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { validPrint } from './bars.ts'

export const fileLimit = 4 * 1024 * 1024
export const rowLimit = 30000
export const schema = 'symbol,time,price,size,exchange,sequence'
const positive = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,8})?$/
function parseTime(raw: string) {
  if (/^\d{13}$/.test(raw)) return Number(raw)
  if (!/^20\d\d-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?Z$/.test(raw)) return NaN
  const ms = Date.parse(raw)
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(raw.slice(0, 19)) ? ms : NaN
}
export function readPrints(text: string, symbol: string): Print[] {
  if (text.length > fileLimit) throw Error('Use a CSV file up to 4 MB.')
  const lines = text.trim().split(/\r?\n/)
  if (lines[0] !== schema) throw Error('Check the six column names and order in the file guide.')
  if (lines.length < 2 || lines.length > rowLimit + 1) throw Error('Import 1 to 30,000 executions.')
  const ids = new Set<string>()
  const out: Print[] = []
  let prior = '',
    day = ''
  for (let i = 1; i < lines.length; i++) {
    const error = (reason: string) => new Error('Row ' + (i + 1) + ' · ' + reason)
    const values = lines[i].split(',')
    if (values.length !== 6) throw error('Use six fields per execution.')
    const [ticker, stamp, price, size, exchange, sequence] = values
    if (!isSymbol(ticker) || ticker !== symbol) throw error('The symbol must match ' + symbol + '.')
    const row: Print = {
      type: 'print',
      symbol,
      time: parseTime(stamp),
      price: Number(price),
      size: Number(size),
      exchange,
      sequence,
      tick: null,
    }
    if (!positive.test(price) || !positive.test(size) || !validPrint(row))
      throw error('Invalid trade. Check the time, price, size, venue and sequence.')
    if (ids.has(sequence)) throw error('Duplicate sequence.')
    if (i > 1 && out[i - 2].time > row.time) throw error('Sort rows by time, earliest first.')
    const minute = String(Math.floor(row.time / 60000))
    if (prior !== minute) {
      prior = minute
      const next = tradingDay(row.time / 1000)
      if (day && next !== day) throw error('Import one Eastern date at a time.')
      day = next
    }
    ids.add(sequence)
    out.push(row)
  }
  return out
}

export function samplePrints(symbol: string, quote: number | null | undefined, at: number) {
  const last = quote && quote > 0 ? quote : 100
  const count = 1686
  const rows: Print[] = []
  let seed = Array.from(symbol).reduce((n, c) => n * 31 + c.charCodeAt(0), 17) >>> 0
  function roll() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const scale = Math.max(0.005, Math.min(0.08, last * 0.00015))
  let price = last
  const end = at * 1000
  for (let i = 0; i < count; i++) {
    price = Math.max(last * 0.7, price + (roll() - 0.49 + Math.sin(i * 0.022) * 0.092) * scale * 2)
    const value = Math.round(price * 10000) / 10000
    rows.push({
      type: 'print',
      symbol,
      time: end - (count - i) * 175 + Math.floor(roll() * 154),
      price: value,
      size: [10, 25, 50, 100, 100, 100, 125, 200, 300][Math.floor(roll() * 9)],
      exchange: 'DEMO',
      sequence: String(i + 1),
      tick: null,
    })
  }
  return rows
}
