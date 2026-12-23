import { historyDate } from '../../shared/optionHistory.ts'

type Resource = 'bars' | 'expirations' | 'quotes' | 'chain'
const quoteFields = [
  'last',
  'bid',
  'ask',
  'bidSize',
  'askSize',
  'previousClose',
  'volume',
  'open',
  'high',
  'low',
]
const optionFields = [
  'last',
  'bid',
  'ask',
  'volume',
  'openInterest',
  'iv',
  'delta',
  'gamma',
  'theta',
  'vega',
  'multiplier',
]
function numericFields(row: Record<string, unknown>, fields: string[]) {
  for (const field of fields) if (row[field] != null && !Number.isFinite(row[field])) return false
  for (const t of [row.lastTime, row.bidTime, row.askTime]) {
    if (t != null && (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > 253402300799))
      return false
  }
  return true
}

// Reject an invalid batch before another tool can reuse it. Missing rows and
// individual null fields are normal. Never infer an identity from list order.
export function verifyMarketData(resource: Resource, params: Record<string, string>, data: unknown) {
  if (resource === 'bars') {
    if (!Array.isArray(data)) throw Error('Chart data is unavailable. Try again.')
    return
  }
  if (!Array.isArray(data)) throw Error('Invalid market response. Refresh this panel.')
  if (resource === 'expirations') {
    if (!data.every(historyDate) || new Set(data).size !== data.length)
      throw Error('Could not verify the listed expirations. Refresh this panel.')
    return
  }
  if (resource === 'quotes') {
    const requested = new Set(params.symbols.split(','))
    for (const row of data) {
      if (
        !row ||
        !requested.delete(row.symbol) ||
        !numericFields(row, quoteFields) ||
        (row.closeDate != null && !historyDate(row.closeDate))
      )
        throw Error('Could not verify the quote list. Refresh this panel.')
    }
    return
  }
  for (const row of data) {
    if (
      !row ||
      row.underlying !== params.symbol ||
      row.expiration !== params.expiration ||
      typeof row.symbol !== 'string' ||
      !row.symbol.trim() ||
      (row.type !== 'call' && row.type !== 'put') ||
      !Number.isFinite(row.strike) ||
      row.strike <= 0 ||
      !numericFields(row, optionFields)
    )
      throw Error('Could not verify this option chain. Refresh this panel.')
  }
}
