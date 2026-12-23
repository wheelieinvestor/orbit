import type { DataResponse, OptionContract, Source } from '../../shared/model.ts'
import { isSymbol, indices } from '../../shared/symbols.ts'
import { openDate } from '../../shared/sessions.ts'
import { get, marketUrl } from '../lib/data.ts'
import { emptyBook, type PaperBook } from '../broker/engine.ts'
import { createLeg, closestStrike, seriesRows } from '../options/chain.ts'
import { expirationTime } from '../options/payoff.ts'
import type { OptionLot } from '../options/paper.ts'
import type { Chains } from './model.ts'
const unavailable = () => new Error('Incomplete chain snapshot. Refresh the comparison.')
function verify<T>(value: DataResponse<T>, source: Source) {
  if (
    value?.source !== source ||
    !Number.isSafeInteger(value.at) ||
    value.at <= 0 ||
    !Array.isArray(value.data)
  )
    throw unavailable()
  return value.data
}
function symbolOnly(symbol: string) {
  if (!isSymbol(symbol) || indices.has(symbol)) throw unavailable()
}
export async function expirations(source: Source, symbol: string, signal: AbortSignal) {
  symbolOnly(symbol)
  const response = await get<DataResponse<string[]>>(
    marketUrl(source, 'expirations', { symbol }),
    signal,
  )
  signal.throwIfAborted()
  const data = verify(response, source)
  if (
    data.length > 1000 ||
    data.some((d) => typeof d !== 'string' || !Number.isFinite(expirationTime(d)))
  )
    throw unavailable()
  return [...new Set(data)].sort()
}
async function chain(source: Source, symbol: string, expiration: string, signal: AbortSignal) {
  signal.throwIfAborted()
  symbolOnly(symbol)
  if (!Number.isFinite(expirationTime(expiration)) || !openDate(expiration)) throw unavailable()
  const response = await get<DataResponse<OptionContract[]>>(
    marketUrl(source, 'chain', { symbol, expiration }),
    signal,
  )
  signal.throwIfAborted()
  const rows = verify(response, source)
  if (
    !rows.length ||
    rows.length > 4000 ||
    rows.some(
      (c) =>
        !c ||
        c.underlying !== symbol ||
        c.expiration !== expiration ||
        typeof c.symbol !== 'string' ||
        !c.symbol.trim() ||
        c.symbol.length > 96 ||
        !['call', 'put'].includes(c.type) ||
        !Number.isFinite(c.strike) ||
        c.strike <= 0,
    )
  )
    throw unavailable()
  return rows
}
export async function compare(
  source: Source,
  symbol: string,
  expiry: string,
  target: string,
  signal: AbortSignal,
): Promise<Chains> {
  if (target <= expiry || !Number.isFinite(expirationTime(target)) || !openDate(target))
    throw unavailable()
  // Sequential reads stop immediately on a missing grant, throttle or navigation.
  const held = await chain(source, symbol, expiry, signal)
  const next = await chain(source, symbol, target, signal)
  return { source, symbol, expiry, target, held, next }
}
export interface Example {
  book: PaperBook
  lots: OptionLot[]
  chains: Chains
  dates: string[]
}
export async function buildExample(at: number, spot: number, signal: AbortSignal): Promise<Example> {
  const symbol = 'NVDA'
  const dates = (await expirations('demo', symbol, signal)).filter(
    (d) => openDate(d) && expirationTime(d) > at,
  )
  if (dates.length < 2) throw unavailable()
  const [expiry, target] = dates
  const chains = await compare('demo', symbol, expiry, target, signal)
  const calls = seriesRows(chains.held, symbol, expiry).rows.filter(
    (row) => row.call?.multiplier === 100,
  )
  const c = calls[closestStrike(calls, spot)]?.call
  const leg = c && createLeg(c, 'sell', 1)
  if (!leg) throw unavailable()
  const lots = [{ id: 'example', underlying: symbol, expiry, legs: [leg], opened: at }]
  const book = emptyBook('demo')
  book.positions = [{ symbol, averageCost: spot, quantity: 100, realized: 0, reserved: 0 }]
  return { book, lots, chains, dates }
}
