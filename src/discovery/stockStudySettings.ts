import type { Interval, Session } from '../../shared/model.ts'
import { intervals } from '../../shared/symbols.ts'
import { study } from '../strategy/script.ts'
import { patternHistoryLimit } from './historyLimits.ts'

// The formula parser accepts integer periods up to 250. Keep space for
// a previous value and an offset bar if discovery ever lowers its cap.
const maxPeriod = Math.min(250, patternHistoryLimit - 2)
export const studyNames = {
  rsi: 'RSI',
  sma: 'Simple average',
  ema: 'Exponential average',
  distance: 'Distance from EMA (%)',
  atr: 'Average true range',
  volume: 'Relative volume',
  change: 'Price change (%)',
  custom: 'Custom plot',
} as const
export const comparisons = {
  above: 'Above',
  below: 'Below',
  up: 'Crosses above',
  down: 'Crosses below',
  either: 'Crosses either way',
  nonzero: 'Nonzero',
} as const
export type StudyConfig = {
  kind: keyof typeof studyNames
  interval: Interval
  session: Session
  length: string
  comparison: keyof typeof comparisons
  threshold: string
  code: string
}
export const defaultStudy: StudyConfig = {
  kind: 'rsi',
  interval: '1d',
  session: 'regular',
  length: '14',
  comparison: 'above',
  threshold: '50',
  code: 'plot scan = close > ExpAverage(close, 20);',
}

export function studyPlan(config: StudyConfig) {
  const { kind, length, threshold, comparison, interval, session } = config
  if (
    typeof kind !== 'string' ||
    !Object.hasOwn(studyNames, kind) ||
    typeof comparison !== 'string' ||
    !Object.hasOwn(comparisons, comparison) ||
    !intervals.includes(interval) ||
    !['regular', 'extended'].includes(session) ||
    (session === 'extended' && (interval === '1d' || interval === '1w'))
  )
    throw Error('Choose a valid study, interval and session.')
  if (
    kind !== 'custom' &&
    (typeof length !== 'string' || !/^[1-9]\d{0,2}$/.test(length) || Number(length) > maxPeriod)
  )
    throw Error('Use a whole lookback from 1 to ' + maxPeriod + ' bars.')
  if (
    comparison !== 'nonzero' &&
    (typeof threshold !== 'string' ||
      threshold.length > 22 ||
      !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(threshold) ||
      Math.abs(+threshold) > 1e15)
  )
    throw Error('Enter a finite numeric threshold.')
  const expressions = {
    rsi: 'RSI(' + length + ')',
    sma: 'Average(close, ' + length + ')',
    ema: 'ExpAverage(close, ' + length + ')',
    distance: '100 * (close / ExpAverage(close, ' + length + ') - 1)',
    atr: 'ATR(' + length + ')',
    volume: 'volume / Average(volume, ' + length + ')[1]',
    change: '100 * (close / close[' + length + '] - 1)',
  }
  const code = kind === 'custom' ? config.code : 'plot value = ' + expressions[kind] + ';'
  if (typeof code !== 'string') throw Error('Enter a study formula.')
  const preview = study(code, [], interval)
  if (preview.plots.length !== 1 || preview.enter || preview.exit)
    throw Error('Use exactly one plot and no strategy orders.')
  return {
    interval,
    session,
    code,
    comparison,
    level: comparison === 'nonzero' ? 0 : +threshold,
  }
}

// Save only controls used by this study. In particular, switching from Custom
// back to a built-in must never save the custom text still in the editor.
export function studySettings({
  kind,
  interval,
  session,
  comparison,
  length,
  threshold,
  code,
}: StudyConfig) {
  return {
    kind,
    interval,
    session,
    comparison,
    ...(kind === 'custom' ? { code } : { length }),
    ...(comparison === 'nonzero' ? {} : { threshold }),
  }
}
export type SavedStudy = ReturnType<typeof studySettings>
export function studyEditor(saved: SavedStudy): StudyConfig {
  return { ...defaultStudy, ...saved }
}

export function readSavedStudy(raw: unknown): SavedStudy | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  try {
    const clean = studySettings(raw as StudyConfig)
    // Never repair a missing comparison, threshold, formula or session with
    // defaults. An unrecognized field might itself be a future restriction.
    if (
      Object.keys(raw).length !== Object.keys(clean).length ||
      !Object.entries(clean).every(
        ([key, value]) => Object.hasOwn(raw, key) && typeof value === 'string',
      )
    )
      return null
    studyPlan(studyEditor(clean))
    return clean
  } catch {
    return null
  }
}
