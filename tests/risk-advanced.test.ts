import { describe, expect, it, vi } from 'vitest'
import type { Bar, Position } from '../shared/model.ts'
import {
  betaDates,
  dailyCloses,
  betaExposure,
  regression,
  collectHistory,
  BadBenchmark,
  BETA_PACE_MS,
  historyPlan,
  underlying,
  exposure,
  groupRisk,
} from '../src/tools/risk.ts'
const at = Date.parse('2026-12-17T20:42:00Z') / 1000
const dates = betaDates(at, 21)
const bar = (date: string, close: number): Bar => ({
  time: Date.parse(date + 'T12:00Z') / 1000,
  close,
  open: close,
  high: close,
  low: close,
  volume: null,
})
function bars(slope = 1) {
  let close = 100
  return dates.map((d, i) => bar(d, (close *= 1 + ((i % 3) - 1) * 0.01 * slope)))
}
const history = (slope = 1) => dailyCloses(bars(slope), dates)
const base = history()
const row = (
  symbol: string,
  marketValue: number,
  type = 'EQUITY',
  dayPnl: number | null = 7,
): Position => ({
  symbol,
  type,
  marketValue,
  quantity: 10,
  openPnl: 5,
  averageCost: 42,
  last: 50,
  dayPnl,
})
const risk = (...positions: Position[]) => exposure(positions, -5).rows
const positions = risk(row('NVDA', 1000), row('QQQ', -400, 'ETF'))
const signal = () => new AbortController().signal

describe('risk aggregation and security types', () => {
  it('groups signed stock and OCC premium exposure while preserving gross and missing day values', () => {
    const rows = risk(
      row('NVDA', 300),
      row('NVDA  270115C00150000', -200, 'OPTION', null),
      row('AMD', 100),
      row('UNKNOWN', 50),
    )
    expect(groupRisk(rows, 'underlying')[0]).toMatchObject({
      name: 'NVDA',
      net: 100,
      gross: 500,
      move: -5,
      day: null,
      open: 10,
    })
    expect(groupRisk(rows, 'category').map((b) => b.name)).toEqual(['Semiconductors', 'Other'])
    expect(groupRisk(rows, 'type').map((b) => b.net)).toEqual([450, -200])
    expect(exposure(rows, -5).day).toBeNull()
    expect(underlying(risk(row('NVDA1270115C00150000', 250, 'OPTION'))[0])).toBe('NVDA1270115C00150000')
    expect(underlying(risk(row('NVDA270230C00150000', 250, 'OPTION'))[0])).toBe('NVDA270230C00150000')
  })
  it('plans only named equity histories with a deduplicated benchmark and fixed cap', () => {
    const rows = risk(
      row('AMD', 900),
      row('AMD', 800),
      row('SPY', 700),
      row('SPX', 600),
      row('QQQ', 500, 'UNKNOWN'),
      row('X', 400, 'OPTION'),
    )
    expect(historyPlan(rows, 'SPY')).toEqual(['SPY', 'AMD'])
    expect(historyPlan(rows, 'BAD')).toEqual([])
    expect(historyPlan(risk(row('AMD', 900, 'OPTION')), 'SPY')).toEqual([])
    const many = risk(...Array.from({ length: 100 }, (_, i) => row('A' + i, i)))
    const planned = historyPlan(many, 'SPY')
    expect(planned).toHaveLength(30)
    expect(planned.slice(0, 3)).toEqual(['SPY', 'A99', 'A98'])
  })
})

