import { expect, it } from 'vitest'
import { defaultDocks, parseDocks, fitPanels } from '../src/desktop/docks.ts'
import { defaultWorkspace, parseWorkspace } from '../src/lib/store.ts'
import { parsePortable, exportPortable } from '../src/components/workspacePortable.ts'

const base = {
  width: 1440,
  height: 900,
  watchWidth: 268,
  showWatch: true,
  wideContent: false,
  flex: false,
  focus: false,
  docks: defaultDocks(),
}
it('keeps preferred panel sizes and a usable chart even on a small laptop', () => {
  const docks = { ...defaultDocks(), ticketWidth: 485 }
  for (const width of [320, 850, 940, 980, 1024, 1080, 1170, 1200, 1260, 1440, 1680, 2200, 2560]) {
    const fit = fitPanels({ ...base, docks, width, watchWidth: 430 })
    const view =
      width - (fit.railOverlay ? 0 : fit.railWidth) - (fit.overlayTicket ? 0 : fit.ticketWidth)
    expect(view).toBeGreaterThanOrEqual(Math.min(540, width))
    expect(fit.ticketWidth).toBeLessThanOrEqual(fit.ticketMax)
    expect(fit.railWidth).toBeLessThanOrEqual(fit.railMax)
  }
  expect(fitPanels({ ...base, docks, width: 1920 }).ticketWidth).toBe(485)
  expect(fitPanels({ ...base, docks: { ...docks, ticket: 'overlay' } }).overlayTicket).toBe(true)
  expect(fitPanels({ ...base, width: 820, height: 1180 })).toMatchObject({
    railOverlay: true,
    overlayTicket: true,
  })
  expect(fitPanels({ ...base, width: 992, height: 490 })).toMatchObject({
    railOverlay: true,
    overlayTicket: true,
  })
  expect(fitPanels({ ...base, width: 1080, watchWidth: 340 })).toMatchObject({
    railWidth: 340,
    overlayTicket: true,
  })
  expect(fitPanels({ ...base, width: 1180, watchWidth: 340 })).toMatchObject({
    railWidth: 340,
    overlayTicket: false,
  })
  expect(fitPanels({ ...base, height: 420 })).toMatchObject({
    railOverlay: true,
    overlayTicket: true,
    ribbon: false,
  })
  expect(fitPanels({ ...base, focus: true })).toMatchObject({
    railOverlay: true,
    overlayTicket: true,
    ribbon: false,
  })
  expect(fitPanels({ ...base, flex: true })).toMatchObject({ overlayTicket: true })
})
it('makes room for the chain on short phones while honoring explicit benchmark preferences', () => {
  const phone = { ...base, width: 320, height: 568, wideContent: true }
  expect(fitPanels(phone).ribbon).toBe(false)
  expect(fitPanels({ ...phone, wideContent: false }).ribbon).toBe(true)
  expect(fitPanels({ ...phone, docks: { ...base.docks, ribbon: 'on' } }).ribbon).toBe(true)
  expect(fitPanels({ ...phone, height: 850 }).ribbon).toBe(true)
})
it('keeps docking preferences in named workspaces, accepts original exports and blocks extra data', () => {
  const w = defaultWorkspace()
  w.docks = { watchSide: 'right', ticket: 'overlay', ticketWidth: 320, density: 'tight', ribbon: 'off' }
  expect(parseWorkspace(w).docks).toEqual(w.docks)
  expect(parsePortable(exportPortable(w)).docks).toEqual(w.docks)
  const file = JSON.parse(exportPortable(w))
  file.workspace.docks.ticketWidth = -1
  expect(() => parsePortable(JSON.stringify(file))).toThrow()
  file.workspace.docks = { ...w.docks, secret: 'private' }
  expect(() => parsePortable(JSON.stringify(file))).toThrow()
  delete file.workspace.docks
  expect(parsePortable(JSON.stringify(file)).docks).toEqual(defaultDocks())
  expect(
    parseDocks({ ticketWidth: Infinity, watchSide: 'bad', density: 'custom', ticket: null }),
  ).toEqual(defaultDocks())
})
