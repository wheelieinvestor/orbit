import { describe, it, expect } from 'vitest'
import { defaultWorkspace, groupSymbol, panelSymbol } from '../src/lib/store.ts'
import {
  cells,
  clampSize,
  decodeGrid,
  dimensions,
  editGrid,
  extraSymbols,
  linkedSelection,
  maxCells,
  maxSaved,
  readGrids,
  selectedList,
  split,
  splitter,
  templates,
  type Grid,
} from '../src/desktop/gridModel.ts'

describe('Flexible Grid', () => {
  it('keeps uneven nested rows and columns independent when adding or deleting a cell', () => {
    const one = templates()['Single cell']
    const tree = split(split(one, '', 'right'), 'b', 'below')
    expect(cells(tree).map((c) => [c.id, c.interval])).toEqual([
      [1, '5m'],
      [2, '1d'],
      [3, '5m'],
    ])
    expect(dimensions(tree)).toEqual([2 * 280 + splitter, 2 * 225 + splitter])
    const removed = editGrid(tree, 'ba', () => null)
    expect(cells(removed).map((c) => c.id)).toEqual([1, 3])
    expect(cells(split(removed, 'a', 'below')).map((c) => c.id)).toEqual([1, 2, 3])
    expect(editGrid(one, '', () => null)).toBe(one)
    expect(editGrid(tree, 'xxx', () => null)).toBe(tree)
    expect(cells(tree)).toHaveLength(3)
  })
  it('caps the layout and validates saved cells, identity, pins and split ratios', () => {
    let tree = templates()['Single cell']
    for (let i = 0; i < maxCells - 1; i++) tree = split(tree, 'a'.repeat(i), 'below')
    expect(split(tree, 'a'.repeat(maxCells - 1), 'right')).toBe(tree)
    expect(decodeGrid(JSON.parse(JSON.stringify(tree)))).toEqual(tree)
    const [first] = cells(tree)
    for (const wrong of [
      { ...first, id: 0 },
      { ...first, id: maxCells + 1 },
      { ...first, pinned: '?BAD' },
      { ...first, widget: 'constructor' },
      { kind: 'right', a: first, b: first },
      { kind: 'below', a: first, b: tree },
      { kind: 'right', a: { ...first, widget: 'options' }, b: { ...first, id: 2, widget: 'options' } },
    ])
      expect(decodeGrid(wrong)).toBeNull()
    expect(
      decodeGrid({ ...first, session: 'oops', group: 5, interval: '1s', token: 'removed' }),
    ).toEqual(first)
    expect([0, 15, 40.3, 85, 120, NaN].map(clampSize)).toEqual([15, 15, 40, 85, 85, 50])
  })
  it('persists a clean snapshot and removes broken or duplicate named layouts', () => {
    const choices = templates(2)
    const saved = Object.entries(choices).map(([name, layout]) => ({ name, layout }))
    const book = readGrids({
      layout: choices['Chart & options'],
      saved: [
        ...saved,
        { name: 'MARKET VIEW ', layout: saved[0].layout },
        null,
        { name: 'Unknown', layout: {} },
      ],
    })
    expect(book.saved).toEqual(saved)
    expect(book.layout).toEqual(choices['Chart & options'])
    expect(cells(readGrids(null, 2).layout).every((c) => c.group === 2)).toBe(true)
    expect(
      readGrids({
        saved: Array.from({ length: 24 }, (_, i) => ({ name: 'Grid ' + i, layout: book.layout })),
      }).saved,
    ).toHaveLength(maxSaved)
  })
  it('changes only the targeted group and never moves pinned cells', () => {
    const w = defaultWorkspace()
    w.symbol = 'MSFT'
    const [one, two, three] = cells(templates()['Three symbols'])
    const changed = { ...w, ...linkedSelection(w, 1, 'TSLA') }
    expect([one, two, three].map((c) => panelSymbol(changed, c))).toEqual(['MSFT', 'TSLA', 'QQQ'])
    expect(groupSymbol(changed, 0)).toBe('MSFT')
    expect(panelSymbol(changed, { ...two, pinned: 'AAPL' })).toBe('AAPL')
    expect(linkedSelection(changed, 0, 'META')).toEqual({ symbol: 'META' })
    expect(linkedSelection(changed, 1, 'bad symbol')).toEqual({})
    expect(w.links[1]).toBe('SPY')
  })
  it('never requests more than one additional batch, prioritizes missing pins, and avoids existing coverage', () => {
    const w = defaultWorkspace()
    const [chart, quote, list] = cells(templates()['Market view'])
    expect(extraSymbols(w, [chart, quote, list], w.watchlists[0].symbols)).toEqual([])
    expect(extraSymbols(w, [chart, quote, list], w.watchlists[0].symbols.slice(1))).toEqual(['NVDA'])
    expect(selectedList(w, { ...list, list: 'Removed' })).toBeUndefined()
    w.watchlists = Array.from({ length: 4 }, (_, i) => ({
      name: 'List ' + i,
      symbols: Array.from({ length: 50 }, (_, j) => 'A' + i + j),
    }))
    const pins = [...w.watchlists.map((l) => ({ ...list, list: l.name })), { ...chart, pinned: 'BRK.B' }]
    const extra = extraSymbols(w, pins, [])
    expect(extra).toHaveLength(100)
    expect(extra).toContain('BRK.B')
  })
  it('bounds corrupt recursive input before it reaches the renderer', () => {
    const branch: Grid = {
      kind: 'right',
      ratio: 50,
      a: templates()['Single cell'],
      b: templates()['Single cell'],
    }
    branch.a = branch
    expect(decodeGrid(branch)).toBeNull()
  })
})
