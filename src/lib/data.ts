import { get } from './workstationTransport.ts'
export { get, offline, logo, providerLabel } from './workstationTransport.ts'
import { QueryClient, queryOptions, useQuery } from '@tanstack/react-query'
import type {
  Bar,
  Capabilities,
  DataResponse,
  Interval,
  OptionContract,
  Quote,
  Session,
  Source,
} from '../../shared/model.ts'
import { supportsExtended } from '../../shared/symbols.ts'
import { now, sessionLabel } from './format.ts'
import { verifyMarketData } from './marketValidation.ts'
import { chartResponse } from './prepareBars.ts'

export const client = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      gcTime: 300_000,
      refetchOnWindowFocus: true,
      networkMode: 'always',
      refetchIntervalInBackground: false,
    },
  },
})
export function useConfig() {
  return useQuery({
    queryKey: ['status'],
    queryFn: ({ signal }) => get<Capabilities>('status', signal),
    staleTime: Infinity,
  })
}
export function marketUrl(source: Source, resource: string, params: Record<string, string>) {
  return resource + '?' + new URLSearchParams({ source, ...params }).toString()
}
function marketOptions<T>(
  source: Source,
  resource: Parameters<typeof verifyMarketData>[0],
  params: Record<string, string>,
  period: number,
  enabled = true,
) {
  const key = marketUrl(source, resource, params)
  const cacheOnly = source === 'demo'
  return queryOptions({
    queryKey: ['market', source, key],
    queryFn: async ({ signal }) => {
      const response = await get<DataResponse<T>>(key, signal)
      if (response.source !== source || !Number.isFinite(response.at) || response.data == null)
        throw new Error('Data source mismatch. Refresh this panel.')
      verifyMarketData(resource, params, response.data)
      return response
    },
    staleTime: cacheOnly ? Infinity : period * 0.9,
    enabled,
    refetchInterval: () =>
      cacheOnly ? false : sessionLabel(now()) === 'Market closed' ? Math.max(period, 120000) : period,
  })
}
function useMarket<T>(...args: Parameters<typeof marketOptions<T>>) {
  return useQuery(marketOptions<T>(...args))
}
export function quoteOptions(source: Source, symbols: string[]) {
  const tickers = [...new Set(symbols)].sort().join(',')
  return marketOptions<Quote[]>(source, 'quotes', { symbols: tickers }, 3000, !!tickers)
}
export function useBars(
  source: Source,
  symbol: string,
  interval: Interval,
  session: Session,
  enabled = true,
  period?: number,
) {
  return useQuery({
    ...marketOptions<Bar[]>(
      source,
      'bars',
      { symbol, interval, session: supportsExtended(symbol, interval) ? session : 'regular' },
      period ?? (interval === '1d' || interval === '1w' ? 60000 : 12000),
      enabled,
    ),
    select: chartResponse,
  })
}
export function useExpirations(source: Source, symbol: string) {
  return useMarket<string[]>(source, 'expirations', { symbol }, 300000)
}
export function chainOptions(source: Source, symbol: string, expiration: string) {
  return marketOptions<OptionContract[]>(source, 'chain', { symbol, expiration }, 10000, !!expiration)
}
export function useChain(source: Source, symbol: string, expiration: string) {
  return useQuery(chainOptions(source, symbol, expiration))
}
