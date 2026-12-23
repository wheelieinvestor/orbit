import { describe, it, expect } from 'vitest'
import { closestDrawing } from '../src/charts/drawingAlerts.ts'
import { readSettings, defaults } from '../src/charts/settings.ts'
import { readStudySet, stylePatch, studyPatch } from '../src/charts/chartSets.ts'
import { newStudy, ids, calculate } from '../src/charts/indicators.ts'
import { axisOptions, axisState, axisTarget, moveAxisTarget } from '../src/charts/studyAxis.ts'
import { newTrack, averageTrack } from '../src/charts/studyLines.ts'
import { exportDisplay, parseDisplay } from '../src/desktop/displayFile.ts'
import type { Averages } from '../src/charts/plot.ts'
const ema = newTrack([])
const other = newTrack([ema])
const noData = (): Averages => ({
  ema: new Map(),
  sma: new Map(),
  vwap: new Map(),
  macd: null,
  breakAfter: new Set(),
  tracks: [],
  indicators: [],
})
const bars = Array.from({ length: 60 }, (_, i) => ({
  time: 1763904000 + i * 60,
  open: 99 + (i % 3),
  high: 103,
  low: 97,
  close: 98 + (i % 5),
  volume: 125,
}))
const base = {
  ...defaults,
  appearance: { ...defaults.appearance, leftAxis: true as const },
  tracks: [ema, other],
  indicators: [newStudy('rsi'), newStudy('ichimoku')],
  leftStudy: 'rsi' as const,
}
describe('independent study axis', () => {
  it('targets only a visible vertical marker in the price pane and omits price alerts', () => {
    const p = { time: bars[8].time, price: 100 }
    const mark = { type: 'vertical' as const, from: p, to: p }
    const hit = (x: number, y: number, hidden?: true) =>
      closestDrawing([{ ...mark, hidden }], bars, x, 10, y, (v) => v, 150, {
        width: 480,
        height: 200,
        origin: 0,
        editOnly: true,
      })
    expect(hit(8.25, 178)).toEqual({ index: 0, line: 0, connector: true })
    expect(hit(8, 200)).toBeUndefined()
    expect(hit(8.6, 100)).toBeUndefined()
    expect(hit(8, 60, true)).toBeUndefined()
  })
  it('defaults to the original price pane and rejects unknown, disabled and malformed assignments', () => {
    expect(readSettings({})).toEqual(defaults)
    for (const id of [
      'foo',
      'new',
      'toString',
      'unknown',
      'average-1',
      'average-01',
      'macd',
      'sma',
      'rsi',
      [],
      {},
    ]) {
      const s = readSettings({ leftStudy: id, appearance: { leftAxis: 'true' } })
      expect(s.leftStudy).toBeUndefined()
      expect(s.appearance.leftAxis).toBeUndefined()
    }
    for (const id of ids) {
      const s = readSettings({ leftStudy: id, indicators: [newStudy(id)] })
      expect(axisTarget(s)?.id).toBe(id)
    }
  })
  it('remembers a hidden study without using the data of a different plot', () => {
    const a = noData()
    a.indicators = [calculate(bars, newStudy('ichimoku'))]
    expect(axisState(base, a)?.paused).toBe('no values')
    a.indicators.push(calculate(bars, newStudy('rsi')))
    expect(axisState(base, a)?.paused).toBe('')
    expect(axisState({ ...base, appearance: { ...base.appearance, priceAxis: false } }, a)?.paused).toBe(
      'price axis hidden',
    )
    const hidden = readSettings({ ...base, indicators: [{ ...newStudy('rsi'), hidden: true }] })
    expect(axisState(hidden, a)?.paused).toBe('study hidden')
    expect(axisState({ ...base, appearance: defaults.appearance }, a)).toBeUndefined()
  })
  it('resolves reordered averages by source slot and filtered plot index', () => {
    const tmp = readSettings({
      ...base,
      leftStudy: 'average-1',
      tracks: [{ ...ema, hidden: true }, other],
    })
    expect(axisTarget(tmp)).toMatchObject({ id: 'average-1', track: 0, hidden: false })
    expect(axisOptions(tmp).find((o) => o.id === 'average-0')?.track).toBeUndefined()
    const a = noData()
    a.tracks = [averageTrack(bars, other)]
    expect(axisState(tmp, a)?.paused).toBe('')
    expect(moveAxisTarget(tmp, [tmp.tracks![1], tmp.tracks![0]])).toBe('average-0')
    expect(moveAxisTarget(tmp, [tmp.tracks![0]])).toBeUndefined()
    expect(moveAxisTarget(base, [other, ema])).toBe('rsi')
  })
  it('keeps study identities separate from a style without its studies', () => {
    const restored = readStudySet(JSON.parse(JSON.stringify(studyPatch(base))))!
    expect(restored.leftStudy).toBe('rsi')
    const only = stylePatch({ chart: base, withStudies: false })
    expect(only.appearance?.leftAxis).toBe(true)
    expect(only).not.toHaveProperty('leftStudy')
    expect(stylePatch({ chart: base, withStudies: true }).leftStudy).toBe('rsi')
    expect({ ...base, ...studyPatch(defaults) }.leftStudy).toBeUndefined()
  })
  it('round-trips explicit chart and display assignments and rejects a substituted identifier', () => {
    const doc = exportDisplay('demo', {
      getItem: (key) => (key === 'current:charts:v1:demo-0' ? JSON.stringify(base) : null),
      removeItem: () => {},
      setItem: () => {},
    })
    const parsed = parseDisplay(doc)
    expect(parsed.panes[0].settings).toEqual(base)
    expect(parsed.panes[1].settings).toEqual(defaults)
    expect(() => parseDisplay(doc.replace('"leftStudy":"rsi"', '"leftStudy":"other"'))).toThrow()
    expect(() => parseDisplay(doc.replace('"leftAxis":true', '"leftAxis":1'))).toThrow()
  })
})
