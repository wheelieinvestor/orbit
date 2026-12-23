import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { type DigestFeed, type MarketSchedule } from '../../shared/research.ts'
import { get } from '../lib/data.ts'
import { validDigest, validSchedule } from './model.ts'

export function useResearchPage<T extends 'digest' | 'calendar'>(
  mode: T,
  symbols: string[],
  online: boolean,
  month = '',
) {
  const params = new URLSearchParams({ mode, symbols: symbols.join(',') })
  if (mode === 'calendar') params.set('month', month)
  const key = params.toString()
  // Changing the displayed week or event filters within a month reuses this query.
  // Rapid changes to a watchlist, date or linked symbol wait for the final choice.
  const [settled, set] = useState('')
  useEffect(() => {
    if (!online || !symbols.length) return
    const id = setTimeout(() => set(key), 350)
    return () => clearTimeout(id)
  }, [online, key, symbols.length])
  const enabled = online && !!symbols.length && settled === key
  const query = useQuery({
    enabled,
    queryKey: ['market', 'aries', 'research-page', key],
    queryFn: async ({ signal }) => {
      const data = await get<MarketSchedule | DigestFeed>('research?' + key, signal)
      const valid =
        mode === 'digest'
          ? validDigest(data as DigestFeed, symbols)
          : validSchedule(data as MarketSchedule, symbols, month)
      if (!valid) throw Error('Aries returned a different research selection.')
      return data as T extends 'digest' ? DigestFeed : MarketSchedule
    },
    retry: false,
    retryOnMount: false,
    staleTime: 600000,
    gcTime: 600000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  return {
    data: online && !query.isError ? query.data : undefined,
    loading: online && !!symbols.length && (!enabled || query.isFetching),
    error: online && query.isError ? query.error.message : null,
    refresh: () => {
      if (enabled && !query.isFetching) void query.refetch()
    },
  }
}
