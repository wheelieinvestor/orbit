import { describe, expect, it } from 'vitest'
import {
  emptyTape,
  updateTape,
  type Depth,
  type Print,
  type QuoteTick,
  type StreamEvent,
} from '../shared/stream.ts'
import { readGadgets, addGadget, type Gadget } from '../src/desktop/gadgetModel.ts'
import {
  defaults,
  readTapeFields,
  demoView,
  filterTrades,
  noFilter,
  rankedBook,
  sortVenues,
  levelColumns,
} from '../src/desktop/tapeModel.ts'
import {
  printLocation,
  QuoteMatches,
  validMarketEvent,
  UpgradeWindow,
  depthFault,
} from '../src/tools/tapeEvents.ts'
import { sampleTape } from '../src/tools/replay.ts'

const at = Date.UTC(2026, 11, 21, 15, 30),
  symbol = 'TEST'
const quote: QuoteTick = {
  symbol,
  type: 'quote',
  at,
  time: at,
  channel: 'quote',
  snapshot: true,
  values: { bid: 10, ask: 11, bidSize: 15, askSize: 41 },
}
const sale: Print = {
  symbol,
  type: 'print',
  price: 10,
  size: 12.5,
  time: at,
  exchange: 'TEST',
  sequence: '01234',
  tick: 'down',
}
const depth: Depth = {
  type: 'depth',
  symbol,
  at,
  time: at,
  levels: {
    bids: [
      [10, 6],
      [9, 4],
    ],
    asks: [[11, 7]],
  },
  venues: [
    { exchange: 'B', bid: 9, bidSize: 3, ask: 12, askSize: 4 },
    { exchange: 'A', bid: 10, bidSize: 6, ask: null, askSize: 0 },
    { exchange: 'C', bid: null, bidSize: 0, ask: 11, askSize: 7 },
  ],
}

describe('tape data boundary', () => {
  it('accepts only normalized finite rows, valid channels, constrained depth and venue codes', () => {
    for (const row of [
      sale,
      quote,
      depth,
      { ...quote, values: { change: -12.42 } },
      { ...depth, levels: { bids: [], asks: [] } },
      { ...depth, venues: undefined, time: null },
    ])
      expect(validMarketEvent(row)).toBe(true)
    for (const bad of [
      { ...sale, sequence: 'not-a-sequence' },
      { ...sale, exchange: 'a/b' },
      { ...sale, size: 0 },
      { ...sale, price: Infinity },
      { ...sale, tick: 'buy' },
      { ...sale, time: Date.UTC(1994, 1) },
      { ...quote, channel: '__proto__' },
      { ...quote, values: { ask: 0 } },
      { ...quote, values: { bad: 123 } },
      { ...quote, values: { volume: NaN } },
      {
        ...depth,
        levels: {
          bids: [
            [10, 6],
            [11, 2],
          ],
          asks: [],
        },
      },
      {
        ...depth,
        levels: {
          bids: [],
          asks: [
            [11, 7],
            [11, 2],
          ],
        },
      },
      { ...depth, levels: { bids: [], asks: Array.from({ length: 21 }, (_, i) => [10 + i, 1]) } },
      { ...depth, venues: new Array(101).fill(depth.venues![0]) },
      { ...depth, venues: [{ ...depth.venues![1], askSize: 1 }] },
      { ...depth, venues: [null] },
      { type: 'issue', feed: 'orders' },
    ])
      expect(validMarketEvent(bad as StreamEvent)).toBeFalsy()
  })
  it('never infers aggressors or matches delayed, stale, future, crossed, locked or one-sided quotes', () => {
    const pair = { bid: 10, ask: 11, time: at }
    expect([9, 10, 10.5, 11, 12].map((price) => printLocation({ ...sale, price }, pair))).toEqual([
      'Outside',
      'At bid',
      'Inside',
      'At ask',
      'Outside',
    ])
    for (const q of [
      { ...pair, time: at + 1 },
      { ...pair, time: at - 2001 },
      { ...pair, bid: 12 },
      { ...pair, ask: 10 },
    ])
      expect(printLocation(sale, q)).toBe('Unknown')
    for (const update of [
      { ...quote, snapshot: false, values: { ask: 12 } },
      { ...quote, time: at - 3, at: at + 1, values: { bid: 9, ask: 10 } },
      { ...quote, values: { ...quote.values, bidSize: 0 } },
      { ...quote, time: null },
      { ...quote, at: at + 5010 },
      { type: 'issue', symbol, feed: 'all' },
      { type: 'issue', symbol, feed: 'top' },
    ] as StreamEvent[]) {
      const matches = new QuoteMatches(symbol)
      const before = { ...sale }
      matches.receive([quote, before, update, sale])
      expect(matches.locations.get(before)).toBe('At bid')
      // The earlier quote packet is ignored, not allowed to replace the later one.
      expect(matches.locations.get(sale)).toBe(
        update.type === 'quote' && update.time === at - 3 ? 'At bid' : 'Unknown',
      )
    }
    const separate = new QuoteMatches(symbol)
    separate.receive([{ ...quote, symbol: 'OTHER' }, sale])
    expect(separate.locations.get(sale)).toBe('Unknown')
  })
  it('bounds both packet and quote freshness even with one missing timestamp', () => {
    expect(depthFault(undefined, at)).toBe('missing')
    expect(depthFault(depth, at + 30000)).toBeNull()
    expect(depthFault({ ...depth, time: null }, at + 30001)).toBe('stale')
    expect(depthFault({ ...depth, time: at - 30001 }, at)).toBe('stale')
    expect(depthFault({ ...depth, at: at + 1001 }, at)).toBe('future')
    expect(depthFault({ ...depth, time: at + 1001 }, at)).toBe('future')
  })
  it('caps upgrade attempts and honors explicit provider backoff', () => {
    const budget = new UpgradeWindow()
    for (let n = 0; n < 18; n++) expect(budget.take(at + n)).toBe(true)
    expect(budget.take(at + 59999)).toBe(false)
    expect(budget.take(at + 60000)).toBe(true)
    expect(budget.take(at + 60000)).toBe(false)
    budget.deny(at + 60000)
    expect(budget.take(at + 119999)).toBe(false)
    expect(budget.take(at + 120000)).toBe(true)
  })
})

