import { marketName } from '../../shared/model.ts'
import type { Bar, Session, Source } from '../../shared/model.ts'
import type { Drawing } from './settings.ts'
import type { createPlot } from './plot.ts'
import { formatTime } from './studies.ts'

type Snapshot = Parameters<ReturnType<typeof createPlot>['update']>[0]
export type Picture = {
  owner: Document
  symbol: string
  comparison: string
  interval: string
  session: Session
  source: Source
  range: { from: number; to: number } | null
  drawings: Drawing[]
  previousClose?: number
  snapshot: Snapshot
}

export function chartRange(bars: readonly Bar[], range: Picture['range']) {
  if (!bars.length) return null
  const from = range ? Math.max(0, Math.ceil(range.from)) : 0
  const to = range ? Math.min(bars.length - 1, Math.floor(range.to)) : bars.length - 1
  return !Number.isFinite(from) || !Number.isFinite(to) || to < from
    ? null
    : { first: bars[from], last: bars[to], count: to - from + 1 }
}

// Only shape geometry is eligible for an image. Do not render text notes,
// user labels, account/position overlays, working prices, or open alert levels.
export function pictureShapes(drawings: Drawing[]) {
  return drawings
    .filter((d) => !d.hidden && d.type !== 'note')
    .map((d) => {
      const copy = { ...d }
      delete copy.label
      delete copy.drawingId
      return copy
    })
}
export function pictureCaption(picture: Picture, all: boolean) {
  const { source, symbol, interval, session, snapshot } = picture
  const { bars, intraday, replaying, prefs } = snapshot
  const range = chartRange(bars, all ? null : picture.range)
  if (!range) return null
  const label = source === 'demo' ? 'Demo · Simulated' : marketName(source) + ' · May be delayed'
  const detail = [
    interval,
    intraday ? (session === 'regular' ? 'Regular hours' : 'Extended hours') : '',
    prefs.style === 'heikin' ? 'Heikin Ashi' : '',
    prefs.appearance.inverted ? 'Inverted' : '',
    prefs.appearance.scale === 'percent'
      ? 'Percent scale'
      : prefs.appearance.scale === 'log'
        ? 'Log scale'
        : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const name =
    [
      'orbit',
      source,
      ...(replaying ? ['replay'] : []),
      symbol,
      interval,
      new Date(range.last.time * 1000).toISOString().slice(0, 10),
    ]
      .join('-')
      .replace(/[^a-z0-9.-]/gi, '_') + '.png'
  return {
    label: replaying ? 'Replay · ' + label : label,
    detail,
    name,
    dates: formatTime(range.first.time, intraday) + ' – ' + formatTime(range.last.time, intraday),
    count: range.count,
  }
}
