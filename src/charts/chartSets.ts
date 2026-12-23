import type { Interval, Source } from '../../shared/model.ts'
import { readBucket, type Bucket } from './aggregation.ts'
import { intervals } from '../../shared/symbols.ts'
import { readSettings, type Settings } from './settings.ts'
import { readSpan, type ChartSpan } from './chartModes.ts'
import { readTools, type QuickTool } from './toolActions.ts'

export const maxSets = 24
export interface Named<T> {
  name: string
  value: T
}
export interface StyleSet {
  chart: Settings
  withStudies: boolean
}
export interface FrameSet {
  interval: Interval
  span?: ChartSpan
  bucket?: Bucket
}
export function chartSetKey(source: Source, kind: 'styles' | 'studies' | 'frames' | 'tools') {
  return 'orbit.charts.v1.' + source + '.' + kind
}
export function setName(raw: unknown) {
  if (typeof raw !== 'string' || raw.length > 64 || /[\p{Cc}\p{Cf}]/u.test(raw)) return ''
  const name = raw.trim().normalize('NFC')
  return name.length <= 32 ? name : ''
}

export function readNamed<T>(raw: unknown, parse: (item: unknown) => T | undefined) {
  const list: Named<T>[] = []
  if (!Array.isArray(raw)) return list
  for (const row of raw.slice(0, maxSets)) {
    const name = setName(row?.name)
    if (!name || list.some((x) => x.name.toLowerCase() === name.toLowerCase())) continue
    const value = parse(row?.value)
    if (value !== undefined) list.push({ name, value })
  }
  return list
}
export function readFrame(value: unknown): FrameSet | undefined {
  if (!value || typeof value !== 'object') return
  const { interval, span, bucket } = value as FrameSet
  const custom = readBucket(bucket)
  if (bucket !== undefined && (!custom || custom.base !== interval)) return
  if (!intervals.includes(interval)) return
  const range = readSpan(span)
  if (span !== undefined && !range) return
  return { interval, ...(range ? { span: range } : {}), ...(custom ? { bucket: custom } : {}) }
}
export function readStyle(value: unknown): StyleSet | undefined {
  if (!value || typeof value !== 'object') return
  const { chart, withStudies } = value as StyleSet
  if (!chart || typeof chart !== 'object' || typeof withStudies !== 'boolean') return
  return { chart: readSettings(chart), withStudies }
}

// Applying or resetting a study set cannot move the chart, change its colors,
// symbol or interval, or replace the user's toolbar. Explicit undefined fields
// clear extra averages and line overrides left behind by a previous layout.
export function studyPatch(s: Settings) {
  return {
    sma: s.sma,
    smaPeriod: s.smaPeriod,
    ema: s.ema,
    emaPeriod: s.emaPeriod,
    vwap: s.vwap,
    volume: s.volume,
    profile: s.profile,
    profileRows: s.profileRows,
    previousClose: s.previousClose,
    macd: s.macd,
    macdFast: s.macdFast,
    macdSlow: s.macdSlow,
    macdSignal: s.macdSignal,
    indicators: s.indicators,
    leftStudy: s.leftStudy,
    tracks: s.tracks,
    strokes: s.strokes,
  }
}
export type StudySet = ReturnType<typeof studyPatch>
export function readStudySet(raw: unknown): StudySet | undefined {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as StudySet).indicators)) return
  return studyPatch(readSettings(raw))
}
export function stylePatch({ chart, withStudies }: StyleSet): Partial<Settings> {
  return {
    style: chart.style,
    appearance: chart.appearance,
    span: chart.span,
    ...(withStudies ? studyPatch(chart) : {}),
  }
}
export const readToolSet = (raw: unknown): QuickTool[] | undefined => readTools(raw)
