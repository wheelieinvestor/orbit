import { demoComparison } from './comparison.ts'
import { demoActivity } from './activity.ts'
import { isSymbol, intervals, supportsExtended } from '../../shared/symbols.ts'
import type { Interval, MarketProvider } from '../../shared/model.ts'

function validDate(input: string) {
  const t = Date.parse(input)
  return (
    /^20\d\d-\d\d-\d\d$/.test(input) && Number.isFinite(t) && new Date(t).toISOString().startsWith(input)
  )
}
export async function readData(provider: MarketProvider, name: string, query: URLSearchParams) {
  if (query.get('source') !== 'demo' || query.getAll('source').length !== 1)
    throw new Error('Only simulated data is available.')
  const unique = (...args: string[]) =>
    [...query.keys()].length === args.length + 1 && args.every((key) => query.getAll(key).length === 1)
  if (name === 'comparison') return demoComparison(query)
  if (name === 'options-activity') return demoActivity(query)
  if (name === 'quotes' && unique('symbols')) {
    const symbols = Array.from(new Set((query.get('symbols') ?? '').split(',')))
    if (symbols.length <= 100 && symbols.every(isSymbol)) return provider.quotes(symbols)
  }
  const symbol = query.get('symbol')
  if (isSymbol(symbol)) {
    if (name === 'bars' && unique('symbol', 'interval', 'session')) {
      const interval = query.get('interval') as Interval
      const session = query.get('session')
      if (
        intervals.includes(interval) &&
        (session === 'regular' || (session === 'extended' && supportsExtended(symbol, interval)))
      )
        return provider.bars(symbol, interval, session)
    }
    if (name === 'expirations' && unique('symbol')) return provider.expirations(symbol)
    if (name === 'chain' && unique('symbol', 'expiration')) {
      const expiration = query.get('expiration')!
      if (validDate(expiration)) return provider.chain(symbol, expiration)
    }
  }
  throw new Error('Unsupported simulator request.')
}
