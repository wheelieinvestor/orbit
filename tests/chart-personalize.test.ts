import { expect, it } from 'vitest'
import { type Bar } from '../shared/model.ts'
import {
  type ChartSpan,
  heikinAshi,
  readSpan,
  relativeLabel,
  spanBars,
  tradingDate,
  trendPaint,
  validBounds,
} from '../src/charts/chartModes.ts'
import {
  chartSetKey,
  readNamed,
  readStyle,
  readFrame,
  readStudySet,
  setName,
  studyPatch,
  stylePatch,
} from '../src/charts/chartSets.ts'
import { newStudy, calculate } from '../src/charts/indicators.ts'
import { chartColors } from '../src/charts/palette.ts'
import { defaults, readSettings } from '../src/charts/settings.ts'
import { averageTrack, maxTracks, newTrack, readTracks, stroke } from '../src/charts/studyLines.ts'
import { movingAverage } from '../src/charts/studies.ts'
import { readTools } from '../src/charts/toolActions.ts'
import { exportDisplay, parseDisplay } from '../src/desktop/displayFile.ts'

const bar = (open: number, close: number, time = 1): Bar => ({
  open,
  close,
  time,
  low: Math.min(open, close) - 1,
  high: Math.max(open, close) + 3,
  volume: 1,
})
const prices = [bar(10, 14), bar(21, 19, 2), bar(10, 10, 3), bar(10, 13, 4)]
const track = { ...newTrack([]), period: 2 }
const line = { ...stroke('#1337ee'), width: 3 as const, pattern: 'Dotted' as const }

