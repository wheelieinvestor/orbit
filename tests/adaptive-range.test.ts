import { describe, expect, it } from 'vitest'
import type { Bar } from '../shared/model.ts'
import type { Print } from '../shared/stream.ts'
import { PrintCapture } from '../src/prints/bars.ts'
import {
  atrReference,
  atrStep,
  historySchema,
  readReference,
  tickStep,
  type PriceStep,
} from '../src/prints/priceStep.ts'

const stamp = (t: string) => Date.parse(t) / 1000
const candle = (t: string, low = 99, high = 101, close = 100): Bar => ({
  time: stamp(t),
  open: low,
  high,
  low,
  close,
  volume: null,
})
const day = '2026-12-17'
const rows = [candle('2026-12-15'), candle('2026-12-16', 105, 108, 107)]
const daily = (bars = rows) => atrReference('local', 'NVDA', day, '1d', bars)
function step(result: PriceStep | string) {
  if (typeof result === 'string') throw Error(result)
  return result
}
const trade = (n: number, price: number, time = Date.parse('2026-12-17T15:30Z') + n): Print => ({
  type: 'print',
  symbol: 'NVDA',
  time,
  price,
  sequence: String(n),
  tick: null,
  exchange: 'TEST',
  size: n,
})
describe('price increments', () => {
  it('multiplies decimal increments as integer millionths and accepts both endpoints', () => {
    expect(tickStep('5', '0.07')).toEqual({ method: 'ticks', count: 5, size: 0.07, target: 0.35 })
    expect(tickStep('1000', '0.000001')).toMatchObject({ target: 0.001 })
    expect(tickStep('1000', '1000')).toMatchObject({ target: 1000000 })
  })
  it.each([
    ['4', '1'],
    ['1001', '1'],
    ['5.5', '1'],
    ['05', '1'],
    ['5', ''],
    ['5', '0'],
    ['5', '1e-5'],
    ['5', '0.0000001'],
    ['5', '-1'],
    ['1000', '1000.01'],
  ])('rejects %s ticks priced at %s', (count, size) => {
    expect(typeof tickStep(count, size)).toBe('string')
  })
})
describe('prior regular sessions', () => {
  it('seeds on high-low, includes the next overnight gap and never consumes the print day or a later bar', () => {
    const r = daily([
      candle('2026-12-02', 1, 500),
      ...rows,
      candle('2026-12-17', 2, 1000),
      candle('2026-12-18', 1, 5000),
    ])
    expect(r).toEqual(daily())
    expect(r).toMatchObject({
      mean: 5,
      count: 2,
      expected: 10,
      first: '2026-12-15',
      last: '2026-12-16',
      source: 'local',
    })
    expect(atrStep(r, '0.025')).toMatchObject({ target: 0.125, factor: 0.025 })
    for (const raw of ['-1', '0', '0.0000001', '1e2', '1000.1', 'Infinity', '0x1'])
      expect(typeof atrStep(r, raw)).toBe('string')
    expect(typeof atrStep({ ...r, mean: 0.0000001 }, '1')).toBe('string')
  })
  it('rounds half of a USD millionth from decimal prices without closing below the threshold', () => {
    const r = daily([candle('2026-12-15', 100, 100.0000005), candle('2026-12-16', 100, 100.0000005)])
    expect(atrStep(r, '1')).toMatchObject({ target: 0.000001 })
    expect(typeof atrStep(r, '0.99')).toBe('string')
  })
  it('counts scheduled buckets, including early closes and the short last hour', () => {
    // Thanksgiving is closed. The Friday session has 210 minutes and four hourly starts.
    const range = [candle('2026-11-27T16:30Z'), candle('2026-11-27T17:30Z')]
    const at = stamp('2026-11-27T18:00Z')
    const ref = (interval: '1m' | '1h', asOf = at) =>
      atrReference('aries', 'NVDA', '2026-11-30', interval, range, asOf)
    expect(ref('1h')).toMatchObject({ expected: 25, count: 2 })
    expect(ref('1m')).toMatchObject({ expected: 1380, count: 2 })
    expect(() => ref('1h', at - 1)).toThrow('Found 1 of 25')
  })
  it('uses Eastern starts across daylight saving and UTC trading dates for daily candles', () => {
    const bars = [
      candle('2026-03-06T14:30Z'),
      candle('2026-03-09T13:30Z'),
      candle('2026-03-10T13:30Z', 1, 1000),
    ]
    expect(atrReference('local', 'NVDA', '2026-03-10', '1h', bars)).toMatchObject({
      mean: 2,
      count: 2,
      expected: 35,
    })
    expect(daily([candle('2026-12-15T00:00Z'), candle('2026-12-16T12:00Z')])).toMatchObject({
      first: '2026-12-15',
      last: '2026-12-16',
    })
  })
  it('keeps an unclosed snapshot candle out even when the capture date is newer', () => {
    const intraday = [
      candle('2026-12-16T14:30Z'),
      candle('2026-12-16T14:31Z'),
      candle('2026-12-16T14:32Z', 1, 2000),
    ]
    expect(
      atrReference('aries', 'NVDA', day, '1m', intraday, stamp('2026-12-16T14:32:59Z')),
    ).toMatchObject({ mean: 2, count: 2, expected: 1950 })
    expect(() => atrReference('aries', 'NVDA', day, '1m', intraday, NaN)).toThrow('observation')
  })
  it('refuses missing, stale, duplicated or malformed reference data without padding', () => {
    expect(() => daily([])).toThrow('Found 0')
    expect(() => daily([rows[1]])).toThrow('Found 1')
    expect(() => daily([candle('2026-12-14'), rows[0]])).toThrow('last scheduled session')
    expect(() => daily([...rows, rows[1]])).toThrow('unique')
    expect(() => daily([...rows, candle('2026-12-16T12:00Z')])).toThrow('unique')
    expect(() => daily([rows[0], { ...rows[1], high: 90 }])).toThrow('OHLC')
    expect(() => daily([rows[0], { ...rows[1], low: NaN }])).toThrow('OHLC')
    expect(() => daily(rows.map((r) => ({ ...r, high: 100, low: 100, open: 100, close: 100 })))).toThrow(
      'zero range',
    )
    expect(() => atrReference('local', 'NVDA', day, '1h', [candle('2026-12-16T14:31Z')])).toThrow(
      'regular-session',
    )
    expect(() => atrReference('local', 'NVDA', '2029-01-05', '1d', rows)).toThrow('calendar')
  })
  it('requires one matching symbol and interval with unambiguous UTC starts in a bounded CSV', () => {
    const text = historySchema + '\nNVDA,1d,2026-12-15,99,101,99,100\nNVDA,1d,2026-12-16,105,108,105,107'
    expect(readReference(text, 'NVDA', '1d')).toEqual(rows)
    expect(
      readReference(historySchema + '\nNVDA,1m,2026-12-16T14:30:00Z,1,2,1,2', 'NVDA', '1m')[0].time,
    ).toEqual(stamp('2026-12-16T14:30Z'))
    for (const change of [
      text.replace('NVDA', 'AMD'),
      text.replace('1d', '1h'),
      text.replace('12-15', '02-30'),
      text.replace(',99,', ',1e9,'),
      text.replace(',101,', ',0,'),
      text.replace('symbol', 'ticker'),
      text + ',1',
      'a'.repeat(4 * 1024 * 1024 + 1),
    ])
      expect(() => readReference(change, 'NVDA', '1d')).toThrow()
  })
})
describe('derived price steps on the execution capture', () => {
  it.each(['range', 'renko'] as const)(
    'rebuilds %s from prints alone and restores it after a mode switch or rewind',
    (kind) => {
      const book = new PrintCapture('NVDA', { kind, target: 0.25 })
      const prints = [trade(1, 95), trade(2, 102), trade(3, 105)]
      book.receive(prints)
      const atr = step(atrStep(daily(), '1'))
      expect(book.applyStep(kind, atr)).toBe(true)
      const snapshot = book.get()
      expect(snapshot).toMatchObject({ step: atr, settings: { kind, target: 5 }, used: 3, volume: 6 })
      const fixed = new PrintCapture('NVDA', { kind, target: 5 })
      fixed.receive(prints)
      expect(snapshot.bars).toEqual(fixed.get().bars)
      book.select('ticks')
      book.select(kind)
      expect(book.get().bars).toEqual(snapshot.bars)
      book.rewind()
      expect(book.get()).toMatchObject({ step: atr, used: 0, bars: [] })
      book.receive(prints.slice(0, 2))
      expect(book.get().bars.at(-1)?.close).toBe(102)
      book.receive([trade(4, 110, Date.parse('2026-12-18T05:00Z'))])
      expect(book.get()).toMatchObject({ day: '2026-12-18', used: 1, settings: { kind, target: 0.25 } })
      expect(book.get().step).toBeUndefined()
      expect(book.applyStep(kind, atr)).toBe(false)
    },
  )
  it('keeps tick and ATR sources separate and clears prior history on loss of access', () => {
    const book = new PrintCapture('NVDA')
    book.receive([trade(1, 100), trade(2, 100.35)])
    const ticks = step(tickStep('5', '0.07'))
    const atr = step(atrStep(daily(), '1'))
    book.select('range')
    expect(book.applyStep('range', ticks)).toBe(true)
    expect(book.get().bars).toMatchObject([{ complete: true, trades: 2 }])
    book.select('renko')
    expect(book.applyStep('renko', atr)).toBe(true)
    book.receive([{ type: 'issue', symbol: 'NVDA', feed: 'prints' }])
    expect(book.get()).toMatchObject({ denied: true, bars: [] })
    expect(book.get().step).toBeUndefined()
    expect(book.applyStep('renko', atr)).toBe(false)
    book.select('range')
    expect(book.get().step).toEqual(ticks)
    book.configure({ kind: 'range', target: 0.35 })
    expect(book.get().step).toBeUndefined()
  })
  it('rejects stale modes, changed targets and wrong-symbol references atomically', () => {
    const book = new PrintCapture('AMD', { kind: 'range', target: 1 })
    book.receive([{ ...trade(1, 100), symbol: 'AMD' }])
    const before = book.get()
    const ticks = step(tickStep('5', '0.1'))
    expect(book.applyStep('range', step(atrStep(daily(), '1')))).toBe(false)
    expect(book.applyStep('renko', ticks)).toBe(false)
    expect(book.applyStep('range', { ...ticks, target: 5 })).toBe(false)
    expect(book.get()).toBe(before)
  })
})
