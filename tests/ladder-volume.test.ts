import { describe, expect, it } from 'vitest'
import { emptyTape, maxPrints, updateTape, type Print } from '../shared/stream.ts'
import { emptyBook, markBook } from '../src/broker/engine.ts'
import { openAtPrice, observedVolume, windowMs } from '../src/ladder/volume.ts'
import { readColumns } from '../src/ladder/staging.ts'

const now = Date.parse('2026-12-17T20:42:00Z')
const stock = 'NVDA'
const print = (id: number, changes: Partial<Print> = {}): Print => ({
  type: 'print',
  symbol: stock,
  price: 104.7125,
  size: 10,
  exchange: 'TEST',
  sequence: String(id),
  time: now,
  tick: null,
  ...changes,
})
const volume = (...prints: Print[]) => observedVolume({ prints, blocked: [] }, stock, now)

describe('Active Trader volume', () => {
  it('uses exact share prices and fractional sizes, with independent expiry and sequence deduplication', () => {
    const rows = volume(
      print(1, { size: 0.2, time: now - 600 }),
      print(2, { size: 0.1, time: now - 10 }),
      print(1, { size: 0.2, time: now - 600 }),
      print(3, { price: 104.7126, time: now - windowMs }),
      print(4, { price: 104.71254 }),
      print(5, { time: now - windowMs - 1 }),
      print(6, { time: now + 1 }),
      print(7, { symbol: 'AMD' }),
      print(8, { size: 0 }),
      print(9, { size: NaN }),
      print(10, { size: -20 }),
    )
    expect(rows).toMatchObject({ peak: 10, prints: 3, outside: 1, blocked: false })
    expect([...rows.levels]).toEqual([
      [1047125, { volume: 0.3, count: 2, last: now - 10 }],
      [1047126, { volume: 10, count: 1, last: now - windowMs }],
    ])
  })
  it('resets across Eastern midnight and never shows a denied or stale sample', () => {
    for (const date of ['2026-12-18T05:00:01Z', '2026-07-05T04:00:01Z']) {
      const time = Date.parse(date)
      const tape = { ...emptyTape(), prints: [print(1, { time }), print(2, { time: time - 2000 })] }
      expect(observedVolume(tape, stock, time).prints).toBe(1)
      expect(observedVolume(tape, stock, time + windowMs + 1).prints).toBe(0)
      for (const feed of ['prints', 'all'] as const) {
        expect(observedVolume({ ...tape, blocked: [feed] }, stock, time)).toMatchObject({
          prints: 0,
          blocked: true,
        })
      }
      expect(observedVolume({ ...tape, blocked: ['depth'] }, stock, time).prints).toBe(1)
    }
  })
  it('keeps only actual, retained trades; quoted daily volume and book changes never increase a level', () => {
    const tape = updateTape(
      emptyTape(),
      [
        {
          type: 'quote',
          symbol: stock,
          at: now,
          time: now,
          channel: 'trade',
          snapshot: true,
          values: { last: 104.7125, volume: 900000 },
        },
        {
          type: 'depth',
          symbol: stock,
          at: now,
          time: now,
          levels: { bids: [[104.7125, 50000]], asks: [] },
        },
        print(0, { price: 104.7127 }),
        ...Array.from({ length: maxPrints }, (_, i) => print(i + 1)),
      ],
      stock,
    )
    expect(observedVolume(tape, stock, now).levels.get(1047125)).toMatchObject({
      volume: 2500,
      count: maxPrints,
    })
    expect(observedVolume(tape, stock, now).levels.has(1047127)).toBe(false)
    expect(volume(...Array.from({ length: maxPrints + 5 }, (_, i) => print(i))).prints).toBe(maxPrints)
  })
  it('reports unrepresentable totals as unavailable, without falling back to a rounded size', () => {
    const result = volume(
      print(1, { size: Number.MAX_SAFE_INTEGER }),
      print(2, { size: 1 }),
      print(3),
      print(4, { price: 103, size: 0.000000001 }),
    )
    expect(result.peak).toBe(0)
    expect(result.levels.get(1047125)).toMatchObject({ volume: null, count: 3 })
    expect(result.levels.get(1030000)).toMatchObject({ volume: null, count: 1 })
  })
  it('restores explicit column choices only', () => {
    expect(readColumns({ volume: 'yes', open: 1 })).toEqual(readColumns(null))
    expect(readColumns({ volume: true, open: true })).toMatchObject({ volume: true, open: true })
    expect(readColumns(null).volume).toBeUndefined()
  })
})

describe('paper P/L Open by level', () => {
  it('uses the exact residual basis and all held shares including reserved lots', () => {
    const book = emptyBook('demo')
    book.positions.push({
      symbol: stock,
      quantity: 3,
      averageCost: 300.0001 / 3,
      realized: 500,
      reserved: 2,
    })
    const position = markBook(book, new Map()).positions[0]
    expect(openAtPrice(position, stock, 1000000)).toBe(-0.0001)
    expect(openAtPrice(position, stock, 1000001)).toBe(0.0002)
    expect(openAtPrice(position, 'AMD', 1000001)).toBeNull()
    expect(openAtPrice(undefined, stock, 1000001)).toBeNull()
    expect(openAtPrice(position, stock, Number.MAX_SAFE_INTEGER)).toBeNull()
    expect(openAtPrice({ ...position, costBasis: NaN }, stock, 1000001)).toBeNull()
  })
})
