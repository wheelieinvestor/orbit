import type { Bar, DataResponse, Source } from '../../shared/model.ts'
import { client, get, marketUrl } from '../lib/data.ts'
import type { Reader } from './model.ts'
import { maxLegs } from './expression.ts'

export function historyReader(source: Source): Reader {
  // One small cache per open panel. Reweighting the same basket or pressing
  // Refresh in quick succession should not spend eight more provider calls.
  const recent = new Map<string, { when: number; response: DataResponse<Bar[]> }>()
  return async (symbol, interval, session, signal) => {
    signal.throwIfAborted()
    const request = marketUrl(source, 'bars', { symbol, interval, session })
    const hit = recent.get(request)
    const key = ['market', source, request]
    const entry = client.getQueryState<DataResponse<Bar[]>>(key)
    const age = Date.now() - (entry?.dataUpdatedAt ?? 0)
    if (
      hit &&
      Date.now() >= hit.when &&
      (source === 'demo' || Date.now() - hit.when < 10000) &&
      (!entry?.data || entry.data.at <= hit.response.at)
    )
      return hit.response
    if (
      entry?.status === 'success' &&
      entry.data &&
      !entry.isInvalidated &&
      age >= 0 &&
      (source === 'demo' || age < 10000)
    )
      return entry.data
    // This is a user-initiated snapshot. Do not attach an automatic polling
    // subscription or alter the lifetime of a chart using the same symbol.
    const response = await get<DataResponse<Bar[]>>(request, signal)
    signal.throwIfAborted()
    if (
      response?.source === source &&
      Number.isSafeInteger(response.at) &&
      Array.isArray(response.data) &&
      response.data.length > 0 &&
      response.data.length <= 50000
    ) {
      recent.delete(request)
      if (recent.size >= maxLegs) recent.delete(recent.keys().next().value!)
      recent.set(request, { when: Date.now(), response })
    }
    return response
  }
}
