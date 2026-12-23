import type { Bar, Interval } from '../../shared/model.ts'
import { intervals, isSymbol } from '../../shared/symbols.ts'
import { consecutive } from './sessionClock.ts'
import { study, type AlertSound } from './script.ts'

export type StudyDirection = 'above' | 'below' | 'either'
export const maxRules = 8
export const maxFeeds = 4
export interface RuleConfig {
  scripted?: boolean
  symbol: string
  interval: Interval
  code: string
  index: number
  threshold: number
  direction: StudyDirection
  repeat: boolean
  duration: number
}
type Reading = { time: number; value: number }
export interface StudyRule extends RuleConfig {
  sound?: AlertSound
  id: string
  title: string
  expires: number | null
  status:
    | 'Waiting'
    | 'Monitoring'
    | 'Warm-up'
    | 'No bars'
    | 'Triggered'
    | 'Expired'
    | 'Paused'
    | 'Read error'
    | 'Rate limited'
  last?: Reading
  checked: number
}
export interface StudyNotice extends Reading {
  key: string
  symbol: string
  interval: Interval
  title: string
  threshold: number
  side: 'above' | 'below' | 'condition'
  sound?: AlertSound
}
export const enabled = (r: StudyRule) =>
  ['Waiting', 'Monitoring', 'Warm-up', 'No bars'].includes(r.status)
export const pairKey = (r: Pick<StudyRule, 'symbol' | 'interval'>) => r.symbol + '|' + r.interval
export const isDue = (r: StudyRule, ms: number, closed: boolean) =>
  enabled(r) && ms - r.checked >= (closed ? 120000 : ['1d', '1w'].includes(r.interval) ? 90000 : 30000)
export function makeRule(config: RuleConfig, existing: StudyRule[], ms: number, id: string): StudyRule {
  if (existing.length >= maxRules) throw Error('Remove a rule to make room for another.')
  if (!isSymbol(config.symbol) || !intervals.includes(config.interval))
    throw Error('Choose a valid symbol and interval.')
  if (
    !Number.isFinite(config.threshold) ||
    Math.abs(config.threshold) > 1e15 ||
    !['above', 'below', 'either'].includes(config.direction)
  )
    throw Error('Enter a finite threshold.')
  if (![0, 15, 60, 240, 1440].includes(config.duration)) throw Error('Choose an alert duration.')
  if (!Number.isInteger(config.index)) throw Error('Choose a plot.')
  const parsed = study(config.code, [], config.interval)
  const plot = parsed.plots[config.index]
  const call = config.scripted ? parsed.alerts?.[config.index] : undefined
  if (config.scripted && !call) throw Error('Choose a declared Alert condition.')
  if (!plot && !call) throw Error('Choose a formula with at least one plot.')
  if (new Set([...existing, config].map(pairKey)).size > maxFeeds)
    throw Error('Keep up to four symbol and interval combinations.')
  if (
    existing.some(
      (r) =>
        pairKey(config) === pairKey(r) &&
        r.code === config.code &&
        r.index === config.index &&
        !!r.scripted === !!config.scripted &&
        (config.scripted || (r.direction === config.direction && r.threshold === config.threshold)),
    )
  )
    throw Error('This condition already exists. Resume or delete it in the list.')
  return {
    ...config,
    id,
    title: call?.text ?? plot.name,
    ...(call && { sound: call.sound, repeat: call.frequency === 'Bar' }),
    status: 'Waiting',
    expires: config.duration ? ms + config.duration * 60000 : null,
    checked: 0,
  }
}
export function resetRule(r: StudyRule, status: StudyRule['status']): StudyRule {
  return { ...r, status, last: undefined, checked: 0 }
}
export const elapsed = (r: StudyRule, ms: number) => r.expires !== null && ms >= r.expires
export function observeStudy(
  r: StudyRule,
  bars: Bar[],
  ms: number,
): { rule: StudyRule; event?: StudyNotice } {
  if (!enabled(r)) return { rule: r }
  if (elapsed(r, ms)) return { rule: resetRule(r, 'Expired') }
  const latest = bars.at(-1)
  if (!latest) return { rule: { ...resetRule(r, 'No bars'), checked: ms } }
  const before = r.last
  if (before && latest.time <= before.time) return { rule: { ...r, checked: ms } }
  const parsed = study(r.code, bars, r.interval)
  const values = r.scripted ? parsed.alerts?.[r.index]?.values : parsed.plots[r.index]?.values
  const value = values?.at(-1)
  if (value === undefined || !Number.isFinite(value))
    return { rule: { ...resetRule(r, 'Warm-up'), checked: ms } }
  const last = { time: latest.time, value }
  const rule: StudyRule = { ...r, status: 'Monitoring', checked: ms, last }
  // Both kinds of rules require consecutive, observed, completed bars.
  // Ignore stale repeats, discontinuities and the first sample after a pause.
  if (!before || bars.at(-2)?.time !== before.time || !consecutive(before.time, latest.time, r.interval))
    return { rule }
  // Alert.BAR is level-triggered. A condition that remains true may fire on
  // the next completed bar. Never double-deliver a correction to the same bar.
  if (r.scripted) {
    if (value !== 1) return { rule }
    if (!r.repeat) rule.status = 'Triggered'
    return {
      rule,
      event: {
        ...last,
        key: r.id + '-' + last.time,
        symbol: r.symbol,
        interval: r.interval,
        title: r.title,
        threshold: 0,
        side: 'condition',
        sound: r.sound,
      },
    }
  }
  // A correction to the previous candle or an updated moving-average seed
  // must not create a crossing that is absent from the current sample.
  const prior = values?.at(-2)
  if (prior === undefined || !Number.isFinite(prior)) return { rule }
  const side =
    before.value <= r.threshold && prior <= r.threshold && value > r.threshold
      ? 'above'
      : before.value >= r.threshold && prior >= r.threshold && value < r.threshold
        ? 'below'
        : null
  if (!side || (r.direction !== 'either' && r.direction !== side)) return { rule }
  if (!r.repeat) rule.status = 'Triggered'
  return {
    rule,
    event: {
      ...last,
      key: r.id + '-' + last.time,
      symbol: r.symbol,
      interval: r.interval,
      title: r.title,
      threshold: r.threshold,
      side,
    },
  }
}
