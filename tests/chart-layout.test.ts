import { describe, it, expect } from 'vitest'
import { layouts } from '../src/lib/store.ts'
import {
  availableShapes,
  chartCounts,
  planCharts,
  readPaneSetup,
  resizeBand,
  shapeFor,
  type PaneSetup,
} from '../src/desktop/chartLayout.ts'
import {
  arrangeGrid,
  balanceGrid,
  cells,
  compactHeight,
  decodeGrid,
  dimensions,
  rotateGrid,
  splitBounds,
  swapCells,
  templates,
  type Grid,
} from '../src/desktop/gridModel.ts'

const defaults = { x: 54, y: 50 }
const setup = readPaneSetup(null, 3)
describe('chart canvas geometry', () => {
  it('fits narrow work areas and uses a strip on short wide screens', () => {
    expect(shapeFor('Four charts', 'fit', 390, 600)).toBe('rows')
    expect(shapeFor('Three stacked', 'fit', 844, 242)).toBe('across')
    expect(shapeFor('Three stacked', 'fit', 850, 600)).toBe('rows')
    expect(shapeFor('Three stacked', 'fit', 812, 440)).toBe('left')
    expect(shapeFor('Three stacked', 'rows', 812, 440)).toBe('rows')
    expect(planCharts('Three stacked', setup, defaults, { width: 812, height: 440 }).height).toBe(440)
    expect(shapeFor('Triple', 'fit', 712, 970)).toBe('top')
    expect(shapeFor('Side by side', 'rows', 860, 200)).toBe('rows')
    expect(planCharts('Three stacked', setup, defaults, { width: 390, height: 600 }).height).toBe(600)
    expect(
      planCharts('Three stacked', setup, defaults, { width: 320, height: 324 }).height,
    ).toBeGreaterThan(400)
  })
  it('uses one readable row on small landscape phones and respects manual arrangements', () => {
    const phone = { width: 568, height: 172 }
    for (const layout of ['Triple', 'Three stacked', 'Four charts'] as const) {
      const view = planCharts(layout, setup, defaults, phone)
      expect(view.shape).toBe('across')
      expect(view.width).toBeGreaterThan(phone.width)
      expect(view.height).toBe(phone.height)
      for (const box of view.panes) {
        expect(box.height).toBe(phone.height)
        expect(box.width).toBeGreaterThanOrEqual(248)
      }
      for (const shape of availableShapes(chartCounts[layout]).slice(1)) {
        expect(shapeFor(layout, shape, phone.width, phone.height)).toBe(shape)
      }
    }
    expect(shapeFor('Triple', 'fit', 554, 172)).toBe('rows')
    expect(shapeFor('Triple', 'fit', 568, 353)).toBe('left')
    expect(shapeFor('Four charts', 'fit', 568, 353)).toBe('matrix')
  })
  it('never overlaps or loses panes at every supported orientation, size and shape', () => {
    for (const [width, height] of [
      [320, 324],
      [568, 172],
      [390, 600],
      [844, 242],
      [820, 854],
      [732, 550],
      [1106, 880],
    ])
      for (const layout of layouts) {
        const count = chartCounts[layout]
        for (const orientation of availableShapes(count)) {
          const plan = planCharts(
            layout,
            { orientation, bands: { x3: [90, 5, 5], y4: [1, 3, 67, 29] } },
            { x: 30, y: 70 },
            { width, height },
          )
          expect(plan.panes).toHaveLength(count)
          for (const [i, box] of plan.panes.entries()) {
            expect(box.width).toBeGreaterThanOrEqual(248)
            expect(box.height).toBeGreaterThanOrEqual(129)
            expect(box.left + box.width).toBeLessThanOrEqual(plan.width + 0.01)
            expect(box.top + box.height).toBeLessThanOrEqual(plan.height + 0.01)
            for (const b of plan.panes.slice(i + 1)) {
              const overlapWidth =
                Math.min(box.left + box.width, b.left + b.width) - Math.max(box.left, b.left)
              const overlapHeight =
                Math.min(box.top + box.height, b.top + b.height) - Math.max(box.top, b.top)
              expect(Math.min(overlapWidth, overlapHeight)).toBeLessThanOrEqual(0)
            }
          }
          expect(planCharts(layout, setup, defaults, { width, height }, true).dividers).toEqual([])
        }
      }
  })
  it('keeps adjacent edits local to their pair and remembers a preferred ratio after shrinking', () => {
    const data = { width: 1120, height: 924 }
    const plan = planCharts('Three stacked', setup, defaults, data)
    const next = resizeBand(plan.dividers[1], 65)
    expect(next[0]).toBeCloseTo(100 / 3, 2)
    const preference: PaneSetup = { ...setup, bands: { y3: next } }
    expect(planCharts('Three stacked', preference, defaults, data).dividers[1].value).toBeCloseTo(65, 1)
    const narrow = planCharts('Three stacked', preference, defaults, { width: 320, height: 306 })
    expect(narrow.panes[2].height).toBeGreaterThanOrEqual(129)
    expect(planCharts('Three stacked', preference, defaults, data).dividers[1].value).toBeCloseTo(65, 1)
    const columns = planCharts('Four charts', setup, defaults, data).dividers[0]
    expect(columns.value).toBe(54)
    expect(resizeBand(columns, 52)).toEqual([52, 48])
  })
  it('validates persisted ratios before loading them', () => {
    expect(
      readPaneSetup(
        {
          orientation: 'matrix',
          bands: { x4: [25, 25, 25, 25], y3: [100, 0, 0], x3: [30, NaN, 30] },
          summary: 99,
        },
        3,
      ),
    ).toEqual(setup)
    expect(
      readPaneSetup(
        { orientation: 'top', bands: { x3: [10, 40, 50] }, summary: 32, secret: 'discard' },
        3,
      ),
    ).toEqual({ orientation: 'top', bands: { x3: [10, 40, 50] }, summary: 32 })
  })
})

