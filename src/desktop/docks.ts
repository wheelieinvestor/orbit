export interface DockSettings {
  watchSide: 'left' | 'right'
  ticketWidth: number
  ribbon: 'auto' | 'on' | 'off'
  density: 'auto' | 'tight' | 'relaxed'
  ticket: 'auto' | 'overlay'
}
export const defaultDocks = (): DockSettings => ({
  watchSide: 'left',
  ticketWidth: 0,
  ribbon: 'auto',
  density: 'auto',
  ticket: 'auto',
})
export function parseDocks(input: unknown): DockSettings {
  if (!input || typeof input !== 'object') return defaultDocks()
  const v = input as Partial<DockSettings>
  return {
    watchSide: v.watchSide === 'right' ? 'right' : 'left',
    ticketWidth:
      typeof v.ticketWidth === 'number' &&
      Number.isInteger(v.ticketWidth) &&
      v.ticketWidth >= 252 &&
      v.ticketWidth <= 492
        ? v.ticketWidth
        : 0,
    ribbon: v.ribbon === 'on' || v.ribbon === 'off' ? v.ribbon : 'auto',
    density: v.density === 'tight' || v.density === 'relaxed' ? v.density : 'auto',
    ticket: v.ticket === 'overlay' ? 'overlay' : 'auto',
  }
}
export function fitPanels({
  width,
  height,
  watchWidth,
  showWatch,
  wideContent,
  flex,
  focus,
  docks,
}: {
  width: number
  height: number
  watchWidth: number
  showWatch: boolean
  wideContent: boolean
  flex: boolean
  focus: boolean
  docks: DockSettings
}) {
  // Keep the full chart width available on tablets and landscape phones.
  // Reflow the ticket before reducing the user's preferred watchlist width.
  const compact = height < 470 || (width <= 1024 && height <= 510) || width < 940
  const railOverlay = focus || compact || (wideContent && width < 1170)
  const railMax = Math.min(430, Math.max(228, Math.floor(width * 0.33)))
  const railWidth = Math.max(228, Math.min(watchWidth, railMax))
  const available = width - (showWatch && !railOverlay ? railWidth : 0)
  const ticketOverlay = compact || available < 798 || focus
  const overlayTicket = ticketOverlay || flex || docks.ticket === 'overlay'
  const ticketMax = Math.max(252, Math.min(492, available - 540))
  const auto = width <= 1260 ? 252 : width >= 1650 ? 306 : 280
  const ticketWidth = Math.min(docks.ticketWidth || auto, ticketMax)
  const roomForRibbon = height > (width < 535 && wideContent ? 640 : 510)
  const ribbon = !focus && docks.ribbon !== 'off' && (docks.ribbon === 'on' || roomForRibbon)
  return {
    railOverlay,
    railWidth,
    railMax,
    ticketWidth,
    ticketMax,
    ticketOverlay,
    overlayTicket,
    ribbon,
    density: docks.density === 'auto' ? (height < 680 ? 'tight' : 'auto') : docks.density,
  }
}
export const clampWidth = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(v)))
