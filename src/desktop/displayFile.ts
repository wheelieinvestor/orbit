import type { Interval, Session, Source } from '../../shared/model.ts'
import { intervals } from '../../shared/symbols.ts'
import { readSettings, type Settings } from '../charts/settings.ts'
import { defaultAppearance, timeKeys } from '../charts/appearance.ts'
import { deviceStorage } from '../lib/deviceStorage.ts'
import { layouts, parseWorkspace, type Workspace } from '../lib/store.ts'
import { chartCounts, readPaneSetup, type PaneSetup } from './chartLayout.ts'
import { cells, maxCells, readGrids, widgets, type Cell, type Grid, type Widget } from './gridModel.ts'
import { parseDocks } from './docks.ts'

const format = 'orbit.chart-display'
const version = 1
export const maxDisplayBytes = 64 * 1024
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const deskKey = 'current.v1.desk'
const viewKey = 'current.v1.flex-view'
const quoteKey = 'current.v1.quote-text'
const quoteText = (v: unknown): 'small' | 'standard' | 'large' =>
  v === 'small' || v === 'large' ? v : 'standard'
const gridKey = (source: Source) => 'current.v1.flex-grid.v1.' + source
const setupKey = (source: Source, i: number) => 'current.v1.chart-setup.v1.' + source + '.' + i
const paneKey = (source: Source, i: number) => 'current:charts:v1:' + source + '-' + i
const invalid = () =>
  new Error('Choose a valid Orbit chart settings file. The current display has not changed.')

// Never spread workspace, pane, or chart objects into a transfer. Even locally
// stored values pass through allowlists before reaching a file or its preview.
function displayDesk(w: Workspace) {
  const d = parseDocks(w.docks)
  return {
    layout: w.layout,
    classic: w.classic,
    dense: w.dense,
    sidebar: w.sidebar,
    sideWidth: w.sideWidth,
    ticket: w.ticket,
    ladder: w.ladder,
    bottom: w.bottom,
    docks: {
      watchSide: d.watchSide,
      ticketWidth: d.ticketWidth,
      ticket: d.ticket,
      ribbon: d.ribbon,
      density: d.density,
    },
    sizes: { x: w.sizes.x, y: w.sizes.y },
  }
}
function chart(input: unknown): Settings {
  const s = readSettings(input),
    a = s.appearance
  return {
    style: s.style,
    // readSettings reconstructs each optional extension from an allowlist.
    // Omitting absent extensions keeps original v1 documents valid.
    ...(s.tracks ? { tracks: s.tracks } : {}),
    ...(s.strokes ? { strokes: s.strokes } : {}),
    ...(s.span ? { span: s.span } : {}),
    ...(s.bucket ? { bucket: s.bucket } : {}),
    ...(s.tools ? { tools: s.tools } : {}),
    ...(s.leftStudy ? { leftStudy: s.leftStudy } : {}),
    volume: s.volume,
    profile: s.profile,
    profileRows: s.profileRows,
    sma: s.sma,
    ema: s.ema,
    vwap: s.vwap,
    macd: s.macd,
    previousClose: s.previousClose,
    smaPeriod: s.smaPeriod,
    emaPeriod: s.emaPeriod,
    macdFast: s.macdFast,
    macdSlow: s.macdSlow,
    macdSignal: s.macdSignal,
    indicators: s.indicators.map(({ id, period, factor, stroke, hidden }) => ({
      id,
      period,
      factor,
      ...(stroke ? { stroke } : {}),
      ...(hidden ? { hidden: true } : {}),
    })),
    appearance: {
      scale: a.scale,
      crosshair: a.crosshair,
      background: a.background,
      expansion: a.expansion,
      upperMargin: a.upperMargin,
      lowerMargin: a.lowerMargin,
      horizontalGrid: a.horizontalGrid,
      verticalGrid: a.verticalGrid,
      priceAxis: a.priceAxis,
      ...(a.leftAxis ? { leftAxis: true } : {}),
      timeAxis: a.timeAxis,
      navigator: a.navigator,
      shadeExtended: a.shadeExtended,
      rollover: a.rollover,
      expirationFriday: a.expirationFriday,
      markYears: a.markYears,
      legend: a.legend,
      ohlc: a.ohlc,
      lastLine: a.lastLine,
      lastLabel: a.lastLabel,
      hollow: a.hollow,
      wicks: a.wicks,
      lineWidth: a.lineWidth,
      matchVolume: a.matchVolume,
      fitHighLow: a.fitHighLow,
      fitStudies: a.fitStudies,
      fitLevels: a.fitLevels,
      inverted: a.inverted,
      bubbles: a.bubbles,
      percentBubbles: a.percentBubbles,
      colors: Object.fromEntries(
        Object.entries(a.colors).filter(([key]) =>
          ['up', 'down', 'volumeUp', 'volumeDown', 'blue', 'grid', 'cursor'].includes(key),
        ),
      ),
    },
  }
}
interface AppearanceSlot {
  interval: Interval
  session: Session
  settings: Settings
}
type GridShape =
  | { kind: 'right' | 'below'; ratio: number; a: GridShape; b: GridShape }
  | {
      kind: 'cell'
      widget: Widget
      interval: Interval
      session: Session
      phoneScale: number
      settings: Settings | null
    }