describe('editing the flexible layout', () => {
  it('reflows, rotates and swaps without replacing interval, symbol group or pin state', () => {
    const items = cells(templates()['Compare groups'])
    items[2] = { ...items[2], pinned: 'AAPL', phoneScale: 135 }
    const tree = arrangeGrid(items, 3)
    expect(cells(rotateGrid(tree))).toEqual(items)
    expect(rotateGrid(rotateGrid(tree))).toEqual(tree)
    const swapped = swapCells(tree, 3, 6)
    expect(cells(swapped)[5]).toBe(items[2])
    expect(cells(swapped)[2]).toBe(items[5])
    expect(swapCells(tree, 8, 1)).toBe(tree)
    expect(decodeGrid(swapped)).toEqual(swapped)
    expect(cells(balanceGrid(swapped))[5].phoneScale).toBeUndefined()
    expect(cells(balanceGrid(swapped))[5].pinned).toBe('AAPL')
    expect(decodeGrid({ ...items[0], phoneScale: 999 })).toEqual(items[0])
  })
  it('derives each split’s available range from the space its child widgets need', () => {
    const walk = (node: Grid) => {
      if (node.kind === 'cell') return
      const axis = node.kind === 'right' ? 0 : 1
      const shape = splitBounds(node, dimensions(node)[axis])
      expect(shape.left).toBe(dimensions(node.a)[axis])
      expect(shape.right).toBe(dimensions(node.b)[axis])
      expect(shape.value).toBeGreaterThanOrEqual(shape.min)
      expect(shape.value).toBeLessThanOrEqual(shape.max)
      walk(node.a)
      walk(node.b)
    }
    for (const tree of Object.values(templates())) walk(tree)
    expect(compactHeight('chart', 600) * 2).toBeLessThan(600)
    expect(compactHeight('options', 320)).toBeGreaterThanOrEqual(420)
  })
})
