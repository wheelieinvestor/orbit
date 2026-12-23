import { isSymbol } from '../../shared/symbols.ts'
import { benchmarks } from '../lib/store.ts'

export const maxHeaderQuotes = 12
export interface HeaderConfig {
  symbols: string[]
  change: 'percent' | 'net' | 'both'
  sparks: boolean
}
export function readHeader(value: unknown): HeaderConfig {
  const v = value as Partial<HeaderConfig> | null
  const symbols = Array.isArray(v?.symbols)
    ? [...new Set(v.symbols.slice(0, maxHeaderQuotes).filter(isSymbol))]
    : []
  return {
    symbols: symbols.length ? symbols : [...benchmarks],
    change: v?.change === 'percent' || v?.change === 'net' ? v.change : 'both',
    sparks: v?.sparks !== false,
  }
}
export function reorderHeader(symbols: string[], from: string, to: string) {
  const a = symbols.indexOf(from),
    b = symbols.indexOf(to)
  if (a < 0 || b < 0 || a === b) return symbols
  const next = [...symbols]
  next.splice(a, 1)
  next.splice(b, 0, from)
  return next
}
export function headerProblem(symbols: string[], symbol: string, edit?: string) {
  if (!edit && symbols.length >= maxHeaderQuotes) return 'Remove a quote before adding another.'
  if (!isSymbol(symbol)) return 'Enter a ticker such as SPY or BRK.B.'
  if (symbols.includes(symbol) && symbol !== edit) return symbol + ' is already on your strip.'
  return ''
}
