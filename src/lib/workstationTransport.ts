import { DEMO_TIME, demoProvider } from '../fixtures/demo.ts'
import { readData } from '../fixtures/read.ts'
import type { Capabilities, DataResponse } from '../../shared/model.ts'
import { readLocal } from './localMarkets.ts'

export const logo = '/orbit.svg'

// Synthetic reads stay in this page. A provider read requires this tab’s explicit connection.
export async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted()
  if (path === 'status') {
    const status: Capabilities = { aries: false, portfolio: false, demoTime: DEMO_TIME }
    return status as T
  }
  const [name, query, extra] = path.split('?')
  if (!query || extra !== undefined) throw new Error('This read is unavailable for the selected feed.')
  const params = new URLSearchParams(query)
  if (params.get('source') !== 'demo') return readLocal<T>(path, signal)
  const data = await readData(demoProvider, name, params)
  signal.throwIfAborted()
  const response: DataResponse<unknown> = { source: 'demo', at: DEMO_TIME, data }
  return response as T
}
