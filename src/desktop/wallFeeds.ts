import type { Bar, Source } from '../../shared/model.ts'
import { historySnapshot } from '../strategy/history.ts'
import { uniqueFeeds, type WallFeed } from './wallModel.ts'
export type Snapshot = { bars: Bar[]; at?: number; error?: string; loading?: boolean }
const delay = (signal: AbortSignal, ms: number) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const cleanup = () => signal.removeEventListener('abort', stop)
    const timer = setTimeout(() => {
      cleanup()
      resolve()
    }, ms)
    function stop() {
      clearTimeout(timer)
      cleanup()
      reject(signal.reason)
    }
    signal.addEventListener('abort', stop, { once: true })
  })
export const refreshPause = (signal: AbortSignal) => delay(signal, 60000)
export async function loadWall(
  feeds: WallFeed[],
  signal: AbortSignal,
  publish: (key: string, result: Snapshot, done: number, total: number) => void,
  read = historySnapshot,
  wait = delay,
  source: Source = 'aries',
) {
  const items = uniqueFeeds(feeds)
  if (!items.length || items.length > 32) throw Error('Choose between one and 32 chart feeds.')
  let failures = 0
  for (const [i, item] of items.entries()) {
    signal.throwIfAborted()
    if (i) await wait(signal, 1250)
    signal.throwIfAborted()
    const { symbol, interval, session, key } = item
    try {
      const snap = await read(source, symbol, interval, signal, session)
      signal.throwIfAborted()
      publish(
        key,
        snap.bars.length ? snap : { ...snap, error: 'No bars for this interval.' },
        i + 1,
        items.length,
      )
      failures = 0
    } catch (e) {
      signal.throwIfAborted()
      const msg = e instanceof Error ? e.message : ''
      publish(key, { bars: [], error: 'History unavailable.' }, i + 1, items.length)
      if (/429|budget|limit|throttl|too many|busy/i.test(msg))
        throw Error('Stopped at the data limit. Wait before refreshing.', { cause: e })
      if (/session|connect|credential|authoriz|authenticat|offline|source mismatch/i.test(msg))
        throw Error('Connection interrupted. Check your session.', { cause: e })
      if (++failures >= 3) throw Error('Stopped after three consecutive data errors.', { cause: e })
    }
  }
}
