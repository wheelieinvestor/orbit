import { expect, it } from 'vitest'
import { defaultWorkspace } from '../src/lib/store.ts'
import {
  editDisplayPresets,
  maxDisplayPresets,
  PresetChanged,
  readDisplayPresets,
  type PresetBook,
} from '../src/desktop/displayPresets.ts'
import { templates, cells } from '../src/desktop/gridModel.ts'

function memory() {
  const contents = new Map<string, string>()
  return {
    contents,
    getItem: (key: string) => contents.get(key) ?? null,
    setItem: (key: string, value: string) => {
      contents.set(key, value)
    },
    removeItem: (key: string) => {
      contents.delete(key)
    },
    put: (key: string, value: unknown) => {
      contents.set(key, JSON.stringify(value))
    },
  }
}
const desk = 'current.v1.desk'
const presets = 'current.v1.display-presets.demo'
function editing() {
  const store = memory()
  const create = (book: PresetBook, name = 'Setup') =>
    editDisplayPresets(book, { kind: 'save', name }, store)
  return { store, create, start: readDisplayPresets('demo', store) }
}

it('saves allowlisted settings and applies to the receiving desk, retaining its links and lists', () => {
  const { store, create, start } = editing()
  const old = {
    ...defaultWorkspace(),
    symbol: 'TSLA',
    layout: 'Three stacked',
    token: 'DO NOT SAVE',
    orders: [12345],
    notes: 'private assignment',
  }
  old.panes[0].pinned = 'META'
  old.panes[0].interval = '1h'
  store.put(desk, old)
  store.put('current:charts:v1:demo-0', {
    style: 'line',
    sma: true,
    smaPeriod: 111,
    script: 'private script',
  })
  const book = create(start, '  Session start  ')
  expect(book.raw).not.toMatch(
    /NVDA|SPY|TSLA|META|DO NOT SAVE|12345|private|script|pinned|watchlists|group|notes|symbol|links|orders/i,
  )
  expect(book.entries[0]).toMatchObject({
    name: 'Session start',
    file: { desk: { layout: 'Three stacked' } },
  })
  const dest = defaultWorkspace()
  dest.panes[0].pinned = 'GOOG'
  dest.panes[0].group = 2
  dest.watchlists = [{ name: 'Current', symbols: ['ABC'] }]
  dest.activeList = 'Current'
  store.put(desk, dest)
  store.put('current:charts:v1:demo-0', { style: 'area' })
  editDisplayPresets(book, { kind: 'apply', name: 'Session start' }, store)
  const after = JSON.parse(store.getItem(desk)!)
  expect(after.panes[0]).toMatchObject({ interval: '1h', group: 2, pinned: 'GOOG' })
  expect(after.watchlists).toEqual(dest.watchlists)
  expect(JSON.parse(store.getItem('current:charts:v1:demo-0')!)).toMatchObject({
    style: 'line',
    sma: true,
    smaPeriod: 111,
  })
})

it('keeps grid contents and ticker values outside presets and merges them on apply', () => {
  const { store, create, start } = editing()
  const key = 'current.v1.flex-grid.v1.demo'
  store.put('current.v1.flex-view', true)
  const layout = templates(0)['Six charts']
  Object.assign(cells(layout)[0], { pinned: 'TSLA', list: 'Private' })
  store.put(key, { layout, saved: [{ name: 'Private', layout }] })
  const book = create(start)
  expect(book.raw).not.toMatch(/TSLA|Private|pinned|group|saved/)
  const now = templates(1)['Single cell']
  Object.assign(cells(now)[0], { pinned: 'INTC', list: 'New list' })
  store.put(key, { layout: now, saved: [{ name: 'Later', layout: now }] })
  store.put('current.v1.flex-view', false)
  editDisplayPresets(book, { kind: 'apply', name: 'Setup' }, store)
  const saved = JSON.parse(store.getItem(key)!)
  expect(cells(saved.layout)).toHaveLength(6)
  expect(cells(saved.layout)[0]).toMatchObject({ pinned: 'INTC', list: 'New list', group: 1 })
  expect(saved.saved[0].name).toBe('Later')
  expect(store.getItem('current.v1.flex-view')).toBe('true')
})

