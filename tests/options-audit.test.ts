import { describe, expect, it } from 'vitest'
import { demoBars, demoChain, DEMO_TIME } from '../src/fixtures/demo.ts'
import { activity, historyStatistics, hvPeriods } from '../src/options/statistics.ts'
import { seriesRows, createLeg, MAX_LEGS, applyQuote } from '../src/options/chain.ts'
import { fillTerms, parseLedger, quoteSpread } from '../src/options/paper.ts'
import { expirationTime } from '../src/options/payoff.ts'
import type { Bar, OptionContract } from '../shared/model.ts'

const expiry = '2026-12-18'
const contracts = demoChain('NVDA', expiry)
const call = contracts.find((c) => c.type === 'call' && c.strike === 185)!
const put = contracts.find((c) => c.type === 'put' && c.strike === 185)!
const days = demoBars('NVDA', '1d', 'regular')
const analyze = (bars: Bar[]) => historyStatistics(bars, DEMO_TIME, DEMO_TIME, 20)!
const clock = (text: string) => Date.parse(text) / 1000
const date = (bar: Bar) => new Date(bar.time * 1000).toISOString().slice(0, 10)

describe('selected expiry statistics', () => {
  it('counts reported volume independently of interest and buckets current absolute deltas with an unknown group', () => {
    const stats = activity([
      {
        strike: 185,
        call: { ...call, volume: 0, openInterest: null, delta: 0.2 },
        put: { ...put, volume: 3, delta: -0.8 },
      },
      {
        strike: 186,
        call: { ...call, volume: 10, delta: 0.4, openInterest: 1 },
        put: { ...put, volume: 1, delta: -1 },
      },
      {
        strike: 187,
        call: { ...call, volume: null, openInterest: 3 },
        put: { ...put, volume: 2, delta: 0.3 },
      },
      {
        strike: 188,
        call: { ...call, volume: 4, delta: null, openInterest: 0 },
        put: { ...put, volume: 5, delta: -0.6 },
      },
      {
        strike: 189,
        call: { ...call, volume: 7, delta: 0.19, openInterest: 2 },
        put: { ...put, volume: 2, delta: -0.2 },
      },
    ])
    expect(stats.calls.volume).toEqual({ total: 21, reported: 4 })
    expect(stats.calls.interest).toEqual({ total: 6, reported: 4 })
    expect(stats.puts.volume).toEqual({ total: 13, reported: 5 })
    expect(stats.all.volume).toEqual({ total: 34, reported: 9 })
    expect(stats.all.buckets).toEqual([7, 2, 10, 5, 4, 6])
  })
  it('displays no fabricated zero when every volume is unavailable and ignores ambiguous deliverables', () => {
    const { rows, ambiguous } = seriesRows(
      [call, { ...call, symbol: 'other' }, { ...put, volume: null }],
      'NVDA',
      expiry,
    )
    expect(ambiguous).toBe(1)
    const stats = activity(rows)
    expect(stats.calls.count).toBe(0)
    expect(stats.puts.volume.total).toBeNull()
    expect(stats.all.buckets.every((n) => n === null)).toBe(true)
    expect(
      activity([{ strike: 185, call: { ...call, volume: Infinity }, put: { ...put, volume: -1 } }]).all
        .volume.total,
    ).toBeNull()
  })
  it('reconciles snapshot buckets to reported activity over the whole chain', () => {
    const stats = activity(seriesRows(contracts, 'NVDA', expiry).rows)
    for (const side of [stats.all, stats.calls, stats.puts]) {
      expect(side.buckets.reduce<number>((n, v) => n + (v ?? 0), 0)).toBe(side.volume.total)
      expect(side.volume.reported).toBe(side.count)
    }
    expect(stats.all.count).toBe(contracts.length)
  })
})

