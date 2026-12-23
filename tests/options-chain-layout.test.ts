import { describe, it, expect } from 'vitest'
import { DEMO_TIME, demoChain } from '../src/fixtures/demo.ts'
import { seriesRows } from '../src/options/chain.ts'
import { columnsFor, metricText, parseSettings, strikeWindow } from '../src/options/chainLayout.ts'
import { YEAR_SECONDS, expirationTime } from '../src/options/payoff.ts'
import { reviewState, strategies, strategyAt, type Plan } from '../src/options/strategyChain.ts'

const date = '2026-12-18'
const { rows } = seriesRows(demoChain('NVDA', date), 'NVDA', date)
const atm = rows.findIndex((r) => r.strike === 185)
const call = rows[atm].call!
const put = rows[atm].put!

describe('Chain layouts and strike windows', () => {
  it('uses side-specific breakevens, signed extrinsic and two positive quotes for derived premiums', () => {
    expect(metricText(call, 'breakeven', 184.72)).toBe('186.40')
    expect(metricText(put, 'breakeven', 184.72)).toBe('183.34')
    expect(metricText(put, 'move', 184.72)).toBe('-0.75%')
    expect(metricText(put, 'intrinsic', 184.72)).toBe('0.28')
    expect(metricText(call, 'extrinsic', 187)).toBe('-0.610')
    expect(metricText(call, 'mid', null)).toBe('1.39')
    expect(metricText(call, 'spreadPct', null)).toBe('1.4%')
    expect(metricText({ ...call, bid: call.ask }, 'spread', null)).toBe('0.00')
    expect(metricText({ ...call, volume: 0 }, 'ratio', null)).toBe('0.00')
    expect(metricText({ ...call, openInterest: 0 }, 'ratio', 184.72)).toBe('—')
    expect(metricText({ ...put, ask: 200 }, 'breakeven', 184.72)).toBe('—')
    for (const metric of ['intrinsic', 'extrinsic', 'move'] as const)
      expect(metricText(call, metric, null)).toBe('—')
    for (const bid of [null, 0, Infinity, 1.5]) {
      for (const metric of ['mid', 'spread', 'spreadPct', 'breakeven', 'extrinsic', 'move'] as const)
        expect(metricText({ ...call, bid }, metric, 184.72)).toBe('—')
    }
  })
  it('keeps user-selected column order and rejects invalid layouts from storage', () => {
    const settings = parseSettings(null)
    const saved = {
      view: 'Custom 1',
      sets: { ...settings.sets, 'Custom 1': ['move', 'delta', 'theta'] },
    }
    expect(columnsFor(parseSettings(JSON.stringify(saved)), 320)).toEqual([
      'move',
      'delta',
      'theta',
      'bid',
      'ask',
    ])
    for (const columns of [
      [],
      ['delta', 'delta'],
      ['toString'],
      ['ask'],
      ['iv', 'ratio', 'theta', 'mid', 'vega', 'gamma', 'volume'],
    ]) {
      expect(
        parseSettings(JSON.stringify({ ...saved, sets: { ...saved.sets, 'Custom 1': columns } })),
      ).toEqual(settings)
    }
    expect(parseSettings('{')).toEqual(settings)
  })
  it('includes boundaries, uses the actual remaining time and reports missing inputs without a substitute range', () => {
    const list = [80, 90, 95, 100, 105, 110, 120].map((strike) => ({ strike }))
    const sigma = { kind: 'sigma', value: 1 } as const
    expect(strikeWindow(list, 3, sigma, 100, 0.2, YEAR_SECONDS / 4).shown).toEqual(list.slice(1, -1))
    expect(strikeWindow(list, 3, { kind: 'percent', value: 5 }, 100, null, 0).shown).toEqual(
      list.slice(2, -2),
    )
    expect(strikeWindow(list, 3, sigma, 100, null, YEAR_SECONDS).reason).toMatch(/ATM IV/)
    expect(strikeWindow(list, 3, sigma, 100, 0.2, 0).shown).toEqual([])
    expect(strikeWindow(list, 3, sigma, null, 0.2, YEAR_SECONDS).shown).toEqual([])
    expect(
      strikeWindow(list, 3, { kind: 'percent', value: 0.01 }, 102, 0.2, YEAR_SECONDS).reason,
    ).toMatch(/No listed strikes/)
  })
})

