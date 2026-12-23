import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoChain } from '../src/fixtures/demo.ts'
import type { HistoryResponse, HistoryDay } from '../shared/optionHistory.ts'
import {
  historyLeg,
  historyDelay,
  listedSeries,
  strategyIssue,
  priceHistoryLeg,
  compareStrategy,
  historyMatches,
  readHistoryStrategy,
  type HistoryLeg,
} from '../src/desktop/historyStrategy.ts'

const today = '2026-12-17'
const long: HistoryLeg = {
  ...historyLeg('NVDA261218C00185000', 'Long', 'Listed', 100, today),
  quantity: '2',
  fee: '0.65',
}
const short: HistoryLeg = {
  ...historyLeg('NVDA261224C00190000', 'Short', 'Manual', 50, today, long),
  fee: '0.35',
}
const legs = [long, short]
function day(date: string, price: number): HistoryDay {
  const time = Date.parse(date + 'T20:58:00Z')
  return {
    date,
    bar: {
      status: 'ready',
      data: { open: price - 0.25, close: price, low: price - 0.5, high: price + 0.5, volume: 12 },
    },
    trade: { status: 'ready', data: { price: price - 0.02, size: 4, time } },
    quote: {
      status: 'ready',
      data: { bid: price - 0.1, ask: price + 0.1, bidSize: 4, askSize: 4, time: time - 2000 },
    },
  }
}
const history = (leg: HistoryLeg): HistoryResponse => ({
  source: 'aries',
  contract: leg.code,
  from: leg.from,
  to: leg.to,
  checked: Date.parse('2026-12-17T20:00:00Z') / 1000,
  days: leg.from === leg.to ? [day(leg.from, 2)] : [day(leg.from, 2), day(leg.to, 3)],
})
const signal = () => new AbortController()
const progress = () => {}
afterEach(() => vi.useRealTimers())
describe('dated multi-leg option history', () => {
  it('prices a mixed-expiry ratio and deducts two per-side fees per contract', () => {
    const result = compareStrategy(legs, legs.map(history), 'aries', today)!
    expect(result.totals).toMatchObject({ entryCash: -300, exitCash: 450, gross: 150, net: 146.7 })
    expect(result.totals?.fees).toBeCloseTo(3.3)
    expect(result.rows[0].values?.net).toBeCloseTo(197.4)
    expect(result.rows[1].values?.net).toBeCloseTo(-50.7)
    const extra = legs.map((l) => ({ ...l, code: l.code.replace('C', 'P') }))
    const four = [...legs, ...extra]
    expect(compareStrategy(four, four.map(history), 'aries', today)?.totals?.net).toBeCloseTo(293.4)
  })
  it('prices the correct side and changes the exit direction when a leg is reversed', () => {
    for (const leg of legs) {
      const reply = history(leg)
      const opts: HistoryLeg = { ...leg, basis: 'Bid / ask', quantity: '6' }
      const r = priceHistoryLeg(opts, reply, 'aries', today).values!
      expect(r.entry).toBe(leg.direction === 'Long' ? 2.1 : 1.9)
      expect(r.exit).toBe(leg.direction === 'Long' ? 2.9 : 3.1)
      expect(r.smallSize).toBe(true)
      reply.days[0].quote.data!.askSize = 0
      expect(priceHistoryLeg(opts, reply, 'aries', today).values === null).toBe(leg.direction === 'Long')
      reply.days[0].quote.data!.bid = 2.2
      expect(priceHistoryLeg(opts, reply, 'aries', today).issue).toContain('Crossed')
    }
  })
  it('requires a matching complete sample for every leg and every basis', () => {
    const restrict = history(short)
    restrict.days[1].bar = { status: 'restricted', data: null }
    const result = compareStrategy(legs, [history(long), restrict], 'aries', today)!
    expect(result.rows[0].values).not.toBeNull()
    expect(result.rows[1].issue).toContain('Exit · ' + short.to + ' · Access restricted')
    expect(result.totals).toBeNull()
    const mixed: HistoryLeg[] = [long, { ...short, basis: 'Trade to trade' }]
    expect(compareStrategy(mixed, [history(long), restrict], 'aries', today)!.totals?.gross).toBeCloseTo(
      150,
    )
    expect(compareStrategy(legs, [history(long)], 'aries', today)).toBeNull()
    expect(compareStrategy(legs, [history(short), history(long)], 'aries', today)?.totals).toBeNull()
    expect(compareStrategy(legs, legs.map(history), 'demo', today)?.totals).toBeNull()
  })
  it('rejects wrong dates, malformed bars, intraday timestamps outside the selected New York session date and future marks', () => {
    const valid = history(long)
    expect(historyMatches(valid, 'aries', long)).toBe(true)
    for (const patch of [
      { from: short.to },
      { contract: short.code },
      { days: [...valid.days, valid.days[1]] },
      { checked: Date.parse(long.to + 'T20:00:00Z') / 1000 },
      { days: valid.days.slice().reverse() },
    ])
      expect(historyMatches({ ...valid, ...patch }, 'aries', long)).toBe(false)
    const invalid = history(long)
    invalid.days[0].bar.data!.high = 1
    expect(historyMatches(invalid, 'aries', long)).toBe(false)
    const shifted = history(long)
    shifted.days[1].quote.data!.time = Date.parse(long.to + 'T02:00:00Z')
    expect(historyMatches(shifted, 'aries', long)).toBe(false)
    const badTrade = history(long)
    badTrade.days[0].trade.data!.price = Infinity
    expect(historyMatches(badTrade, 'aries', long)).toBe(false)
    const malformed = history(long)
    malformed.days[0].bar = undefined as never
    expect(historyMatches(malformed, 'aries', long)).toBe(false)
  })
  it('uses the correct prior session, handles adjusted roots and requires an explicit manual multiplier', () => {
    const manual = historyLeg('O:NVDA1261211P00175000', 'Short', 'Manual', null, today, long)
    expect(manual.to).toBe('2026-12-11')
    expect(manual.from).toBe('2026-12-10')
    expect(manual.multiplier).toBe('')
    expect(strategyIssue([long, manual], 'aries', today)).toContain('multiplier')
    const option = demoChain('NVDA', '2026-12-18')[0]
    expect(listedSeries(option)?.code).toBe(option.symbol)
    expect(listedSeries({ ...option, strike: option.strike + 1 })).toBeNull()
    expect(listedSeries({ ...option, type: option.type === 'call' ? 'put' : 'call' })).toBeNull()
    expect(listedSeries({ ...option, expiration: '2026-12-17' })).toBeNull()
    const same: HistoryLeg = { ...long, to: long.from, basis: 'Open to close' }
    expect(priceHistoryLeg(same, history(same), 'aries', today).values?.gross).toBe(50)
    expect(
      priceHistoryLeg({ ...same, basis: 'Bid / ask' }, history(same), 'aries', today).values,
    ).toBeNull()
  })
  it('guards dates, quantities, multipliers, series count and fee bounds before any request', async () => {
    const read = vi.fn(async () => history(long))
    for (const list of [
      [long],
      [long, long],
      [...legs, ...legs, long],
      ...[
        { to: today },
        { from: '2026-12-13' },
        { from: '2026-12-16', to: '2026-12-15' },
        { quantity: '1.5' },
        { quantity: '0' },
        { multiplier: '1e2' },
        { fee: '-1' },
        { fee: '' },
        { fee: 'Infinity' },
        { fee: '10001' },
        { code: 'NVDA261204C00185000' },
      ].map((patch) => [long, { ...short, ...patch }]),
    ]) {
      await expect(readHistoryStrategy(list, signal().signal, read, progress, today)).rejects.toThrow()
    }
    expect(read).not.toHaveBeenCalled()
  })
  it('paces specific contract requests in sequence and never asks for intervening dates', async () => {
    vi.useFakeTimers()
    const paths: string[] = []
    const run = readHistoryStrategy(
      legs,
      signal().signal,
      async (path) => {
        paths.push(path)
        return history(legs[paths.length - 1])
      },
      progress,
      today,
    )
    await vi.advanceTimersByTimeAsync(historyDelay - 1)
    expect(paths).toEqual([
      'option-history?contract=' + long.code + '&from=' + long.from + '&to=' + long.to,
    ])
    await vi.advanceTimersByTimeAsync(1)
    expect(paths).toHaveLength(2)
    expect((await run).map((r) => r.contract)).toEqual(legs.map((l) => l.code))
  })
  it('stops on cancellation during a wait or while the first response is in flight', async () => {
    vi.useFakeTimers()
    for (const early of [true, false]) {
      const controller = signal()
      const read = vi.fn(async () => {
        if (early) controller.abort()
        return history(long)
      })
      const run = readHistoryStrategy(legs, controller.signal, read, progress, today)
      const outcome = expect(run).rejects.toMatchObject({ name: 'AbortError' })
      if (!early) {
        await vi.advanceTimersByTimeAsync(50)
        controller.abort()
      }
      await outcome
      expect(read).toHaveBeenCalledTimes(1)
    }
  })
  it('stops after a rate failure or unexpected identity without displaying a partial result', async () => {
    for (const wrong of [false, true]) {
      const read = vi.fn(async () => {
        if (wrong) return history(short)
        throw Error('Rate limit reached')
      })
      await expect(readHistoryStrategy(legs, signal().signal, read, progress, today)).rejects.toThrow(
        wrong ? 'Unexpected history' : 'Rate limit',
      )
      expect(read).toHaveBeenCalledTimes(1)
    }
  })
})
