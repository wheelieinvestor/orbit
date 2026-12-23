import { describe, expect, it } from 'vitest'
import type { Quote } from '../shared/model.ts'
import {
  blank,
  checkQuote,
  enable,
  getSymbols,
  newAlert,
  observe,
  parseJournal,
  type JournalState,
} from '../src/journal/state.ts'

const q: Quote = {
  symbol: 'XYZ',
  last: 99,
  lastTime: 100,
  bid: 98.95,
  ask: 99.05,
  bidSize: 100,
  askSize: 10,
  bidTime: 99,
  askTime: 98,
  previousClose: 100,
  volume: 120000,
}
const record = (s: JournalState, patch: Partial<Quote> = {}, asOf = 100, available = true) =>
  observe(s, new Map([['XYZ', { ...q, ...patch }]]), asOf, available).state

describe('quote alerts', () => {
  it('uses the appropriate side timestamp and checks both sides for the spread', () => {
    expect(checkQuote({ ...q, last: null, lastTime: null }, 'XYZ', 100, 'bid')).toEqual({
      last: 98.95,
      time: 99,
    })
    expect(checkQuote({ ...q, bidTime: 12 }, 'XYZ', 100, 'ask')).toEqual({ last: 99.05, time: 98 })
    expect(checkQuote(q, 'XYZ', 100, 'spread')).toEqual({ last: 0.1, time: 99 })
    for (const patch of [
      { askTime: 39 },
      { bidTime: 101 },
      { ask: null },
      { bid: 100 },
      { bid: 0 },
      { askTime: null },
      { closeDate: '2026-12-01' },
    ]) {
      expect(checkQuote({ ...q, ...patch }, 'XYZ', 100, 'spread')).toBeNull()
    }
  })
  it('includes exact signed percent and whole volume thresholds and round-trips entries', () => {
    const a = newAlert(blank(), 'a', 'XYZ', 'below', -1, 'change').state
    const b = newAlert(a, 'b', 'XYZ', 'above', 120000, 'volume').state
    expect(record(b, { previousClose: 0, volume: null })).toBe(b)
    expect(record(b, { lastTime: 39 })).toBe(b)
    expect(record(b, { lastTime: 105 })).toBe(b)
    expect(record(b, { volume: 1.5, previousClose: null })).toBe(b)
    const fired = record(b)
    expect(fired.entries.map((e) => [e.field, e.price])).toEqual([
      ['volume', 120000],
      ['change', -1],
    ])
    expect(parseJournal(JSON.parse(JSON.stringify(fired)))).toEqual(fired)
    expect(newAlert(b, 'c', 'XYZ', 'below', -101, 'change').error).toBeTruthy()
    expect(newAlert(b, 'c', 'XYZ', 'below', 0, 'change').error).toBeFalsy()
    expect(newAlert(b, 'c', 'XYZ', 'above', 0.1, 'volume').error).toBeTruthy()
  })
  it('deduplicates conditions per field and rejects malformed saved comparisons', () => {
    const a = newAlert(blank(), 'a', 'XYZ', 'below', 99).state
    const b = newAlert(a, 'b', 'XYZ', 'below', 99, 'bid', true).state
    expect(newAlert(b, 'c', 'XYZ', 'below', 99, 'bid').error).toBeTruthy()
    expect(getSymbols(b.alerts)).toEqual(['XYZ'])
    expect(record(b).entries).toHaveLength(2)
    const r = b.alerts[0]
    for (const patch of [
      { field: '__proto__' },
      { field: 'unknown' },
      { repeat: 1 },
      { latched: true },
      { transitionTime: 20 },
      { repeat: false, latched: true, transitionTime: 20 },
    ]) {
      expect(parseJournal({ alerts: [{ ...r, ...patch }] })).toEqual(blank())
    }
  })
  it('persists a latch and requires a later reset then recross without replaying duplicate timestamps', () => {
    const a = newAlert(blank(), 'trip', 'XYZ', 'below', 99, 'last', true).state
    const fired = record(a)
    expect(fired.alerts[0]).toMatchObject({
      repeat: true,
      enabled: true,
      latched: true,
      transitionTime: 100,
    })
    expect(record(fired, { last: 100, lastTime: 100 })).toBe(fired)
    expect(record(fired, { last: 100, lastTime: 101 }, 101, false)).toBe(fired)
    expect(record(fired, { last: 98, lastTime: 101 }, 101)).toBe(fired)
    const reset = record(parseJournal(fired), { last: 100, lastTime: 102 }, 102)
    expect(parseJournal(reset)).toEqual(reset)
    expect(reset.alerts[0].latched).toBe(false)
    expect(record(reset, { lastTime: 101 }, 103)).toBe(reset)
    const again = record(reset, { lastTime: 103 }, 103)
    expect(again.entries.map((e) => e.id)).toEqual(['trip.1', 'trip.0'])
    const paused = enable(again, 'trip', false).state
    expect(getSymbols(paused.alerts)).toEqual([])
    const enabled = enable(parseJournal(paused), 'trip', true).state
    expect(record(enabled, { lastTime: 104 }, 104).entries).toHaveLength(3)
  })
})
