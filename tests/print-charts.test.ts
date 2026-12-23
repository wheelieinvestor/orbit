import { describe, expect, it, vi } from 'vitest'
import type { Print, StreamEvent } from '../shared/stream.ts'
import { PrintCapture, barLimit, printLimit, supported } from '../src/prints/bars.ts'
import { fileLimit, readPrints, samplePrints, schema } from '../src/prints/import.ts'

const at = Date.parse('2026-12-17T19:45:00Z')
const print = (i: number, price = 100 + i, size = 100): Print => ({
  type: 'print',
  time: at + i,
  symbol: 'NVDA',
  price,
  size,
  sequence: String(i),
  exchange: 'XNAS',
  tick: null,
})
const tape = [
  print(0, 10, 25),
  print(1, 10.05, 50),
  print(2, 10.1, 25),
  print(3, 9, 250),
  print(4, 8.5, 15),
]
const ticks = (target = 3) => new PrintCapture('NVDA', { kind: 'ticks', target })
describe('single-symbol execution aggregation', () => {
  it('waits for the full range at large prices in either direction', () => {
    for (const direction of [1, -1]) {
      const c = new PrintCapture('NVDA', { kind: 'range', target: 0.000005 })
      c.receive([print(0, 40000000), print(1, 40000000 + direction * 0.00000499)])
      expect(c.get().bars[0].complete).toBe(false)
      c.receive([print(2, 40000000 + direction * 0.000005)])
      expect(c.get().bars).toMatchObject([{ complete: true, trades: 3 }])
    }
  })
  it('counts actual trades, keeps arrival order and preserves earlier snapshots', () => {
    const c = ticks()
    const listener = vi.fn()
    const unsubscribe = c.subscribe(listener)
    c.receive(tape.slice(0, 2))
    const prior = c.get()
    expect(prior.bars[0]).toMatchObject({
      complete: false,
      open: 10,
      close: 10.05,
      trades: 2,
      volume: 75,
    })
    c.receive(tape.slice(2))
    expect(prior.bars[0].trades).toBe(2)
    expect(c.get()).toMatchObject({
      used: 5,
      volume: 365,
      day: '2026-12-17',
      bars: [
        {
          complete: true,
          id: 1,
          first: at,
          last: at + 2,
          open: 10,
          close: 10.1,
          high: 10.1,
          low: 10,
          trades: 3,
          volume: 100,
        },
        { complete: false, id: 2, trades: 2, volume: 265 },
      ],
    })
    expect(c.get().bars[0].cumulativeVWAP).toBeCloseTo(10.05)
    expect(c.get().bars[1].cumulativeVWAP).toBeCloseTo((1005 + 9 * 250 + 8.5 * 15) / 365)
    unsubscribe()
    c.clear()
    expect(listener).toHaveBeenCalledTimes(2)
    expect(c.get()).toMatchObject({ bars: [], volume: 0, received: 0, day: '' })
  })
  it('keeps full executions on a volume overshoot and does not invent extra bars on a price gap', () => {
    const c = ticks()
    c.receive(tape)
    c.configure({ kind: 'volume', target: 100 })
    expect(c.get().bars.map((b) => [b.trades, b.volume, b.complete])).toEqual([
      [3, 100, true],
      [1, 250, true],
      [1, 15, false],
    ])
    c.configure({ kind: 'range', target: 0.1 })
    expect(c.get().bars).toMatchObject([
      { trades: 3, open: 10, close: 10.1, complete: true },
      { trades: 2, open: 9, close: 8.5, complete: true },
    ])
    c.configure({ kind: 'range', target: 0.100001 })
    expect(c.get().bars).toMatchObject([
      { trades: 4, complete: true, low: 9 },
      { trades: 1, complete: false },
    ])
  })
  it('excludes repeated sequence values, other tickers, depth and quote snapshots across batches', () => {
    const c = ticks()
    const events: StreamEvent[] = [
      ...tape,
      ...tape,
      {
        type: 'quote',
        channel: 'trade',
        values: { last: 175, volume: 900 },
        snapshot: false,
        at,
        time: at,
        symbol: 'NVDA',
      },
      { type: 'depth', symbol: 'NVDA', at, time: at, levels: { bids: [[10, 20]], asks: [] } },
      { ...print(5), symbol: 'META' },
      { type: 'issue', symbol: 'AMD', feed: 'all' },
      { type: 'auth' },
    ]
    c.receive(events)
    c.receive(tape.slice(0, 2))
    c.receive([
      { ...print(5), time: at + 1 },
      { ...print(6), time: at + 1 },
    ])
    expect(c.get()).toMatchObject({ used: 7, duplicates: 7, late: 2, ignored: 0 })
    expect(c.get().bars.at(-1)).toMatchObject({ trades: 1, open: 106, close: 106 })
  })
  it('preserves volume when the received count exceeds the live table capacity', () => {
    const many = Array.from({ length: 1200 }, (_, i) => print(i, i + 1, 1))
    const c = ticks(1000)
    c.receive(many)
    c.receive([print(1, 2, 1)])
    expect(c.get().bars).toMatchObject([
      { volume: 1000, trades: 1000, complete: true },
      { volume: 200, trades: 200, complete: false },
    ])
    expect(c.get().duplicates).toBe(1)
    c.configure({ kind: 'volume', target: 1200 })
    expect(c.get().bars).toHaveLength(1)
    expect(c.get().bars[0]).toMatchObject({ complete: true, volume: 1200 })
  })
  it.each(['prints', 'all'] as const)(
    'clears on %s permission loss and restarts only with fresh trades',
    (feed) => {
      const c = ticks()
      c.receive(tape)
      c.receive([{ type: 'issue', symbol: 'NVDA', feed: 'depth' }])
      expect(c.get().used).toBe(5)
      c.receive([{ type: 'issue', symbol: 'NVDA', feed }])
      expect(c.get()).toMatchObject({ used: 0, bars: [], denied: true })
      c.receive([tape[1]])
      expect(c.get()).toMatchObject({ used: 1, denied: false })
    },
  )
  it('resets on a new New York date and rejects late previous-day rows', () => {
    const c = ticks()
    c.receive([{ ...tape[0], time: Date.parse('2026-12-18T04:59:59.998Z') }])
    expect(c.get().day).toBe('2026-12-17')
    c.receive([{ ...tape[0], time: Date.parse('2026-12-18T05:00:00Z') }, tape[1]])
    expect(c.get()).toMatchObject({ used: 1, day: '2026-12-18', ignored: 1 })
  })
  it('supports fractional units and excludes malformed prices, sizes, venue and time', () => {
    const c = ticks()
    c.configure({ kind: 'volume', target: 1 })
    c.receive(Array.from({ length: 10 }, (_, i) => print(i, 100, 0.1)))
    c.receive([
      print(10, NaN),
      print(11, 0),
      print(12, 1, -2),
      print(13, 1, Infinity),
      { ...print(14), exchange: '' },
      { ...print(15), time: 0 },
    ])
    expect(c.get()).toMatchObject({ used: 10, ignored: 6, bars: [{ volume: 1, complete: true }] })
    c.receive([print(16, 1, Number.MAX_SAFE_INTEGER)])
    expect(c.get().overflow).toBe(true)
  })
  it('does not re-bucket active bars on eviction and marks fresh regrouping from the retained window', () => {
    const c = ticks(3)
    for (let i = 0; i < printLimit; i += 1000)
      c.receive(Array.from({ length: 1000 }, (_, j) => print(i + j, i + j + 1, 1)))
    c.receive([print(printLimit, 1, 1), print(printLimit + 1, 2, 1)])
    const state = c.get()
    expect(state).toMatchObject({ used: printLimit + 2, received: printLimit + 2, retained: printLimit })
    expect(state.bars).toHaveLength(barLimit)
    expect(state.bars.at(-1)).toMatchObject({ complete: true, trades: 3 })
    c.receive([print(0)])
    expect(c.get().ignored).toBe(1)
    c.configure({ kind: 'ticks', target: printLimit })
    expect(c.get().bars).toMatchObject([
      {
        first: at + 2,
        last: at + printLimit + 1,
        trades: printLimit,
        complete: true,
        open: 3,
        close: 2,
      },
    ])
    expect(c.get().used).toBe(printLimit)
  })
  it('enforces explicit setting bounds', () => {
    expect(supported('ticks', 1.1)).toBe(false)
    expect(supported('range', 0.000001)).toBe(true)
    expect(supported('range', 0.0000001)).toBe(false)
    expect(supported('volume', 0)).toBe(false)
    expect(supported('ticks', 100001)).toBe(false)
    expect(() => ticks(0)).toThrow()
    expect(() => ticks().configure({ kind: 'range', target: Infinity })).toThrow()
  })
})
describe('isolated print files', () => {
  const row = 'NVDA,2026-12-17T19:45:00.000Z,10.01,5.25,XNAS,0001234567890123456789'
  const read = (r: string) => readPrints(schema + '\n' + r, 'NVDA')
  it('preserves string identity, millisecond precision and fractional data', () => {
    const rows = read(row + '\nNVDA,' + (at + 5) + ',11,15,TEST,2')
    expect(rows).toMatchObject([
      { time: at, sequence: '0001234567890123456789', size: 5.25, price: 10.01 },
      { time: at + 5 },
    ])
  })
  it.each([
    '',
    row + '\n' + row,
    row.replace('NVDA', 'AMD'),
    row.replace('10.01', '-1'),
    row.replace('5.25', '0'),
    row.replace('XNAS', '+abs'),
    row.replace('12-17', '02-30'),
    row.replace('Z', ''),
    row + '\nNVDA,' + (at - 1) + ',10,1,A,6',
    row + '\nNVDA,' + (at + 86400000) + ',10,1,A,6',
  ])('rejects ambiguous CSV input %#', (input) => {
    expect(() => read(input)).toThrow()
  })
  it('rejects excess data and missing header', () => {
    expect(() => readPrints(row, 'NVDA')).toThrow()
    expect(() => read('a'.repeat(fileLimit))).toThrow()
    expect(() => read((row + '\n').repeat(30001))).toThrow()
  })
  it('makes repeatable labeled fixtures only from the provided demo symbol and time', () => {
    const sample = samplePrints('NVDA', 185, at / 1000)
    expect(samplePrints('NVDA', 185, at / 1000)).toEqual(sample)
    expect(
      sample.every(
        (p, i) => p.exchange === 'DEMO' && p.time <= at && (!i || sample[i - 1].time < p.time),
      ),
    ).toBe(true)
  })
})