describe('historical volatility and relative stock volume', () => {
  it('uses the previous 20 completed log returns, sample variance, 252 sessions and no forming prices', () => {
    const bars = days
      .slice(-22)
      .map((b, i) => ({ ...b, close: i === 21 ? 1e5 : i % 2 ? 100 * Math.exp(0.01) : 100 }))
    const result = analyze(bars)
    expect(result.hv).toBeCloseTo(0.01 * Math.sqrt((252 * 20) / 19), 11)
    expect(result.through).toBe('2026-12-16')
    expect(result.rank).toBeNull()
    expect(result.low).toBeNull()
    expect(analyze(bars.slice(0, -1)).hv).toBe(result.hv)
    expect(analyze(bars.slice(1)).hv).toBeNull()
  })
  it.each(hvPeriods)(
    'covers the full 52 calendar weeks of %d-session HV without inventing ranges',
    (period) => {
      const stats = historyStatistics(days, DEMO_TIME, DEMO_TIME, period)!
      const values = stats.points.map((p) => p.value!)
      expect(stats.seen).toBeGreaterThan(240)
      expect(stats.seen).toBeLessThan(254)
      expect(stats.seen).toBe(stats.points.length)
      expect(stats.high).toBe(Math.max(...values))
      expect(stats.low).toBe(Math.min(...values))
      expect(stats.rank).toBeCloseTo((stats.hv! - stats.low!) / (stats.high! - stats.low!))
      const oldGap = days.filter((_, i) => i !== days.length - 155)
      const partial = historyStatistics(oldGap, DEMO_TIME, DEMO_TIME, period)!
      expect(partial.hv).toBe(stats.hv)
      expect(partial.rank).toBeNull()
      expect(partial.high).toBeNull()
    },
  )
  it('suppresses HV on a missing, duplicate, or invalid recent close and the rank for a flat series', () => {
    expect(analyze(days.filter((b) => date(b) !== '2026-12-16')).hv).toBeNull()
    expect(analyze([...days, days.at(-3)!]).hv).toBeNull()
    expect(analyze(days.map((b, i) => (i === days.length - 4 ? { ...b, close: 0 } : b))).hv).toBeNull()
    const flat = analyze(days.map((b) => ({ ...b, close: 5 })))
    expect(flat.hv).toBe(0)
    expect(flat.low).toBe(0)
    expect(flat.rank).toBeNull()
  })
  it('does not convert a pre-close observation to a completed close after the bell, including early closes', () => {
    const closed = clock('2026-12-17T21:00:00Z')
    const old = historyStatistics(days, closed, DEMO_TIME, 30)!
    expect(old.hv).toBeNull()
    expect(old.relative).toBeNull()
    expect(historyStatistics(days, closed, closed, 30)!.hv).not.toBeNull()
    const early = clock('2026-11-27T18:00:00Z')
    expect(historyStatistics(days, early - 1, early - 1, 30)!.through).toBe('2026-11-25')
    expect(historyStatistics(days, early, early, 30)!.through).toBe('2026-11-27')
    expect(historyStatistics(days, early, early - 1, 30)!.hv).toBeNull()
  })
  it('requires five full prior sessions and treats a zero and missing volume differently', () => {
    const data = days.slice(-6).map((b, i) => ({ ...b, volume: i === 5 ? 600 : i * 100 }))
    expect(analyze(data)).toMatchObject({
      intraday: true,
      volumeDate: '2026-12-17',
      mean: 200,
      relative: 3,
    })
    expect(analyze(data.slice(1)).relative).toBeNull()
    expect(analyze(data.map((b, i) => (i === 2 ? { ...b, volume: null } : b))).relative).toBeNull()
    expect(analyze(data.map((b, i) => (i === 5 ? { ...b, volume: 0 } : b))).relative).toBe(0)
    expect(analyze(data.map((b) => ({ ...b, volume: 0 }))).relative).toBeNull()
    expect(historyStatistics(data, NaN, DEMO_TIME, 30)).toBeNull()
  })
})

describe('paper option execution terms', () => {
  const leg = createLeg(call, 'buy')!
  it('insists on matching deliverables on both sides of a frozen quote', () => {
    for (const side of ['buy', 'sell'] as const) {
      expect(applyQuote([leg], { ...call, multiplier: 50 }, side)).toBeNull()
      expect(applyQuote([leg], { ...call, multiplier: null }, side)).toBeNull()
      expect(applyQuote([leg], call, side)).not.toBeNull()
      const unknown = { ...call, multiplier: null }
      const assumed = createLeg(unknown, 'buy')!
      expect(applyQuote([assumed], unknown, side)).not.toBeNull()
      expect(applyQuote([assumed], { ...call, multiplier: 10 }, side)).toBeNull()
    }
  })
  const quote = (contract: OptionContract, at = DEMO_TIME) =>
    quoteSpread([leg], new Map([[call.symbol, contract]]), 'NVDA', expiry, 'aries', at)
  it('rejects unverified multipliers and invalid sides, quantity, timestamps, over-sized books and expired quotes', () => {
    const book = new Map([[call.symbol, call]])
    expect(quote(call, DEMO_TIME + 15)).not.toBeNull()
    expect(quote(call, DEMO_TIME + 16)).toBeNull()
    expect(quote({ ...call, askTime: DEMO_TIME - 0.25 })).toBeNull()
    for (const patch of [
      { multiplier: 0 },
      { multiplier: 1.5 },
      { strike: -1 },
      { quantity: 0 },
      { side: 'open' },
    ]) {
      const changed = { ...call, ...patch }
      expect(
        quoteSpread(
          [{ ...leg, ...patch } as typeof leg],
          new Map([[call.symbol, changed]]),
          'NVDA',
          expiry,
          'demo',
          DEMO_TIME,
        ),
      ).toBeNull()
    }
    const tooMany = contracts
      .filter((c) => c.ask && c.bid && c.bid > 0 && c.multiplier)
      .slice(0, MAX_LEGS + 1)
    tooMany.forEach((c) => book.set(c.symbol, c))
    expect(
      quoteSpread(
        tooMany.map((c) => createLeg(c, 'buy')!),
        book,
        'NVDA',
        expiry,
        'demo',
        DEMO_TIME,
      ),
    ).toBeNull()
  })
  it('requires another review for different fills and rejects impossible closing dates', () => {
    const fill = quote(call)!
    expect(fillTerms(fill)).not.toBe(fillTerms(quote({ ...call, ask: call.ask! + 0.01 })))
    const item = { id: 'a', underlying: 'NVDA', opened: DEMO_TIME, expiry, legs: fill.fills }
    expect(parseLedger([item])).toHaveLength(1)
    expect(parseLedger([{ ...item, exit: { at: expirationTime(expiry), net: 0 } }])).toEqual([])
    expect(parseLedger([{ ...item, legs: [{ ...leg, assumedMultiplier: true }] }])).toEqual([])
  })
})
