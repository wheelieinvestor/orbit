import { skipToken, useQuery, type QueryClient } from '@tanstack/react-query'
import type { Source } from '../../shared/model.ts'
import { mergeLabel, sampleLabels, type Industries, type Labels } from './industry.ts'

const key = (source: Source) => ['market', source, 'industry-labels']
const empty: Industries = new Map()

export function rememberProfile(client: QueryClient, symbol: string, { sector, industry }: Labels) {
  client.setQueryData<Industries>(key('aries'), (prior) =>
    mergeLabel(prior ?? new Map(), symbol, { sector, industry }),
  )
}

export function useIndustries(source: Source) {
  // This observer never requests data. Only an explicit user action or a
  // previously requested company profile can fill the session-specific map.
  return (
    useQuery<Industries>({
      queryKey: key(source),
      enabled: false,
      queryFn: skipToken,
      initialData: source === 'demo' ? sampleLabels : empty,
      staleTime: Infinity,
      gcTime: Infinity,
    }).data ?? empty
  )
}