describe('sidebar depth and sales', () => {
  it('restores one copy of each view and limits stored columns to the active table', () => {
    let list: Gadget[] = []
    for (const k of ['prices', 'sales', 'depth'] as const) {
      list = addGadget(list, k, [], '')
      expect(addGadget(list, k, [], '')).toBe(list)
    }
    expect(readGadgets([...list, ...list.map((x) => ({ ...x, id: x.id + 3 }))])).toEqual(list)
    expect(readTapeFields('prices', ['Bid', 'Ask', 'Bid', 'Venue', 'Bid venue', {}, null])).toEqual([
      'Bid',
      'Ask',
      'Bid venue',
    ])
    expect(readTapeFields('sales', ['Venue', 'Size', 'Price'])).toEqual(defaults('sales'))
    expect(readTapeFields('depth', ['Bid', 'Ask'])).toEqual(defaults('depth'))
    expect(levelColumns(['Bid', 'Ask', 'Ask sz'], true, 'Asks')).toEqual(['Ask', 'Ask sz', 'Ask venue'])
    expect(levelColumns(['Bid', 'Ask', 'Bid venue'], false, 'Bids')).toEqual(['Bid'])
  })
  it('filters only fresh prints inclusively, orders delayed arrivals and rejects ambiguous bounds', () => {
    const newer = { ...sale, time: at + 1, sequence: '42', size: 10 },
      other = { ...sale, exchange: 'X', sequence: '43' }
    const tape = [sale, other, { ...sale, time: at - 30001 }, { ...sale, time: at + 1001 }, newer]
    const matches = new QuoteMatches(symbol)
    matches.receive([quote, ...tape])
    expect(
      filterTrades(
        tape,
        matches.locations,
        { ...noFilter, min: '10', max: '12.5', venue: 'TEST', tick: 'down', match: 'At bid' },
        at,
      ),
    ).toEqual({ rows: [newer, sale], recent: 3, invalid: false })
    expect(filterTrades(tape, matches.locations, { ...noFilter, match: 'At ask' }, at).rows).toEqual([])
    for (const [min, max] of [
      ['-1', ''],
      ['1e2', ''],
      ['', '0'],
      ['2', '1'],
      ['', '1.234567891'],
      ['9007199254740992', ''],
    ]) {
      expect(filterTrades(tape, matches.locations, { ...noFilter, min, max }, at)).toEqual({
        rows: [],
        recent: 3,
        invalid: true,
      })
    }
  })
  it('ranks each side independently, never fabricates missing quotes and puts nulls last', () => {
    const tape = updateTape(emptyTape(), [depth], symbol)
    const venues = rankedBook(tape, true, 20, '')
    expect(venues.bids.map((r) => [r.exchange, r.price, r.total])).toEqual([
      ['A', 10, 6],
      ['B', 9, 9],
    ])
    expect(venues.asks.map((r) => [r.exchange, r.price, r.total])).toEqual([
      ['C', 11, 7],
      ['B', 12, 11],
    ])
    expect(rankedBook(tape, true, 20, 'A').asks).toEqual([])
    expect(rankedBook(tape, false, 1, 'C').bids).toEqual([{ price: 10, size: 6, total: 6 }])
    expect(sortVenues(depth.venues!, 'Ask', true, '').map((r) => r.exchange)).toEqual(['B', 'C', 'A'])
    expect(sortVenues(depth.venues!, 'Ask sz', false, '').map((r) => r.exchange)).toEqual([
      'B',
      'C',
      'A',
    ])
    expect(sortVenues(depth.venues!, 'Bid sz', false, '').map((r) => r.exchange)).toEqual([
      'B',
      'A',
      'C',
    ])
    expect(sortVenues(depth.venues!, 'Spread', false, 'B')).toEqual([depth.venues![0]])
    expect(depth.venues!.map((r) => r.exchange)).toEqual(['B', 'A', 'C'])
  })
  it('builds SIM data only through the scrubbed frame and respects the same memory cap', () => {
    const { ticks } = sampleTape(symbol, 10, 0.01, 1, at)
    const { tape, now } = demoView(symbol, ticks, 2)
    expect(now).toBe(at + 1000)
    expect(tape.venues?.venues?.map((r) => r.exchange)).toEqual(['SIM'])
    expect(tape.book?.levels?.bids).toEqual(ticks[1].bids)
    expect(tape.prints.map((p) => p.time)).toEqual([at + 1000, at])
    expect(demoView(symbol, ticks, 999).tape.prints).toHaveLength(250)
    expect(demoView(symbol, [], 7).tape).toEqual(emptyTape())
  })
})
