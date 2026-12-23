import type { Bar, Interval, Session, Source } from '../../shared/model.ts'
import { isSymbol, supportsExtended } from '../../shared/symbols.ts'
import { sessionSegments } from '../charts/aggregation.ts'
import { completedStudyBars, consecutive } from '../strategy/sessionClock.ts'
import { maxBars, study } from '../strategy/script.ts'
import { patternHistoryLimit, patternLimit, scanPause } from './patternHistory.ts'
import { ratioChunk } from './fundamentals.ts'
import { usableBars } from './patterns.ts'
import { studyPlan, type StudyConfig } from './stockStudySettings.ts'
export {
  comparisons,
  defaultStudy,
  studyNames,
  studyPlan,
  type StudyConfig,
} from './stockStudySettings.ts'

export const studyBatch = ratioChunk
export type Reading = {
  symbol: string
  value?: number
  prior?: number
  start?: number
  end?: number
  match?: boolean
  issue?: string
}

type Plan = ReturnType<typeof studyPlan>

// The provider timestamps each response. A cached, forming candle must never
// become complete by waiting for a later batch. Pin every symbol to the earlier
// of its response and the market clock at the start of this pass.
function finished(bars: Bar[], plan: Plan, at: number) {
  if (plan.session === 'regular') return completedStudyBars(bars, plan.interval, at)
  if (plan.interval === '1d' || plan.interval === '1w') return []
  const step = seconds[plan.interval]
  let day = -1
  let segments: ReturnType<typeof sessionSegments> = []
  return bars.filter(({ time }) => {
    if (!Number.isSafeInteger(time) || time <= 0 || time > at) return false
    const key = marketDay(time)
    if (key !== day) {
      day = key
      segments = sessionSegments(time, 'extended')
    }
    return segments.some(
      ({ start, end }) =>
        time >= start && time < end && (time - start) % step === 0 && Math.min(time + step, end) <= at,
    )
  })
}
const marketDay = (t: number) => Math.floor((t - 6 * 3600) / 86400) * 86400
const seconds = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600 } as const
function neighbors(a: number, b: number, plan: Plan) {
  if (plan.session === 'regular') return consecutive(a, b, plan.interval)
  if (plan.interval === '1d' || plan.interval === '1w') return false
  const segments = sessionSegments(a, 'extended')
  const segment = segments.find((x) => a >= x.start && a < x.end)
  if (!segment) return false
  const end = Math.min(a + seconds[plan.interval], segment.end)
  if (marketDay(a) === marketDay(b)) return end === b
  return (
    end === segments.at(-1)?.end &&
    b === sessionSegments(b, 'extended')[0]?.start &&
    consecutive(marketDay(a), marketDay(b), '1d')
  )
}

export function studyReading(symbol: string, plan: Plan, input: Bar[], at: number): Reading {
  if (!Number.isSafeInteger(at) || at <= 0 || at >= 253402300800)
    return { symbol, issue: 'Invalid clock' }
  const bars = finished(input.slice(-maxBars), plan, at).slice(-patternHistoryLimit)
  if (!bars.length) return { symbol, issue: 'No completed bars' }
  if (!usableBars(bars, at)) return { symbol, issue: 'Invalid bars' }
  const end = bars.at(-1)!.time
  const span = { symbol, start: bars[0].time, end }
  const values = study(plan.code, bars, plan.interval).plots[0].values
  const value = values[values.length - 1]
  if (!Number.isFinite(value)) return { ...span, issue: 'Warm-up or missing input' }
  const { comparison, level } = plan
  if (comparison === 'above' || comparison === 'below' || comparison === 'nonzero')
    return {
      ...span,
      value,
      match:
        comparison === 'above' ? value > level : comparison === 'below' ? value < level : value !== 0,
    }
  const prior = values[values.length - 2]
  if (!Number.isFinite(prior)) return { ...span, value, issue: 'No prior value' }
  if (!neighbors(bars.at(-2)!.time, end, plan)) return { ...span, value, issue: 'Gap before last bar' }
  const up = prior <= level && value > level
  const down = prior >= level && value < level
  return {
    ...span,
    value,
    prior,
    match: comparison === 'up' ? up : comparison === 'down' ? down : up || down,
  }
}

type Read = (
  source: Source,
  symbol: string,
  interval: Interval,
  signal: AbortSignal,
  session: Session,
) => Promise<{ bars: Bar[]; at: number }>
function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((done, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      done()
    }, ms)
    signal.addEventListener('abort', stop, { once: true })
  })
}
export async function runStudies(
  source: Source,
  symbols: string[],
  config: StudyConfig,
  ceiling: number,
  signal: AbortSignal,
  read: Read,
  publish: (r: Reading) => void,
  pace: { next: number },
) {
  signal.throwIfAborted()
  const plan = studyPlan(config)
  if (
    (source !== 'aries' && source !== 'public' && source !== 'demo') ||
    !symbols.length ||
    symbols.length > studyBatch ||
    symbols.length > patternLimit ||
    new Set(symbols).size !== symbols.length ||
    !symbols.every(isSymbol) ||
    !Number.isSafeInteger(ceiling) ||
    ceiling <= 0 ||
    ceiling >= 253402300800
  )
    throw Error('Check the symbols and market clock.')
  for (const [i, symbol] of symbols.entries()) {
    signal.throwIfAborted()
    if (plan.session === 'extended' && !supportsExtended(symbol, plan.interval)) {
      publish({ symbol, issue: 'No extended session' })
      continue
    }
    const delay = source !== 'demo' ? Math.min(scanPause, pace.next - Date.now()) : 0
    if (delay > 0 || (i > 0 && i % 6 === 0)) await wait(Math.max(0, delay), signal)
    signal.throwIfAborted()
    if (source !== 'demo') pace.next = Date.now() + scanPause
    let data: Awaited<ReturnType<Read>>
    try {
      data = await read(source, symbol, plan.interval, signal, plan.session)
    } catch (error) {
      signal.throwIfAborted()
      const limited =
        error instanceof Error && /429|rate limit|budget|too many|throttl|busy/i.test(error.message)
      throw Error(
        limited
          ? 'Request limit reached. Wait before running the study again.'
          : 'History unavailable. Study stopped.',
        { cause: error },
      )
    }
    signal.throwIfAborted()
    publish(studyReading(symbol, plan, data.bars, Math.min(ceiling, data.at)))
  }
}
