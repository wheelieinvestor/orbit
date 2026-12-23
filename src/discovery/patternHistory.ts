import type { Bar, Interval, Source } from '../../shared/model.ts'
import { intervals, isSymbol } from '../../shared/symbols.ts'
import { usableBars } from './patterns.ts'
import { patternHistoryLimit } from './historyLimits.ts'
export { patternHistoryLimit }

export const patternLimit = 100
export const scanPause = 1100
export type PatternSeries = { symbol: string; bars: Bar[]; reason?: string }
export type PatternBatch = { symbols: string[]; interval: Interval; source: Source; ceiling: number }
export type PatternRead = (
  source: Source,
  symbol: string,
  interval: Interval,
  signal: AbortSignal,
) => Promise<Bar[]>
export function batchIssue(batch: PatternBatch) {
  const symbols = new Set(batch.symbols)
  if (!symbols.size) return 'Choose a nonempty watchlist or symbol.'
  if (symbols.size > patternLimit)
    return 'Choose a smaller universe of up to ' + patternLimit + ' symbols.'
  if (!intervals.includes(batch.interval) || !batch.symbols.every(isSymbol))
    return 'Choose a valid interval and symbols.'
  if (!Number.isSafeInteger(batch.ceiling) || batch.ceiling <= 0) return 'Waiting for the market clock.'
  return ''
}
function wait(signal: AbortSignal, ms: number) {
  signal.throwIfAborted()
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
// strategy/history already drops the newest connected bar. Demo has one
// simulated current bar, removed here to give both sources the same rule.
export async function collectPatterns(
  batch: PatternBatch,
  signal: AbortSignal,
  read: PatternRead,
  publish: (row: PatternSeries) => void,
) {
  const issue = batchIssue(batch)
  if (issue) throw Error(issue)
  const { source, interval, ceiling } = batch
  let failures = 0
  for (const [i, symbol] of [...new Set(batch.symbols)].entries()) {
    signal.throwIfAborted()
    if (i && (source !== 'demo' || i % 6 === 0)) await wait(signal, source !== 'demo' ? scanPause : 0)
    signal.throwIfAborted()
    let data: Bar[]
    try {
      data = await read(source, symbol, interval, signal)
    } catch (error) {
      signal.throwIfAborted()
      const msg = error instanceof Error ? error.message : ''
      if (/429|rate|budget|limit|busy|too many|throttl/i.test(msg))
        throw Error('Stopped at a request limit. Wait before scanning again.', { cause: error })
      if (/session|auth|connect|access|permission|mismatch|credentials|offline/i.test(msg))
        throw Error('Connection interrupted. Scan stopped.', { cause: error })
      publish({ symbol, bars: [], reason: 'History unavailable' })
      if (++failures >= 3) throw Error('Stopped after three consecutive data errors.', { cause: error })
      continue
    }
    signal.throwIfAborted()
    failures = 0
    const bars = (source === 'demo' ? data.slice(0, -1) : data).slice(-patternHistoryLimit)
    if (!bars.length) publish({ symbol, bars: [], reason: 'No completed bars' })
    else if (!usableBars(bars, ceiling)) publish({ symbol, bars: [], reason: 'Invalid prices or time' })
    else publish({ symbol, bars })
  }
}