export interface DisplayFile {
  format: typeof format
  version: typeof version
  desk: ReturnType<typeof displayDesk>
  quoteText: ReturnType<typeof quoteText>
  panes: AppearanceSlot[]
  layouts: PaneSetup[]
  flexible: GridShape | null
}

function timeFrame(row: Partial<AppearanceSlot>) {
  return {
    interval: intervals.find((v) => v === row?.interval) ?? '5m',
    session: row?.session === 'extended' ? ('extended' as const) : ('regular' as const),
  }
}

// No cell id, symbol, list reference, pinned ticker, saved-grid name or link
// value is part of the document. A fixed depth cap bounds the tree walk.
function gridShape(input: unknown, settingsFor?: (id: number) => Settings): GridShape {
  let count = 0,
    chains = 0
  function visit(raw: unknown, depth: number): GridShape {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || depth >= maxCells) throw invalid()
    const row = raw as Record<string, unknown>
    if (row.kind === 'right' || row.kind === 'below') {
      const ratio = row.ratio
      if (typeof ratio !== 'number' || !Number.isInteger(ratio) || ratio < 15 || ratio > 85)
        throw invalid()
      return { kind: row.kind, ratio, a: visit(row.a, depth + 1), b: visit(row.b, depth + 1) }
    }
    if (
      row.kind !== 'cell' ||
      ++count > maxCells ||
      typeof row.widget !== 'string' ||
      !Object.hasOwn(widgets, row.widget)
    )
      throw invalid()
    const widget = row.widget as Widget
    if (widget === 'options' && ++chains > 1) throw invalid()
    const scale = row.phoneScale
    const phoneScale =
      typeof scale === 'number' && Number.isInteger(scale) && scale >= 75 && scale <= 175 ? scale : 100
    return {
      kind: 'cell',
      widget,
      phoneScale,
      ...timeFrame(row),
      settings:
        widget === 'chart' ? (settingsFor ? settingsFor((raw as Cell).id) : chart(row.settings)) : null,
    }
  }
  return visit(input, 0)
}

function readLocal(store: Store, key: string): unknown {
  const value = store.getItem(key)
  if (value === null) return null
  try {
    return JSON.parse(value)
  } catch {
    throw new Error('Could not read the current display settings.')
  }
}

export function captureDisplay(source: Source, store: Store = deviceStorage()): DisplayFile {
  const w = parseWorkspace(readLocal(store, deskKey))
  const load = (i: number) => chart(readLocal(store, paneKey(source, i)))
  const flex = readLocal(store, viewKey) === true
  return {
    format,
    version,
    desk: displayDesk(w),
    quoteText: quoteText(readLocal(store, quoteKey)),
    panes: w.panes.map((pane, i) => ({ ...timeFrame(pane), settings: load(i) })),
    layouts: layouts.map((layout, i) =>
      readPaneSetup(readLocal(store, setupKey(source, i)), chartCounts[layout]),
    ),
    flexible: flex
      ? gridShape(readGrids(readLocal(store, gridKey(source)), w.group).layout, (id) => load(100 + id))
      : null,
  }
}
const axisFields = [
  'wicks',
  'lineWidth',
  'matchVolume',
  'fitHighLow',
  'fitStudies',
  'fitLevels',
  'inverted',
  'bubbles',
  'percentBubbles',
] as const

