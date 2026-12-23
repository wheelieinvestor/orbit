import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import {
  blankCandle,
  blankDefinition,
  customHits,
  definitionIssue,
  describeDefinition,
  maxDefinitions,
  measurement,
  readDefinitions,
  rearrange,
  type CandleDefinition,
  type CandleRelation,
} from '../src/discovery/candleRules.ts'
import { eventDescriptor } from '../src/discovery/patterns.ts'

const up: Bar = { time: 1, volume: null, open: 102, high: 110, low: 100, close: 108 }
const down: Bar = { time: 2, volume: null, open: 110, high: 115, low: 95, close: 104 }
const doji: Bar = { time: 3, volume: null, open: 99, high: 105, low: 95, close: 100 }
const relation: CandleRelation = { left: 1, from: 'high', op: '>', right: 0, to: 'high', tolerance: 1 }
const rule: CandleDefinition = {
  ...blankDefinition(),
  name: 'Outside pair',
  direction: 'Bearish',
  marker: 'Square',
  color: 'Gold',
  candles: [
    { ...blankCandle('Up'), body: [60, 60], upper: [20, 20], lower: [20, 20] },
    { ...blankCandle('Down'), extreme: 'Highest high' },
  ],
  relations: [relation, { ...relation, from: 'low', op: '<', to: 'low' }],
}
const withRule = (r: Partial<CandleRelation>) => ({ ...rule, relations: [{ ...relation, ...r }] })
describe('user defined candlesticks', () => {
  it('uses exact proportions, price relations and chronological evidence without a subsequent price', () => {
    const hits = customHits(rule, [up, down], 1)
    expect(hits).toHaveLength(1)
    expect(eventDescriptor(hits[0])).toMatchObject({
      family: 'User defined',
      direction: 'Bearish',
      name: rule.name,
      length: 2,
    })
    expect(hits[0]).toMatchObject({
      start: 0,
      end: 1,
      marker: 'Square',
      color: 'Gold',
      guides: [
        [
          { index: 1, price: 115 },
          { index: 0, price: 110 },
        ],
        [
          { index: 1, price: 95 },
          { index: 0, price: 100 },
        ],
      ],
    })
    expect(customHits(rule, [up], 1)).toEqual([])
    expect(customHits(rule, [up, down, doji], 3)).toEqual(hits)
    expect(customHits(rule, [up, down, doji], 1)).toEqual([])
    expect(customHits(rule, [{ ...up, open: 101 }, down], 2)).toEqual([])
    expect(customHits(rule, [up, { ...down, low: 100 }], 2)).toEqual([])
    expect(describeDefinition(rule)).toContain('#1 Up · body 60–60%')
  })
  it('treats an exact ten percent body as a doji and excludes zero range', () => {
    const def = { ...rule, candles: [blankCandle('Doji')], relations: [] }
    expect(customHits(def, [doji], 1)).toHaveLength(1)
    expect(customHits(def, [{ ...doji, close: 100.01 }], 1)).toHaveLength(0)
    expect(customHits(def, [{ ...doji, high: 100, low: 100, open: 100 }], 1)).toHaveLength(0)
    expect(customHits({ ...rule, relations: [] }, [up, { ...down, high: 110 }], 1)).toHaveLength(1)
    expect(
      customHits({ ...rule, relations: [] }, [up, { ...down, open: 108, high: 109 }], 1),
    ).toHaveLength(0)
  })
  it('uses the right side as the near tolerance basis and skips length guides', () => {
    const near = withRule({ from: 'close', to: 'low', op: 'Near', tolerance: 4 })
    expect(customHits(near, [up, down], 1)).toHaveLength(1)
    expect(customHits(near, [up, { ...down, close: 104.01 }], 1)).toHaveLength(0)
    expect(measurement(down, 'midpoint')).toBe(107)
    expect(measurement(down, 'upper')).toBe(5)
    expect(measurement(down, 'lower')).toBe(9)
    expect(measurement(down, 'range')).toBe(20)
    expect(customHits(withRule({ from: 'body', op: '=', to: 'body' }), [up, down], 1)[0].guides).toEqual(
      [],
    )
    for (const op of ['≥', '≤', '='] as const)
      expect(customHits(withRule({ from: 'open', to: 'high', op }), [up, down], 1)).toHaveLength(1)
    for (const op of ['>', '<', '≠'] as const)
      expect(customHits(withRule({ from: 'open', to: 'high', op }), [up, down], 1)).toHaveLength(0)
  })
  it('keeps references with a candle when moving and drops only affected comparisons on removal', () => {
    const initial = {
      ...rule,
      candles: [...rule.candles, blankCandle()],
      relations: [relation, { ...relation, left: 2 }],
    }
    const moved = rearrange(initial, 0, 2)
    expect(moved.candles[2]).toEqual(rule.candles[0])
    expect(moved.relations.map((r) => [r.left, r.right])).toEqual([
      [0, 2],
      [1, 2],
    ])
    const kept = rearrange(moved, 0, null)
    expect(kept.relations).toEqual([{ ...relation, left: 0, right: 1 }])
    expect(rearrange(initial, 0, 7)).toBe(initial)
    expect(rearrange(moved, 2, 0)).toEqual(initial)
    const single = rearrange(kept, 1, null)
    expect(rearrange(single, 0, null)).toBe(single)
  })
  it('rejects contradictory shape limits, invalid references, and overflow', () => {
    const invalid = [
      { ...rule, candles: [] },
      { ...rule, candles: Array.from({ length: 9 }, () => blankCandle()) },
      { ...rule, candles: [{ ...blankCandle('Up'), body: [0, 0] as [number, number] }] },
      { ...rule, candles: [{ ...blankCandle('Doji'), body: [11, 20] as [number, number] }] },
      {
        ...rule,
        candles: [
          { ...blankCandle(), body: [70, 80] as [number, number], lower: [31, 99] as [number, number] },
        ],
      },
      { ...rule, relations: Array(17).fill(relation) },
      withRule({ left: 2 }),
      withRule({ left: -1 }),
      withRule({ left: 0 }),
      withRule({ tolerance: NaN }),
      withRule({ tolerance: 101 }),
    ]
    for (const def of invalid) {
      expect(definitionIssue(def)).toBeTruthy()
      expect(customHits(def, [up, down], 2)).toEqual([])
    }
  })
  it('reconstructs only bounded data, deduplicates names and discards foreign fields and controls', () => {
    const bad = [
      null,
      false,
      'hello',
      {},
      { ...rule, marker: 'not-a-shape' },
      { ...rule, name: '\tbad' },
      { ...rule, color: '__proto__' },
      { ...rule, relations: [null] },
      { ...rule, candles: [null] },
      { ...rule, candles: [{ direction: 'Up', extreme: 'None' }] },
    ]
    expect(readDefinitions(bad)).toEqual([])
    expect(
      readDefinitions([
        { ...rule, code: 'ignored', relations: rule.relations.map((r) => ({ ...r, other: true })) },
        { ...rule, name: '  OUTSIDE PAIR ' },
      ]),
    ).toEqual([rule])
    expect(
      readDefinitions(Array.from({ length: 99 }, (_, i) => ({ ...rule, name: 'Pattern ' + i }))),
    ).toHaveLength(maxDefinitions)
  })
})
