import type { OptionContract, Source } from '../../shared/model.ts'
import { parseSeries } from '../../shared/optionHistory.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { createLeg, positive } from './chain.ts'
import { expirationTime, type Direction } from './payoff.ts'

export const channelNumbers = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const
export type Channel = (typeof channelNumbers)[number]
export type SendColumn = `send${Channel}`
export const sendColumn = (n: Channel): SendColumn => `send${n}`
export const sendColumns = channelNumbers.map(sendColumn)
export const sendLabels = Object.fromEntries(
  channelNumbers.map((n) => [sendColumn(n), ['Send ' + n, 'Send to [' + n + ']']]),
) as Record<SendColumn, [string, string]>
export const isSendColumn = (v: unknown): v is SendColumn =>
  typeof v === 'string' && sendColumns.some((s) => s === v)
export const columnNumber = (v: SendColumn) => Number(v.slice(4)) as Channel
const colors = [
  '#ff8989',
  '#f1bf67',
  '#88d698',
  '#85b9ff',
  '#eb93cc',
  '#63d3df',
  '#ffc6a2',
  '#dedc84',
  '#cbb0ff',
]
export const color = (n: Channel) => colors[n - 1]
export interface ContractTarget {
  code: string
  underlying: string
  strike: number
  expiration: string
  type: OptionContract['type']
  multiplier: number | null
}
export type Targets = Partial<Record<Channel, ContractTarget>>

const weekly: Record<string, string> = {
  SPX: 'SPXW',
  XSP: 'XSPW',
  NDX: 'NDXP',
  RUT: 'RUTW',
  VIX: 'VIXW',
}
// Only the instrument identity crosses views. Each recipient must establish
// its own exact match against its active chain. Never copy prices or orders.
export function target(c: OptionContract): ContractTarget | null {
  const series = parseSeries(c.symbol)
  if (
    !series ||
    !isSymbol(c.underlying) ||
    (series.root !== c.underlying && weekly[c.underlying] !== series.root) ||
    series.code !== c.symbol ||
    series.expiry !== c.expiration ||
    series.strike !== c.strike ||
    series.right.toLowerCase() !== c.type ||
    (c.multiplier !== null &&
      (!positive(c.multiplier) || !Number.isSafeInteger(c.multiplier) || c.multiplier > 1e6))
  )
    return null
  return {
    code: c.symbol,
    underlying: c.underlying,
    strike: c.strike,
    expiration: c.expiration,
    type: c.type,
    multiplier: c.multiplier,
  }
}
export function receives(t: ContractTarget | undefined, c: OptionContract) {
  return (
    !!t &&
    t.code === c.symbol &&
    t.underlying === c.underlying &&
    t.strike === c.strike &&
    t.expiration === c.expiration &&
    t.type === c.type &&
    t.multiplier === c.multiplier
  )
}
export function exactQuote(
  t: ContractTarget,
  symbol: string,
  date: string,
  chain: Map<string, OptionContract>,
) {
  if (t.underlying !== symbol || t.expiration !== date) return null
  const c = chain.get(t.code)
  return c && receives(t, c) ? c : null
}
export function quoteLeg(t: ContractTarget, c: OptionContract, side: Direction, asOf: number) {
  if (
    !receives(t, c) ||
    !Number.isSafeInteger(asOf) ||
    asOf <= 0 ||
    asOf >= expirationTime(t.expiration)
  )
    return null
  const ts = side === 'buy' ? c.askTime : c.bidTime
  if (positive(ts) && (!Number.isSafeInteger(ts) || ts > asOf + 5)) return null
  return createLeg(c, side)
}

type Board = { targets: Targets; selected?: Channel }
export function contractBoard() {
  let board: Board = { targets: {} }
  const listeners = new Set<() => void>()
  function publish(next: Board) {
    board = next
    listeners.forEach((listener) => listener())
  }
  return {
    current: () => board,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    send(n: Channel, c: OptionContract) {
      const next = target(c)
      if (!next || !channelNumbers.includes(n)) return false
      publish({ selected: n, targets: { ...board.targets, [n]: next } })
      return true
    },
    clear(n: Channel, expected: ContractTarget) {
      if (board.targets[n] !== expected) return
      const targets = { ...board.targets }
      delete targets[n]
      publish({
        targets,
        selected: board.selected === n ? channelNumbers.find((i) => targets[i]) : board.selected,
      })
    },
    reset() {
      publish({ targets: {} })
    },
  }
}
export const boards: Record<Source, ReturnType<typeof contractBoard>> = {
  demo: contractBoard(),
  aries: contractBoard(),
  public: contractBoard(),
}
if (typeof window !== 'undefined')
  window.addEventListener('aries:disconnect', () => {
    boards.aries.reset()
    boards.public.reset()
  })