function matches(input: unknown, expected: unknown): boolean {
  if (input === expected) return true
  if (!input || !expected || typeof input !== 'object' || typeof expected !== 'object') return false
  if (Array.isArray(input) !== Array.isArray(expected)) return false
  // Older v1 records predate the navigator, axis controls and date guides.
  // Only accept the complete legacy shapes. Never fill holes in a partial
  // new settings block or relax validation for the rest of the document.
  if ('navigator' in expected && expected.navigator === false && !Object.hasOwn(input, 'navigator'))
    return matches({ ...input, navigator: false }, expected)
  if ('wicks' in expected && axisFields.every((k) => !Object.hasOwn(input, k))) {
    const legacy = Object.fromEntries(axisFields.map((k) => [k, defaultAppearance[k]]))
    return matches({ ...input, ...legacy }, expected)
  }
  if ('shadeExtended' in expected && timeKeys.every((k) => !Object.hasOwn(input, k))) {
    return matches(
      { ...input, ...Object.fromEntries(timeKeys.map((k) => [k, defaultAppearance[k]])) },
      expected,
    )
  }
  return (
    Object.keys(input).length === Object.keys(expected).length &&
    Object.entries(expected).every(
      ([k, v]) => Object.hasOwn(input, k) && matches((input as Record<string, unknown>)[k], v),
    )
  )
}
function validate(input: unknown): DisplayFile {
  const raw = input as Partial<DisplayFile>
  if (
    raw?.format !== format ||
    raw.version !== version ||
    !Array.isArray(raw.panes) ||
    raw.panes.length !== 4 ||
    !Array.isArray(raw.layouts) ||
    raw.layouts.length !== layouts.length
  )
    throw invalid()
  const out: DisplayFile = {
    format,
    version,
    desk: displayDesk(parseWorkspace(raw.desk)),
    quoteText: quoteText(raw.quoteText),
    panes: raw.panes.map((p) => ({ ...timeFrame(p), settings: chart(p?.settings) })),
    layouts: layouts.map((layout, i) => readPaneSetup(raw.layouts?.[i], chartCounts[layout])),
    flexible: raw.flexible === null ? null : gridShape(raw.flexible),
  }
  if (!matches(input, out)) throw invalid()
  return out
}
export function parseDisplay(text: string): DisplayFile {
  if (text.length > maxDisplayBytes || new TextEncoder().encode(text).length > maxDisplayBytes)
    throw new Error('Choose a chart settings file smaller than 64 KB.')
  try {
    return validate(JSON.parse(text))
  } catch {
    throw invalid()
  }
}

export function exportDisplay(source: Source, store: Store = deviceStorage()) {
  return JSON.stringify(captureDisplay(source, store))
}

export function gridWidgets(shape: GridShape): Widget[] {
  return shape.kind === 'cell' ? [shape.widget] : [...gridWidgets(shape.a), ...gridWidgets(shape.b)]
}

// Reserve all existing ids before allocating any new slot. Keep destination
// links, pins and local watchlist choices in reading order where slots overlap.
function mergeGrid(
  shape: GridShape,
  local: Grid,
  w: Workspace,
  saveChart: (id: number, settings: Settings) => void,
): Grid {
  const old = cells(local)
  const ids = new Set(old.map((c) => c.id))
  let slot = 0
  function build(tree: GridShape): Grid {
    if (tree.kind !== 'cell')
      return { kind: tree.kind, ratio: tree.ratio, a: build(tree.a), b: build(tree.b) }
    const previous = old[slot++]
    let id = previous?.id
    if (!previous) {
      id = 1
      while (ids.has(id)) id++
      ids.add(id)
    }
    if (tree.settings) saveChart(100 + id, tree.settings)
    return {
      kind: 'cell',
      id,
      widget: tree.widget,
      interval: tree.interval,
      session: tree.session,
      group: previous?.group ?? w.group,
      pinned: previous?.pinned ?? null,
      list: previous?.list ?? null,
      ...(tree.phoneScale === 100 ? {} : { phoneScale: tree.phoneScale }),
    }
  }
  return build(shape)
}

// Validate the entire file, resolve the destination's own state, and prepare
// every serialized value before starting writes. Restore old entries if a demo
// browser rejects a write (e.g. limited quota). Connected storage is in-memory.
export function applyDisplay(input: DisplayFile, source: Source, store: Store = deviceStorage()) {
  const doc = validate(input)
  const w = parseWorkspace(readLocal(store, deskKey))
  const writes = new Map<string, string>()
  const saveChart = (id: number, settings: Settings) =>
    writes.set(paneKey(source, id), JSON.stringify(settings))
  doc.panes.forEach((p, i) => saveChart(i, p.settings))
  doc.layouts.forEach((setup, i) => writes.set(setupKey(source, i), JSON.stringify(setup)))
  if (doc.flexible) {
    const grid = readGrids(readLocal(store, gridKey(source)), w.group)
    const layout = mergeGrid(doc.flexible, grid.layout, w, saveChart)
    writes.set(gridKey(source), JSON.stringify({ layout, saved: grid.saved }))
  }
  writes.set(viewKey, JSON.stringify(!!doc.flexible))
  writes.set(quoteKey, JSON.stringify(doc.quoteText))
  const panes = w.panes.map((pane, i) => ({ ...pane, ...timeFrame(doc.panes[i]) }))
  writes.set(deskKey, JSON.stringify({ ...w, ...doc.desk, panes }))
  const entries = Array.from(writes, ([key, value]) => ({ key, value, old: store.getItem(key) })).filter(
    (e) => e.old !== e.value,
  )
  let saved = 0
  try {
    for (const entry of entries) {
      store.setItem(entry.key, entry.value)
      saved++
    }
  } catch {
    let recovered = true
    for (let i = saved - 1; i >= 0; i--) {
      const { key, old } = entries[i]
      try {
        if (old === null) store.removeItem(key)
        else store.setItem(key, old)
      } catch {
        recovered = false
      }
    }
    throw new Error(
      recovered
        ? 'Unable to save settings. The previous display was restored.'
        : 'Storage failed during recovery. Check the display settings before continuing.',
    )
  }
}
