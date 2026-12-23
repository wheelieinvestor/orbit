import type { Bar } from '../../shared/model.ts'
import { tradingDay } from '../../shared/sessions.ts'
import { sessionSegments } from './aggregation.ts'
import type { Appearance } from './appearance.ts'
import type { ChartColors } from './palette.ts'

export type DateGuides = Pick<
  Appearance,
  'shadeExtended' | 'rollover' | 'expirationFriday' | 'markYears'
>
export const barDay = (time: number, intraday: boolean) =>
  intraday ? tradingDay(time) : new Date(time * 1000).toISOString().slice(0, 10)

interface Guides {
  extended: { start: number; end: number }[]
  boundaries: { at: number; kind: 'session' | 'friday' | 'year' }[]
}
export function timeGuides(
  bars: readonly Bar[],
  mode: 'intraday' | 'daily' | 'weekly',
  settings: DateGuides,
): Guides | null {
  const { shadeExtended, rollover, expirationFriday, markYears } = settings
  const intraday = mode === 'intraday'
  if (
    !(intraday && (shadeExtended || rollover)) &&
    !markYears &&
    !(expirationFriday && mode !== 'weekly')
  )
    return null
  const result: Guides = { extended: [], boundaries: [] }
  let prior = ''
  let windows: ReturnType<typeof sessionSegments> = []
  for (const [index, bar] of bars.entries()) {
    const day = barDay(bar.time, intraday)
    if (day !== prior) {
      if (intraday && shadeExtended)
        windows = day >= '2021-01-01' && day <= '2028-12-31' ? sessionSegments(bar.time, 'extended') : []
      if (prior && markYears && day.slice(0, 4) !== prior.slice(0, 4))
        result.boundaries.push({ at: index - 0.5, kind: 'year' })
      else if (prior && intraday && rollover)
        result.boundaries.push({ at: index - 0.5, kind: 'session' })
      const n = Number(day.slice(8))
      if (expirationFriday && mode !== 'weekly' && n >= 15 && n <= 21 && new Date(day).getUTCDay() === 5)
        result.boundaries.push({ at: index, kind: 'friday' })
      prior = day
    }
    if (
      intraday &&
      shadeExtended &&
      windows.some((part, i) => i !== 1 && bar.time >= part.start && bar.time < part.end)
    ) {
      const previous = result.extended.at(-1)
      if (previous && previous.end === index - 0.5) previous.end = index + 0.5
      else result.extended.push({ start: index - 0.5, end: index + 0.5 })
    }
  }
  return result
}

export function paintTimeGuides(
  ctx: CanvasRenderingContext2D,
  guides: Guides,
  colors: ChartColors,
  coordinate: (index: number) => number | null,
  width: number,
  height: number,
  from: number,
  to: number,
) {
  ctx.save()
  ctx.fillStyle = colors.blue + '20'
  for (const segment of guides.extended) {
    if (segment.end < from) continue
    if (segment.start > to) break
    const a = coordinate(segment.start),
      b = coordinate(segment.end)
    if (a === null || b === null) continue
    const left = Math.max(0, a)
    if (b > left && left < width) ctx.fillRect(left, 0, Math.min(width, b) - left, height)
  }
  let last = -Infinity
  for (const { at, kind } of guides.boundaries) {
    if (at < from) continue
    if (at > to) break
    const x = coordinate(at)
    if (x === null || x < 0 || x > width) continue
    if (kind === 'session' && x - last < 5) continue
    last = x
    ctx.strokeStyle =
      kind === 'friday' ? colors.down + 'ca' : kind === 'year' ? colors.axis + 'ca' : colors.axis + '80'
    ctx.setLineDash(kind === 'session' ? [4, 4] : kind === 'friday' ? [2, 3] : [])
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(Math.floor(x) + 0.5, 0)
    ctx.lineTo(Math.floor(x) + 0.5, height)
    ctx.stroke()
  }
  ctx.restore()
}
