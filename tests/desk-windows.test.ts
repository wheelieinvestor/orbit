import { describe, expect, it, vi } from 'vitest'
import {
  arrange,
  displayBounds,
  fit,
  matches,
  measure,
  overlaps,
  readLayout,
  requestBounds,
  type Bounds,
  type ChildView,
} from '../src/desktop/windowLayout.ts'

const display = { left: -1920, top: 35, width: 1920, height: 1033 }
const bounds = { left: -1650, top: 150, width: 790, height: 625 }
const pane = { group: 2, interval: '1h', session: 'extended', pinned: 'PRIVATE' }

describe('detached window geometry', () => {
  it('keeps signed origins, brings former displays into view and clamps oversized frames', () => {
    expect(
      displayBounds({
        screen: { availLeft: -1920, availTop: 35, availWidth: 1920, availHeight: 1033 },
      } as unknown as Window),
    ).toEqual(display)
    expect(fit(bounds, display)).toEqual(bounds)
    expect(fit({ ...bounds, left: 2500 }, display)).toEqual({ ...bounds, left: -1355, top: 239 })
    expect(fit({ ...bounds, left: -50, top: 5 }, display)).toEqual({ ...bounds, left: -790, top: 35 })
    expect(fit({ ...bounds, width: 4800, height: 2048 }, display)).toEqual(display)
    const tiny = { left: 0, top: 0, width: 280, height: 178 }
    expect(fit(bounds, tiny, true)).toEqual(tiny)
    expect(fit({ ...bounds, width: 2, height: 2 }, display)).toEqual({
      ...bounds,
      width: 320,
      height: 240,
    })
  })
  it.each([display, { left: 0, top: 0, width: 901, height: 1691 }])(
    'tiles without overlaps or missing pixels on %o',
    (area) => {
      for (let count = 1; count <= 12; count++) {
        const cells = arrange(area, count, 'Tile')
        expect(cells).toHaveLength(count)
        expect(cells.reduce((sum, b) => sum + b.width * b.height, 0)).toBe(area.width * area.height)
        for (const [index, box] of cells.entries()) {
          expect(cells.slice(index + 1).some((other) => overlaps(box, other))).toBe(false)
          expect(box.left).toBeGreaterThanOrEqual(area.left)
          expect(box.top).toBeGreaterThanOrEqual(area.top)
          expect(box.left + box.width).toBeLessThanOrEqual(area.left + area.width)
          expect(box.top + box.height).toBeLessThanOrEqual(area.top + area.height)
        }
      }
    },
  )
  it('cascades within the available display with reachable title bars', () => {
    expect(arrange(display, 0, 'Tile')).toEqual([])
    const cells = arrange(display, 10, 'Cascade')
    for (const [index, box] of cells.entries()) {
      expect(fit(box, display)).toEqual(box)
      if (index) expect(box.top).toBeGreaterThan(cells[index - 1].top)
    }
  })
})

describe('saved layout validation', () => {
  it('keeps only bounded geometry, static slots and non-symbol chart preferences', () => {
    const input = [
      {
        slot: 2,
        bounds: { ...bounds, token: 'private' },
        pane: { ...pane, orders: [5] },
        account: 'private',
      },
      { slot: 3, bounds, pane, draft: 'private' },
      { slot: 'Level II', bounds, heading: 'private' },
    ]
    const safe = readLayout(input)
    expect(safe).toEqual([
      { slot: 2, bounds, pane: { group: 2, session: 'extended', interval: '1h' } },
      { slot: 3, bounds },
      { slot: 'Level II', bounds },
    ])
    expect(readLayout(safe)).toEqual(safe)
    expect(input[0].pane?.pinned).toBe('PRIVATE')
  })
  it('rejects malformed, out-of-range and conflicting slots', () => {
    const record = { slot: 1, bounds, pane }
    for (const patch of [
      { slot: 4 },
      { slot: 'PRIVATE' },
      { slot: '1' },
      { pane: null },
      { pane: { ...pane, group: 3 } },
      { pane: { ...pane, interval: '3y' } },
      { pane: { ...pane, session: 'pre' } },
      { bounds: { ...bounds, left: Infinity } },
      { bounds: { ...bounds, width: -1 } },
      { bounds: { ...bounds, top: 0.5 } },
      { bounds: { ...bounds, height: 500000 } },
    ])
      expect(readLayout([{ ...record, ...patch }])).toEqual([])
    for (const bad of [null, {}, [null], [record, record], Array(13).fill(record)])
      expect(readLayout(bad)).toEqual([])
  })
})

function child(initial: Bounds) {
  const page = {} as Document
  const frame = {
    document: page,
    closed: false,
    screenX: initial.left,
    screenY: initial.top,
    outerWidth: initial.width,
    outerHeight: initial.height,
    moveTo: vi.fn(),
    resizeTo: vi.fn(),
  }
  const popup: ChildView = { page, view: frame as unknown as Window, close: vi.fn() }
  return { popup, frame }
}

describe('browser placement is verified', () => {
  it('does not infer success from ignored or denied requests', () => {
    const { popup, frame } = child(bounds)
    requestBounds(popup, display)
    expect(frame.resizeTo).toHaveBeenCalledWith(display.width, display.height)
    expect(matches(measure(popup), display)).toBe(false)
    frame.resizeTo.mockImplementation(() => {
      throw Error('blocked')
    })
    frame.moveTo.mockImplementation((x, y) => {
      frame.screenX = x
      frame.screenY = y
    })
    requestBounds(popup, display)
    expect(measure(popup)?.left).toBe(display.left)
    expect(matches(measure(popup), display)).toBe(false)
    frame.outerWidth = display.width
    frame.outerHeight = display.height
    expect(matches(measure(popup), display)).toBe(true)
  })
  it('never moves a closed or navigated child, including cross-origin navigations', () => {
    const { popup, frame } = child(bounds)
    frame.closed = true
    requestBounds(popup, display)
    frame.closed = false
    frame.document = {} as Document
    requestBounds(popup, display)
    Object.defineProperty(frame, 'document', {
      get: () => {
        throw Error('different origin')
      },
    })
    requestBounds(popup, display)
    expect(measure(popup)).toBeNull()
    expect(frame.resizeTo).not.toHaveBeenCalled()
    expect(frame.moveTo).not.toHaveBeenCalled()
  })
})
