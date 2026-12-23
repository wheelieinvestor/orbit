import { CloseQueue } from './closeQueue.ts'
import { useEffect, useMemo } from 'react'
import { useQueries, type UseQueryResult } from '@tanstack/react-query'
import { names } from '../../shared/symbols.ts'
import type { DataResponse, Quote, Source } from '../../shared/model.ts'
import { get, marketUrl, quoteOptions } from './data.ts'
import { useAlertSymbols } from '../journal/useJournal.ts'
import { usePaperSymbols } from '../broker/index.ts'
import { panelSymbol, type Workspace } from './store.ts'
import { completedSession } from '../../shared/sessions.ts'
const core = Object.keys(names)
// Split required subscriptions across requests. Only spare capacity goes to inactive lists.
export function quoteBatches(required: string[], optional: string[]) {
  const tickers = new Set(required.filter((s) => !Object.hasOwn(names, s)))
  for (const s of optional) {
    if (tickers.size >= 100) break
    if (!Object.hasOwn(names, s)) tickers.add(s)
  }
  const extra = [...tickers].sort()
  const batches = [core]
  for (let i = 0; i < extra.length; i += 100) batches.push(extra.slice(i, i + 100))
  return batches
}
function combineBatches(results: UseQueryResult<DataResponse<Quote[]>>[]) {
  return results.map(({ data, error, isLoading }) => ({ data, error, isLoading }))
}
// Keep most of the per-account request budget available for active charts and option chains.
const queue = new CloseQueue()
function closeFor(source: Source, symbol: string, date: string, signal: AbortSignal) {
  return queue.run(symbol, signal, async () => {
    const result = await get<DataResponse<Quote>>(marketUrl(source, 'close', { symbol }), signal)
    if (
      result.source !== source ||
      !Number.isFinite(result.at) ||
      result.data?.symbol !== symbol ||
      result.data.closeDate !== date
    )
      throw new Error('No close for this session.')
    return result
  })
}
export function useUniverse(
  w: Workspace,
  source: Source,
  closed: boolean,
  clock: number,
  header: readonly string[],
  detached: readonly string[] = [],
) {
  const held = usePaperSymbols(source)
  const alerted = useAlertSymbols(source)
  const list = w.watchlists.find((l) => l.name === w.activeList) ?? w.watchlists[0]
  const visible = [
    w.symbol,
    ...detached,
    ...header,
    w.benchmark,
    ...w.panes.map((p) => panelSymbol(w, p)),
    ...list.symbols,
    ...held,
    ...alerted,
  ]
  const batches = quoteBatches(
    visible,
    w.watchlists.flatMap((l) => l.symbols),
  )
  const live = useQueries({
    queries: closed ? [] : batches.map((batch) => quoteOptions(source, batch)),
    combine: combineBatches,
  })
  const latest = useMemo(
    () => new Map(live.flatMap((b) => (b.error ? [] : (b.data?.data ?? []))).map((q) => [q.symbol, q])),
    [live],
  )
  const discovery = w.tab === 'Scan' || w.tab === 'MarketWatch'
  const symbols = closed ? [...new Set([...visible, ...(discovery ? batches.flat() : [])])] : []
  const date = closed ? completedSession(clock) : ''
  const closes = useQueries({
    queries: symbols.map((symbol) => ({
      queryKey: ['market', source, 'close', date, symbol],
      queryFn: ({ signal }: { signal: AbortSignal }) => closeFor(source, symbol, date, signal),
      staleTime: 1_800_000,
      gcTime: 3_600_000,
      refetchInterval: 1_800_000,
    })),
  })
  useEffect(() => {
    if (closed) queue.prioritize(w.symbol)
  }, [w.symbol, closed, date])
  const stableKey = (closed ? [...symbols] : batches.flat()).sort().join(',')
  const universe = useMemo(() => stableKey.split(',').filter(Boolean), [stableKey])
  const active = live[batches.findIndex((b) => b.includes(w.symbol))]
  const main = live[0]
  const other = { error: live.slice(1).find((b) => b.error)?.error }
  if (!closed)
    return {
      list,
      quotes: latest,
      universe,
      active,
      main,
      other,
      loading: live.some((b) => b.isLoading),
    }
  const quotes = new Map<string, Quote>()
  let at = 0
  for (const r of closes)
    if (!r.error && r.data) {
      quotes.set(r.data.data.symbol, r.data.data)
      at = Math.max(at, r.data.at)
    }
  const failed = closes.filter((r) => r.error)
  const error = failed.length === closes.length ? failed[0]?.error : null
  return {
    list,
    quotes,
    universe,
    active: closes[0],
    main: { data: at ? { at } : undefined, error },
    other: { error: failed[0]?.error },
    loading: closes.some((c) => c.isLoading),
  }
}
