import type { Bar, DataResponse, Interval, Session, Source } from '../../shared/model.ts'
import { prepareBars } from '../charts/studies.ts'
import { client, get, marketUrl } from '../lib/data.ts'
import { completedStudyBars } from './sessionClock.ts'
import { maxBars } from './script.ts'

export async function historySnapshot(
  source: Source,
  symbol: string,
  interval: Interval,
  signal: AbortSignal,
  session: Session = 'regular',
) {
  const url = marketUrl(source, 'bars', { symbol, interval, session })
  const key = ['market', source, url]
  const cached = client.getQueryState<DataResponse<Bar[]>>(key)
  const stale = interval === '1d' || interval === '1w' ? 60000 : 12000
  const age = cached ? Date.now() - cached.dataUpdatedAt : Infinity
  const fresh =
    cached?.status === 'success' && cached.data && (source === 'demo' || (age >= 0 && age < stale))
  const reply = fresh ? cached.data : await get<DataResponse<Bar[]>>(url, signal)
  signal.throwIfAborted()
  if (!reply || source !== reply.source || !Array.isArray(reply.data) || !Number.isFinite(reply.at))
    throw Error('Source mismatch')
  if (!fresh && client.getQueryState(key)?.fetchStatus !== 'fetching') client.setQueryData(key, reply)
  return { bars: prepareBars(reply.data), at: reply.at }
}
// Other tools can explicitly retain their own conservative newest-bar rule.
export async function studyHistory(
  source: Source,
  symbol: string,
  interval: Interval,
  signal: AbortSignal,
) {
  const { bars, at } = await historySnapshot(source, symbol, interval, signal)
  return completedStudyBars(bars, interval, at).slice(-maxBars)
}
export async function history(source: Source, symbol: string, interval: Interval, signal: AbortSignal) {
  const { bars: sorted } = await historySnapshot(source, symbol, interval, signal)
  if (source !== 'demo') sorted.pop()
  return sorted.slice(-maxBars)
}