it('does not rewrite executable prices when deriving synthetic bars or use future candles', () => {
  const raw = structuredClone(prices)
  const candles = heikinAshi(prices)
  expect(candles[0]).toMatchObject({ open: 12, close: 12.5, high: 17, low: 9, time: 1 })
  expect(candles[1]).toMatchObject({ open: 12.25, close: 20.5, low: 12.25, high: 24 })
  expect(candles[2]).toMatchObject({ open: 16.375, close: 10.5, high: 16.375 })
  expect(candles.slice(0, 2)).toEqual(heikinAshi(prices.slice(0, 2)))
  expect(prices).toEqual(raw)
})
it('uses a close-to-close border and an open-to-close fill for Candle Trend', () => {
  const p = chartColors(true)
  expect(trendPaint(prices[0], undefined, p)).toMatchObject({
    color: 'transparent',
    borderColor: p.axis,
  })
  expect(trendPaint(prices[1], prices[0], p)).toEqual({
    color: p.up,
    borderColor: p.up,
    wickColor: p.up,
  })
  expect(trendPaint(prices[2], prices[1], p)).toMatchObject({
    color: 'transparent',
    borderColor: p.down,
  })
  expect(trendPaint(bar(11, 10), prices[2], p)).toMatchObject({ color: p.axis, borderColor: p.axis })
})
it('can use a single close as the percentage reference and rejects reversed or nonfinite axes', () => {
  expect(relativeLabel(123.45, 100)).toBe('23.45%')
  expect(relativeLabel(12, 15)).toBe('-20.00%')
  expect(relativeLabel(42, 0)).toBe('—')
  expect(relativeLabel(99.9999, 100)).toBe('0.00%')
  expect(validBounds({ from: 0, to: 10 })).toBe(true)
  for (const [from, to] of [
    [-1, 5],
    [10, 1],
    [10, 10],
    [1, Infinity],
    [1, NaN],
    [0, 1e15],
  ])
    expect(validBounds({ from, to })).toBe(false)
})
it('anchors spans to revealed Eastern sessions and dates without truncating the study input', () => {
  const dates = ['2024-02-29', '2024-03-01', '2024-03-28', '2024-03-31', '2024-04-01', '2025-01-01']
  const daily = dates.map((day) => bar(1, 2, Date.parse(day) / 1000))
  const span = (unit: ChartSpan['unit'], n: number, count = daily.length) =>
    spanBars(daily.slice(0, count), { unit, count: n }, false)
  expect(span('months', 1, 4)).toEqual({ count: 3, partial: false })
  expect(span('months', 1, 5)).toEqual({ count: 3, partial: false })
  expect(span('years', 1)).toEqual({ count: 6, partial: true })
  expect(span('ytd', 1)).toEqual({ count: 1, partial: false })
  expect(span('bars', 30, 4)).toEqual({ count: 4, partial: true })
  expect(span('all', 1, 4)).toEqual({ count: 4, partial: false })
  const evening = ['2026-03-07T00:30:00Z', '2026-03-09T14:30:00Z', '2026-03-10T00:00:00Z'].map((s) =>
    bar(1, 2, Date.parse(s) / 1000),
  )
  expect(tradingDate(evening[2].time, true)).toBe('2026-03-09')
  expect(spanBars(evening, { unit: 'days', count: 1 }, true)).toEqual({ count: 2, partial: false })
  for (const item of [
    { unit: 'ytd', count: 2 },
    { unit: 'days', count: -1 },
    { unit: 'bars', count: 1.5 },
    { unit: 'years', count: 1000 },
    { unit: 'toString', count: 1 },
  ])
    expect(readSpan(item)).toBeUndefined()
})
it('keeps separate seeded overlays with different sources, lengths and methods', () => {
  for (const method of ['sma', 'ema'] as const) {
    const values = averageTrack(prices, { ...track, method }).values
    expect(values[0]).toBeNaN()
    expect(values.slice(1)).toEqual([...movingAverage(prices, 2, method).values()])
  }
  expect(averageTrack(prices, { ...track, method: 'wma', input: 'open' }).values[1]).toBeCloseTo(
    (10 + 2 * 21) / 3,
  )
  expect(averageTrack(prices, { ...track, method: 'rma', input: 'hlc3' }).values[2]).toBeCloseTo(
    ((17 + 9 + 14 + 24 + 18 + 19) / 6 + (13 + 9 + 10) / 3) / 2,
  )
  expect(
    averageTrack(prices, { ...track, method: 'hma', period: 1, input: 'ohlc4' }).values[0],
  ).toBeCloseTo(12.5)
  expect(averageTrack(prices, { ...track, input: 'hl2' }).values[1]).toBeCloseTo(17)
  const study = calculate(prices, { ...newStudy('bb'), period: 2, stroke: line })
  expect(study.lines.map((l) => l.color)).toEqual(['#1337ee', '#1337ee99', '#1337ee'])
  expect(
    readTracks([
      null,
      {},
      track,
      { ...track, method: 'constructor' },
      { ...track, color: 'url(a)' },
      { ...track, width: 5 },
    ]),
  ).toEqual([track])
  expect(readTracks(Array(14).fill(track))).toHaveLength(maxTracks)
})
it('keeps unrelated chart state and removes old custom lines when applying a saved set', () => {
  const original = readSettings({
    ...defaults,
    style: 'candleTrend',
    emaPeriod: 17,
    strokes: { ema: line },
    tools: ['fit', 'volume'],
    span: { unit: 'days', count: 3 },
    tracks: [track],
  })
  const after = { ...original, ...studyPatch(defaults) }
  expect(after).toMatchObject({
    style: 'candleTrend',
    emaPeriod: 9,
    tools: ['fit', 'volume'],
    span: original.span,
  })
  expect(after.tracks).toBeUndefined()
  expect(after.strokes).toBeUndefined()
  const saved = readStyle({ chart: { ...original, ticker: 'Private' }, withStudies: false })!
  expect(stylePatch(saved)).toEqual({
    appearance: original.appearance,
    style: 'candleTrend',
    span: original.span,
  })
  expect(stylePatch({ ...saved, withStudies: true })).toEqual({
    ...stylePatch(saved),
    ...studyPatch(original),
  })
  expect(JSON.stringify(readStudySet({ ...original, secret: 'Private' }))).not.toMatch(
    /Private|tools|appearance|span/,
  )
})
it('bounds presets, rejects duplicate and invisible labels and restores allowed actions', () => {
  expect(chartSetKey('demo', 'studies')).not.toBe(chartSetKey('aries', 'studies'))
  expect(setName('   ')).toBe('')
  expect(setName('a\u202eb')).toBe('')
  expect(setName('a'.repeat(33))).toBe('')
  const value = { interval: '1m', span: { unit: 'days', count: 1 } }
  expect(
    readNamed(
      [
        { name: 'M', value },
        { name: ' m ', value },
        { name: 'x', value: { ...value, interval: '9h' } },
        null,
      ],
      readFrame,
    ),
  ).toEqual([{ name: 'M', value }])
  expect(readTools(['fit', 'fit', '__proto__', 'log', 'send'])).toEqual(['fit', 'log'])
})
it('round trips the new display options but rejects injected fields and accepts v1 displays', () => {
  const preferences = {
    style: 'heikin',
    appearance: { scale: 'percent', crosshair: 'horizontal' },
    bucket: { base: '1m', minutes: 3, token: 'Hidden' },
    syncGroup: 'Hidden',
    drawings: [{ type: 'note', label: 'Hidden' }],
    formula: 'Hidden',
    setName: 'Hidden',
    tracks: [{ ...track, privateNote: 'Hidden' }],
    strokes: { vwap: line },
    tools: ['fit', 'ema'],
    span: { unit: 'weeks', count: 3 },
    indicators: [{ ...newStudy('rsi'), stroke: line, hidden: true }],
    bounds: { from: 123.45, to: 250 },
    name: 'Hidden',
  }
  const dump = (state: unknown) =>
    exportDisplay('demo', {
      setItem() {},
      removeItem() {},
      getItem: (key) => (key === 'current:charts:v1:demo-0' ? JSON.stringify(state) : null),
    })
  const json = dump(preferences)
  expect(json).not.toMatch(/Hidden|bounds|123\.45/)
  expect(parseDisplay(json).panes[0].settings).toEqual(readSettings(preferences))
  const copy = JSON.parse(json)
  copy.panes[0].settings.tracks[0].script = 'untrusted'
  expect(() => parseDisplay(JSON.stringify(copy))).toThrow()
  const old = dump({ style: 'area', indicators: [newStudy('rsi')] })
  expect(old).not.toMatch(/tracks|strokes|tools|span|bucket/)
  expect(parseDisplay(old).panes[0].settings.style).toBe('area')
})