it('does not silently save a different chart layout when using Chart grid', () => {
  const { store, create, start } = editing()
  const book = create(start)
  store.put('current.v1.wall-view.demo', true)
  expect(() => create(book, 'Wall')).toThrow(/Chart grid/)
  expect(() => editDisplayPresets(book, { kind: 'replace', name: 'Setup' }, store)).toThrow(/Chart grid/)
  expect(readDisplayPresets('demo', store)).toEqual(book)
})

it('supports renaming, replacing and removing while isolating storage between sources', () => {
  const { store, create, start } = editing()
  const book = create(start)
  const second = create(book, 'Analysis')
  expect(() =>
    editDisplayPresets(second, { kind: 'rename', name: 'Setup', next: 'analysis' }, store),
  ).toThrow(/already/)
  const renamed = editDisplayPresets(second, { kind: 'rename', name: 'Setup', next: 'SetUP' }, store)
  expect(renamed.entries.map((x) => x.name)).toEqual(['SetUP', 'Analysis'])
  store.put('current.v1.quote-text', 'large')
  const changed = editDisplayPresets(renamed, { kind: 'replace', name: 'SetUP' }, store)
  expect(changed.entries.map((x) => x.file.quoteText)).toEqual(['large', 'standard'])
  expect(readDisplayPresets('aries', store).entries).toHaveLength(0)
  const one = editDisplayPresets(changed, { kind: 'remove', name: 'Analysis' }, store)
  editDisplayPresets(one, { kind: 'remove', name: 'SetUP' }, store)
  expect(store.getItem(presets)).toBeNull()
  expect(store.getItem('current.v1.quote-text')).toBe('"large"')
})

it('bounds the collection and rejects unreadable, duplicated and misleading names', () => {
  const { create, start } = editing()
  let book = create(start, 'CAFÉ')
  for (const bad of ['cafe\u0301', 'CAFÉ', '\n', 'abc\u202etest', 'a'.repeat(33)]) {
    expect(() => create(book, bad)).toThrow()
  }
  for (let i = 1; i < maxDisplayPresets; i++) book = create(book, 'Screen ' + i)
  expect(() => create(book, 'Overflow')).toThrow(/Remove/)
})

it('rejects a changed collection before making an edit or applying a stale preview', () => {
  const { store, create, start } = editing()
  const book = create(start)
  const newer = create(book, 'New one')
  for (const kind of ['save', 'apply', 'rename', 'replace', 'remove'] as const)
    expect(() => editDisplayPresets(book, { kind, name: 'Setup', next: 'Rewrite' }, store)).toThrow(
      PresetChanged,
    )
  expect(store.contents.size).toBe(1)
  expect(store.getItem(presets)).toBe(newer.raw)
})

it('refuses corrupted preferences without overwriting the original value', () => {
  const { store, create, start } = editing()
  const book = create(start)
  const entry = book.entries[0]
  for (const value of [
    [{ ...entry, token: 'bad' }],
    [entry, entry],
    [{ ...entry, file: { ...entry.file, symbol: 'ABC' } }],
    null,
    {},
    [{ name: '', file: entry.file }],
  ]) {
    store.put(presets, value)
    expect(() => readDisplayPresets('demo', store)).toThrow()
    expect(() => create(book, 'Next')).toThrow()
    expect(store.getItem(presets)).toBe(JSON.stringify(value))
  }
})

it('does not mutate a displayed collection when reads or writes fail', () => {
  const { store, create, start } = editing()
  const book = create(start)
  const blocked = () => {
    throw Error('Storage blocked')
  }
  expect(() =>
    editDisplayPresets(
      book,
      { kind: 'rename', name: 'Setup', next: 'Updated' },
      { ...store, setItem: blocked },
    ),
  ).toThrow(/blocked/)
  expect(() =>
    editDisplayPresets(book, { kind: 'remove', name: 'Setup' }, { ...store, removeItem: blocked }),
  ).toThrow(/blocked/)
  expect(() =>
    editDisplayPresets(book, { kind: 'remove', name: 'Setup' }, { ...store, getItem: blocked }),
  ).toThrow(/blocked/)
  expect(readDisplayPresets('demo', store)).toEqual(book)
})
