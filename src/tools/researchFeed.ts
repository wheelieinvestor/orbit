import type { Source } from '../../shared/model.ts'
import { useQuery } from '@tanstack/react-query'
import type { ResearchFeed, ResearchItem } from '../../shared/research.ts'
import { get } from '../lib/data.ts'

export function sample(symbol: string): ResearchItem[] {
  return [
    {
      category: 'News',
      date: '2026-12-17T20:35:00Z',
      publisher: 'Demo wire',
      title: 'Semiconductors lead the afternoon session as volume picks up',
    },
    {
      category: 'News',
      date: '2026-12-17T20:21:00Z',
      publisher: 'Demo wire',
      title: 'Traders watch the Treasury market ahead of inflation data',
    },
    {
      category: 'Economy',
      date: '2026-12-18T13:30:00Z',
      publisher: 'Demo calendar',
      title: 'Personal income and spending',
    },
    {
      category: 'Economy',
      date: '2026-12-21T15:00:00Z',
      publisher: 'Demo calendar',
      title: 'Consumer confidence survey',
    },
    {
      category: 'Earnings',
      date: '2026-12-18',
      publisher: 'Demo calendar',
      title: symbol + ' · After close · EPS estimate 1.05',
      symbol,
    },
    {
      category: 'Analysts',
      date: '2026-12-17',
      publisher: 'Demo wire',
      title: symbol + ' · 12 buy / 5 hold / 2 sell',
      symbol,
    },
  ]
}
export function useResearchFeed(source: Source, selected: string, enabled = true) {
  return useQuery({
    queryKey: ['market', source, 'research', selected],
    enabled: source === 'aries' && enabled,
    queryFn: async ({ signal }) => {
      const response = await get<ResearchFeed>('research?symbol=' + encodeURIComponent(selected), signal)
      if (
        response.source !== 'aries' ||
        response.symbol !== selected ||
        !Array.isArray(response.items) ||
        !Array.isArray(response.restricted) ||
        !Array.isArray(response.unavailable) ||
        !Number.isFinite(response.updated)
      )
        throw new Error('Unexpected research data.')
      return response
    },
    retry: false,
    refetchInterval: (q) => (q.state.error ? false : 600000),
    refetchOnWindowFocus: false,
    staleTime: 600000,
    gcTime: 600000,
  })
}
