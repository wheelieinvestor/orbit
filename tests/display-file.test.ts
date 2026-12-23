import { describe, expect, it } from 'vitest'
import { ids, newStudy } from '../src/charts/indicators.ts'
import { defaultWorkspace } from '../src/lib/store.ts'
import {
  applyDisplay,
  captureDisplay,
  exportDisplay,
  gridWidgets,
  maxDisplayBytes,
  parseDisplay,
} from '../src/desktop/displayFile.ts'
import { cells, readGrids, split, templates } from '../src/desktop/gridModel.ts'

const desk = 'current.v1.desk'
const flex = 'current.v1.flex-view'
const book = 'current.v1.flex-grid.v1.'
const setup = 'current.v1.chart-setup.v1.'
const chart = 'current:charts:v1:'
function memory() {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
    put: (key: string, value: unknown) => values.set(key, JSON.stringify(value)),
    read: (key: string) => JSON.parse(values.get(key) ?? 'null'),
  }
}
function sample() {
  const state = memory()
  const w = defaultWorkspace()
  const layout = templates(2)['Market view']
  const [first] = cells(layout)
  Object.assign(first, { phoneScale: 125, pinned: 'AAPL', list: 'Private', extra: 'secret' })
  state.put(desk, {
    ...w,
    classic: true,
    dense: true,
    sideWidth: 308,
    symbol: 'AAPL',
    sidebar: false,
    ticket: false,
    bottom: false,
    layout: 'Three stacked',
    sizes: { x: 60, y: 35, note: 'secret' },
    account: 'secret',
    watchlists: [{ name: 'Private', symbols: ['AAPL'] }],
    docks: {
      watchSide: 'right',
      ticket: 'overlay',
      ticketWidth: 325,
      ribbon: 'secret',
      density: 'tight',
      name: 'Private',
    },
    panes: [{ interval: '1h', session: 'extended', group: 2, pinned: 'AAPL' }],
  })
  state.put(flex, true)
  state.put('current.v1.quote-text', 'large')
  state.put(book + 'demo', { layout, saved: [{ name: 'Private', layout }] })
  state.put(setup + 'demo.5', {
    orientation: 'top',
    bands: { y3: [25, 35, 40], title: 'secret' },
    summary: 37,
    label: 'Private',
  })
  const prefs = {
    style: 'bars',
    macd: true,
    sma: true,
    smaPeriod: 75,
    indicators: [
      { id: 'rsi', period: 14, factor: 1, script: 'secret' },
      { id: 'Private', period: 10, factor: 1 },
    ],
    appearance: {
      scale: 'log',
      priceAxis: false,
      crosshair: 'close',
      background: 'navy',
      colors: { up: '#AbCdEf', down: 'Private', name: 'secret' },
    },
    drawings: [{ type: 'price', price: 134.57 }],
    script: 'secret',
  }
  state.put(chart + 'demo-0', prefs)
  state.put(chart + 'demo-101', prefs)
  state.put(chart + 'demo-0:marks:AAPL', [{ type: 'price', price: 134.57 }])
  return state
}
describe('portable display preferences', () => {
  it('loads time guides as a complete block and accepts intact pre-guide settings', () => {
    const state = sample()
    const guides = { rollover: true, markYears: true, expirationFriday: true, shadeExtended: true }
    state.put(chart + 'demo-0', { appearance: { ...guides, expansion: 1000 } })
    const file = parseDisplay(exportDisplay('demo', state))
    expect(file.panes[0].settings.appearance).toMatchObject({ ...guides, expansion: 1000 })
    const old = JSON.stringify(file, (key, v) => (Object.hasOwn(guides, key) ? undefined : v))
    expect(parseDisplay(old).panes[0].settings.appearance.shadeExtended).toBe(false)
    expect(() =>
      parseDisplay(JSON.stringify(file, (key, v) => (key === 'rollover' ? undefined : v))),
    ).toThrow()
    expect(() =>
      parseDisplay(JSON.stringify(file, (key, v) => (key === 'shadeExtended' ? 'yes' : v))),
    ).toThrow()
  })
  it('round trips new price controls, preserves original layouts and rejects partial or malformed controls', () => {
    const state = sample()
    const axis = {
      wicks: false,
      lineWidth: 4,
      matchVolume: true,
      fitHighLow: true,
      fitStudies: false,
      fitLevels: true,
      inverted: true,
      bubbles: 'loaded',
      percentBubbles: true,
    }
    const prefs = {
      appearance: { ...axis, scale: 'percent', colors: { cursor: '#1199AA' } },
      levels: [{ price: 123.4567 }],
    }
    for (const id of [0, 101]) state.put(chart + 'demo-' + id, prefs)
    const text = exportDisplay('demo', state)
    expect(text).not.toContain('123.4567')
    const file = parseDisplay(text)
    expect(file.panes[0].settings.appearance).toMatchObject({ ...axis, colors: { cursor: '#1199aa' } })
    expect(file.flexible).toMatchObject({ a: { settings: { appearance: axis } } })
    const old = JSON.stringify(file, (key, value) =>
      Object.hasOwn(axis, key) || key === 'navigator' || key === 'cursor' ? undefined : value,
    )
    const imported = parseDisplay(old)
    expect(imported.panes[0].settings.appearance).toMatchObject({
      scale: 'percent',
      lineWidth: 2,
      wicks: true,
      fitStudies: true,
      inverted: false,
      bubbles: 'off',
      matchVolume: false,
      fitLevels: false,
      fitHighLow: false,
      percentBubbles: false,
      navigator: false,
    })
    expect(imported.flexible).toMatchObject({
      a: { settings: { appearance: { scale: 'percent', wicks: true, inverted: false } } },
    })
    for (const change of [
      { lineWidth: 5 },
      { bubbles: 'all' },
      { fitLevels: 1 },
      { inverted: 'true' },
      { wicks: undefined },
      { colors: { cursor: 'private' } },
    ]) {
      const bad = JSON.parse(text)
      Object.assign(bad.panes[0].settings.appearance, change)
      expect(() => parseDisplay(JSON.stringify(bad))).toThrow('valid Orbit')
    }
  })
  it('only serializes known preferences even with untrusted local data', () => {
    const json = exportDisplay('demo', sample())
    expect(json).not.toMatch(
      /Private|secret|AAPL|NVDA|SPY|QQQ|134\.57|script|drawing|pinned|group|account|watchlists|symbol|demo|aries/i,
    )
    const result = parseDisplay(json)
    expect(result.quoteText).toBe('large')
    const dirty = sample()
    dirty.put('current.v1.quote-text', 'AAPL')
    expect(captureDisplay('demo', dirty).quoteText).toBe('standard')
    expect(result.desk).toMatchObject({
      layout: 'Three stacked',
      classic: true,
      dense: true,
      sideWidth: 308,
      sidebar: false,
      ticket: false,
      bottom: false,
      sizes: { x: 60, y: 35 },
      docks: {
        watchSide: 'right',
        ticket: 'overlay',
        ticketWidth: 325,
        ribbon: 'auto',
        density: 'tight',
      },
    })
    expect(result.layouts[5]).toEqual({ orientation: 'top', bands: { y3: [25, 35, 40] }, summary: 37 })
    expect(result.panes[0]).toMatchObject({
      interval: '1h',
      session: 'extended',
      settings: {
        style: 'bars',
        macd: true,
        sma: true,
        smaPeriod: 75,
        indicators: [{ id: 'rsi', period: 14, factor: 1 }],
        appearance: {
          scale: 'log',
          priceAxis: false,
          background: 'navy',
          crosshair: 'close',
          colors: { up: '#abcdef' },
        },
      },
    })
    expect(gridWidgets(result.flexible!)).toEqual(['chart', 'quote', 'watchlist'])
    expect(result.flexible).toMatchObject({
      kind: 'right',
      ratio: 62,
      a: { phoneScale: 125, settings: { style: 'bars' } },
    })
  })
  it('preserves destination watchlists, symbols, pins, chart links and saved grids across sources', () => {
    const doc = parseDisplay(exportDisplay('demo', sample()))
    const state = memory()
    const w = defaultWorkspace()
    w.symbol = w.links[2] = 'TSLA'
    w.group = 2
    w.panes[0].pinned = 'MSFT'
    w.panes[0].group = 1
    w.tab = 'MarketWatch'
    state.put(desk, w)
    const layout = templates(1)['Single cell']
    Object.assign(cells(layout)[0], { id: 4, pinned: 'META', list: 'Leaders' })
    const saved = [{ name: 'My setup', layout }]
    state.put(book + 'aries', { layout, saved })
    state.put(chart + 'aries-0:marks:MSFT', [{ type: 'price', price: 22 }])
    applyDisplay(doc, 'aries', state)
    expect(state.read(desk)).toEqual({
      ...w,
      ...doc.desk,
      panes: w.panes.map((pane, i) => ({
        ...pane,
        interval: doc.panes[i].interval,
        session: doc.panes[i].session,
      })),
    })
    const result = readGrids(state.read(book + 'aries'))
    expect(result.saved).toEqual(saved)
    expect(cells(result.layout)).toMatchObject([
      { id: 4, group: 1, pinned: 'META', list: 'Leaders', phoneScale: 125 },
      { id: 1, group: 2, pinned: null },
      { id: 2, group: 2, pinned: null },
    ])
    expect(state.read(chart + 'aries-104')).toEqual(doc.panes[0].settings)
    expect(state.read(chart + 'aries-0:marks:MSFT')).toEqual([{ type: 'price', price: 22 }])
    expect(state.read(setup + 'aries.5')).toEqual(doc.layouts[5])
    expect(state.read(chart + 'demo-0')).toBeNull()
    expect(captureDisplay('aries', state)).toEqual(doc)
  })
  it('keeps the inactive grid intact when restoring a fixed layout', () => {
    const state = sample()
    const before = state.getItem(book + 'demo')
    const doc = captureDisplay('aries', memory())
    applyDisplay(doc, 'demo', state)
    expect(state.getItem(book + 'demo')).toBe(before)
    expect(state.read(flex)).toBe(false)
    expect(captureDisplay('demo', state)).toEqual(doc)
  })
  it('rejects malformed and unexpected fields before any writes', () => {
    const state = sample()
    const before = new Map(state.values)
    const d = captureDisplay('demo', state)
    const p = d.panes[0]
    const bad = [
      null,
      { ...d, format: 'wrong' },
      { ...d, version: 2 },
      { ...d, quoteText: 'AAPL' },
      { ...d, symbol: 'AAPL' },
      { ...d, desk: { ...d.desk, docks: { ...d.desk.docks, density: 'AAPL' } } },
      { ...d, layouts: d.layouts.map((v, i) => (i === 0 ? { ...v, orientation: 'matrix' } : v)) },
      { ...d, flexible: { ...d.flexible, ratio: -1 } },
      { ...d, flexible: { ...d.flexible, a: { kind: 'cell', widget: 'constructor' } } },
      ...[
        { interval: 'now' },
        { settings: { ...p.settings, script: 'secret' } },
        {
          settings: {
            ...p.settings,
            appearance: { ...p.settings.appearance, colors: { up: 'javascript:secret' } },
          },
        },
      ].map((change) => ({ ...d, panes: [{ ...p, ...change }, ...d.panes.slice(1)] })),
    ]
    for (const entry of bad) {
      expect(() => parseDisplay(JSON.stringify(entry))).toThrow('valid Orbit')
      expect(() => applyDisplay(entry as typeof d, 'demo', state)).toThrow()
      expect(state.values).toEqual(before)
    }
    expect(() => parseDisplay('{')).toThrow('valid Orbit')
    expect(() => parseDisplay('é'.repeat(maxDisplayBytes / 2 + 1))).toThrow('64 KB')
    expect(() =>
      parseDisplay(exportDisplay('demo', state).replace('{', '{"__proto__":{"name":"Private"},')),
    ).toThrow('valid Orbit')
  })
  it('rolls back overwritten and newly created entries after a failed write', () => {
    const state = memory()
    state.put(chart + 'aries-0', { style: 'line' })
    state.put(desk, defaultWorkspace())
    const before = new Map(state.values)
    const doc = captureDisplay('demo', sample())
    const store = {
      ...state,
      setItem(key: string, value: string) {
        if (key === desk) throw Error('secret')
        state.setItem(key, value)
      },
    }
    expect(() => applyDisplay(doc, 'aries', store)).toThrow('previous display was restored')
    expect(state.values).toEqual(before)
  })
  it('round-trips deeply nested eight-chart grids with all supported studies within the file limit', () => {
    const state = memory()
    let layout = templates()['Single cell']
    for (let i = 0; i < 7; i++) layout = split(layout, 'a'.repeat(i), 'below')
    state.put(book + 'demo', { layout, saved: [] })
    state.put(flex, true)
    for (const id of [0, 1, 2, 3, 101, 102, 103, 104, 105, 106, 107, 108]) {
      state.put(chart + 'demo-' + id, { indicators: ids.map(newStudy) })
    }
    const json = exportDisplay('demo', state)
    expect(json.length).toBeLessThan(maxDisplayBytes)
    expect(gridWidgets(parseDisplay(json).flexible!)).toHaveLength(8)
  })
})
