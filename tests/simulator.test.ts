import { describe, expect, it, vi } from 'vitest'
import type { Capabilities, DataResponse, Quote, OptionContract, Bar } from '../shared/model.ts'
import { get } from '../src/lib/workstationTransport.ts'
import { DEMO_TIME } from '../src/fixtures/demo.ts'
import type { Comparison } from '../shared/comparison.ts'
import type { OptionActivity } from '../shared/activity.ts'

const read = <T>(path: string) => get<T>(path, new AbortController().signal)

describe('local simulator', () => {
  it('loads a single frozen session without a network or account', async () => {
    const request = vi.fn(() => {
      throw Error('unexpected request')
    })
    vi.stubGlobal('fetch', request)
    try {
      expect(await read<Capabilities>('status')).toEqual({
        aries: false,
        portfolio: false,
        demoTime: DEMO_TIME,
      })
      const prices = await read<DataResponse<Quote[]>>('quotes?source=demo&symbols=NVDA,MSFT')
      expect(prices.at).toBe(DEMO_TIME)
      expect(prices.source).toBe('demo')
      expect(prices.data.map((q) => q.symbol)).toEqual(['NVDA', 'MSFT'])
      const candles = await read<DataResponse<Bar[]>>(
        'bars?source=demo&symbol=NVDA&interval=1d&session=regular',
      )
      expect(candles.data.length).toBeGreaterThan(50)
      const dates = await read<DataResponse<string[]>>('expirations?source=demo&symbol=NVDA')
      const chain = await read<DataResponse<OptionContract[]>>(
        'chain?source=demo&symbol=NVDA&expiration=' + dates.data[0],
      )
      expect(chain.data.length).toBeGreaterThan(1)
      expect(chain.data.every((c) => c.expiration === dates.data[0] && c.underlying === 'NVDA')).toBe(
        true,
      )
      const { data: comparison } = await read<DataResponse<Comparison>>(
        'comparison?source=demo&feed=ratios&symbols=AMD,NVDA',
      )
      expect(comparison.rows).toHaveLength(2)
      const { data: activity } = await read<DataResponse<OptionActivity>>(
        'options-activity?source=demo&feed=board&symbols=AAPL&from=&to=&page=0',
      )
      expect(activity.prints.length).toBeGreaterThan(0)
      expect(request).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it.each([
    'quotes?source=public&symbols=NVDA',
    'quotes?source=aries&symbols=NVDA',
    'quotes?symbols=NVDA',
    'quotes?source=demo&source=aries&symbols=NVDA',
    'quotes?source=demo&symbols=NVDA&symbols=MSFT',
    'quotes?source=demo&symbols=NVDA?extra',
    'private/accounts?source=demo',
    'orders?source=demo',
    'bars?source=demo&symbol=AAPL&interval=1h&session=unknown',
    'chain?source=demo&symbol=NVDA&expiration=2026-02-30',
    'status?source=demo',
  ])('rejects unsupported data requests (%s)', async (path) => {
    await expect(read(path)).rejects.toBeInstanceOf(Error)
  })
  it('honors cancellation before delivering a pending simulation', async () => {
    const controller = new AbortController()
    const pending = get('quotes?source=demo&symbols=NVDA', controller.signal)
    controller.abort()
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await expect(get('status', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  })
})