const vertical: Plan = { name: 'Call vertical', steps: 1, reverse: false }
describe('Strategy chain', () => {
  it('reverses every quote side at the same exact strike and keeps the quantities on all templates', () => {
    for (const name of strategies) {
      const base = strategyAt(rows, atm, { ...vertical, name }, DEMO_TIME)!
      const reversed = strategyAt(rows, atm, { name, steps: 1, reverse: true }, DEMO_TIME)!
      expect(base, name).toBeTruthy()
      for (const [i, leg] of base.legs.entries()) {
        const other = reversed.legs[i]
        const c = rows.find((r) => r.strike === leg.strike)![leg.type]!
        expect(leg.price).toBe(leg.side === 'buy' ? c.ask : c.bid)
        expect(other).toMatchObject({
          side: leg.side === 'buy' ? 'sell' : 'buy',
          price: leg.side === 'buy' ? c.bid : c.ask,
          symbol: leg.symbol,
          quantity: leg.quantity,
          multiplier: leg.multiplier,
          expiration: date,
        })
      }
    }
    expect(strategyAt(rows, atm, vertical, DEMO_TIME)?.payoff).toMatchObject({
      outlay: 86,
      maxGain: 164,
      maxLoss: 86,
    })
    expect(
      strategyAt(rows, atm, { ...vertical, name: 'Call ratio 1×2' }, DEMO_TIME)?.payoff.maxLoss,
    ).toBe(Infinity)
    expect(
      strategyAt(rows, atm, { ...vertical, name: 'Call butterfly' }, DEMO_TIME)?.legs[1].quantity,
    ).toBe(2)
    expect(
      strategyAt(rows, atm, { ...vertical, steps: 2 }, DEMO_TIME)?.legs.map((l) => l.strike),
    ).toEqual([185, 190])
  })
  it('refuses gaps, mismatched contracts, bad quotes, expired dates and irregular wings', () => {
    for (const changes of [
      { multiplier: null },
      { multiplier: 50 },
      { askTime: DEMO_TIME + 8 },
      { bid: 0 },
      { bid: 1.41 },
      { symbol: 'NVDA261218C00187000' },
      { symbol: 'NVDAW261218C00185000' },
      { expiration: '2026-12-24' },
      { type: 'put' as const },
      { strike: 187.5 },
      { underlying: 'AAPL' },
    ]) {
      const list = rows.slice()
      list[atm] = { ...list[atm], call: { ...call, ...changes } }
      expect(strategyAt(list, atm, vertical, DEMO_TIME)).toBeNull()
    }
    const list = rows.slice()
    list[atm] = { ...list[atm], call: undefined }
    expect(strategyAt(list, atm, vertical, DEMO_TIME)).toBeNull()
    expect(strategyAt(rows, atm, vertical, expirationTime(date))).toBeNull()
    expect(
      strategyAt(
        rows.filter((_, i) => i !== atm + 1),
        atm,
        { ...vertical, name: 'Call butterfly' },
        DEMO_TIME,
      ),
    ).toBeNull()
    expect(strategyAt(rows, atm, { ...vertical, steps: 0 }, DEMO_TIME)).toBeNull()
  })
  it('distinguishes repricing from identity changes and preserves unknowns', () => {
    const review = strategyAt(rows, atm, vertical, DEMO_TIME)!
    expect(reviewState(review, strategyAt(rows, atm, vertical, DEMO_TIME))).toBe('ready')
    for (const update of [{ ask: 1.45 }, { iv: null }, { askTime: null }]) {
      const list = rows.slice()
      list[atm] = { ...list[atm], call: { ...call, ...update, delta: null } }
      const next = strategyAt(list, atm, vertical, DEMO_TIME)
      expect(next?.delta).toBeNull()
      expect(reviewState(review, next)).toBe('changed')
    }
    expect(reviewState(review, strategyAt(rows, atm, { ...vertical, steps: 2 }, DEMO_TIME))).toBe(
      'unavailable',
    )
    expect(reviewState(review, null)).toBe('unavailable')
  })
})
