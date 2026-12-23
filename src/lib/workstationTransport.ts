import { DEMO_TIME, demoProvider } from '../fixtures/demo.ts'
import { readData } from '../fixtures/read.ts'
import type { Capabilities, DataResponse } from '../../shared/model.ts'

export const offline = true
export const logo = '/orbit.svg'
export const providerLabel = 'Demo'

// Keep market queries in the page. Neither a saved layout nor a URL can select a remote feed.
export async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  if (path === 'status') {
    const status: Capabilities = { aries: false, portfolio: false, demoTime: DEMO_TIME }
    return status as T
  }
  const [name, query, extra] = path.split('?')
  if (!query || extra !== undefined) throw new Error('Invalid simulator request.')
  const data = await readData(demoProvider, name, new URLSearchParams(query))
  signal.throwIfAborted()
  const response: DataResponse<unknown> = { source: 'demo', at: DEMO_TIME, data }
  return response as T
}