describe('matched daily beta', () => {
  it('uses completed regular sessions even on holidays and early closes', () => {
    expect(dates).toHaveLength(22)
    expect(dates.at(-1)).toBe('2026-12-16')
    expect(dates).not.toContain('2026-11-26')
    expect(betaDates(Date.parse('2026-11-27T17:59Z') / 1000, 63).at(-1)).toBe('2026-11-25')
    expect(betaDates(Date.parse('2026-11-27T18:00Z') / 1000, 63).at(-1)).toBe('2026-11-27')
    expect(betaDates(NaN, 63)).toEqual([])
  })
  it('rejects duplicate days and missing endpoints without bridging gaps or merging the active day', () => {
    const fixture = bars(2)
    const stock = dailyCloses([...fixture, fixture[5], bar('2026-12-17', 800)].reverse(), dates)
    expect(stock.size).toBe(21)
    expect(stock.has(dates[5])).toBe(false)
    const model = regression(dates, base, stock)
    expect(model.n).toBe(19)
    expect(model.beta).toBeCloseTo(2)
    expect(model.r2).toBeCloseTo(1)
    const benchmark = history()
    benchmark.delete(dates[12])
    expect(regression(dates, benchmark, stock).n).toBe(17)
    stock.delete(dates[15])
    expect(regression(dates, benchmark, stock)).toMatchObject({
      n: 15,
      beta: null,
      reason: 'Insufficient overlap',
    })
  })
  it('withholds estimates for flat benchmark, stale close and invalid prices', () => {
    const stale = history()
    stale.delete(dates.at(-1)!)
    expect(regression(dates, base, stale)).toMatchObject({
      n: 20,
      beta: null,
      reason: 'Missing latest close',
    })
    expect(regression(dates, history(0), base)).toMatchObject({ beta: null, reason: 'Flat benchmark' })
    expect(dailyCloses([bar(dates[1], -5), bar(dates[2], NaN), bar(dates[3], 0)], dates).size).toBe(0)
  })
  it('handles inverse betas, shorts, and incomplete portfolios without fabricating totals', () => {
    const snapshot = {
      benchmark: 'SPY',
      prices: new Map([
        ['SPY', base],
        ['NVDA', history(2)],
        ['QQQ', history(-0.5)],
      ]),
      dates,
    }
    const result = betaExposure(positions, snapshot)
    expect(result.dollars).toBeCloseTo(2200)
    expect(result.shares).toBeCloseTo(2200 / base.get(dates.at(-1)!)!)
    const mixed = betaExposure(
      [...positions, ...risk(row('QQQ', -100, 'OPTION'), row('S', 300))],
      snapshot,
    )
    expect(mixed.dollars).toBeNull()
    expect(mixed.shares).toBeNull()
    expect(mixed.coverage).toBeCloseTo(1400 / 1800)
    expect(mixed.details.find((d) => d.type === 'OPTION')?.reason).toBe('Unsupported instrument')
    expect(mixed.details.find((d) => d.symbol === 'S')?.reason).toBe('Outside request limit')
  })
})

describe('bounded, user-started history collection', () => {
  it('stops after the first failed request and discards in-flight canceled responses', async () => {
    const load = vi.fn(async (symbol: string) => {
      if (symbol === 'NVDA') throw new Error('429')
      return { source: 'demo' as const, at, data: bars() }
    })
    await expect(
      collectHistory(positions, 'SPY', 21, 'demo', at, signal(), load, vi.fn()),
    ).rejects.toThrow('429')
    expect(load.mock.calls.map((c) => c[0])).toEqual(['SPY', 'NVDA'])
    const controller = new AbortController()
    const progress = vi.fn()
    await expect(
      collectHistory(
        positions,
        'SPY',
        21,
        'demo',
        at,
        controller.signal,
        async () => {
          controller.abort()
          return { source: 'demo', at, data: bars() }
        },
        progress,
      ),
    ).rejects.toThrow()
    expect(progress).not.toHaveBeenCalled()
  })
  it('rejects mixed sources and skips all stock requests if the benchmark is stale', async () => {
    await expect(
      collectHistory(
        positions,
        'SPY',
        21,
        'demo',
        at,
        signal(),
        async () => ({ source: 'aries', at, data: bars() }),
        vi.fn(),
      ),
    ).rejects.toThrow(/Invalid/)
    const load = vi.fn(async () => ({ source: 'demo' as const, at, data: bars().slice(0, -1) }))
    await expect(
      collectHistory(positions, 'SPY', 21, 'demo', at, signal(), load, vi.fn()),
    ).rejects.toBeInstanceOf(BadBenchmark)
    expect(load).toHaveBeenCalledOnce()
  })
  it('paces connected requests across cancellation and restart with no automatic follow-up', async () => {
    vi.useFakeTimers()
    try {
      const load = vi.fn(async () => ({ source: 'aries' as const, at, data: bars() }))
      const controller = new AbortController()
      const first = collectHistory(positions, 'SPY', 21, 'aries', at, controller.signal, load, vi.fn())
      await vi.advanceTimersByTimeAsync(100)
      expect(load).toHaveBeenCalledOnce()
      controller.abort()
      await expect(first).rejects.toThrow()
      const second = collectHistory(positions, 'SPY', 21, 'aries', at, signal(), load, vi.fn())
      await vi.advanceTimersByTimeAsync(BETA_PACE_MS - 101)
      expect(load).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(BETA_PACE_MS * 2 + 1)
      expect((await second).prices.size).toBe(3)
      expect(load).toHaveBeenCalledTimes(4)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })
})
