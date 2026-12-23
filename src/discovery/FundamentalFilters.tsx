import { useState, useMemo, useEffect, useRef } from 'react'
import { type Comparison } from '../../shared/comparison.ts'
import { type Source, type DataResponse } from '../../shared/model.ts'
import { get, marketUrl } from '../lib/data.ts'
import { timestamp } from '../lib/format.ts'
import { type Query } from './market.ts'
import { type StockRow } from './stockMetrics.ts'
import {
  freshRatios,
  type RatioSnapshot,
  joinRatios,
  readRatios,
  ratioChunk,
  ratioCoverage,
  ratioDates,
  ratioSymbols,
} from './fundamentals.ts'

interface State {
  key: string
  snapshot: RatioSnapshot
  loading: boolean
  error: string
}
function initial(key: string): State {
  return { key, snapshot: freshRatios(), loading: false, error: '' }
}
export function useFundamentals(source: Source, rows: StockRow[], query: Query, visible: boolean) {
  const symbols = useMemo(
    () => (visible ? ratioSymbols(rows, query.search) : []),
    [rows, query.search, visible],
  )
  const key = JSON.stringify([source, visible, symbols])
  const [run, set] = useState(() => initial(key))
  const pending = useRef<AbortController | null>(null)
  if (run.key !== key) set(initial(key))
  const state = run.key === key ? run : initial(key)
  useEffect(() => {
    const stop = () => {
      if (!pending.current) return
      pending.current.abort()
      pending.current = null
      set((old) => ({ ...old, loading: false, error: 'Stopped when this desk was hidden.' }))
    }
    const hidden = () => {
      if (document.hidden) stop()
    }
    window.addEventListener('aries:disconnect', stop)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      pending.current?.abort()
      pending.current = null
      window.removeEventListener('aries:disconnect', stop)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [key])
  async function load(restart = false) {
    if (!visible || pending.current || document.hidden || !symbols.length) return
    const controller = new AbortController()
    pending.current = controller
    const baseline = restart ? freshRatios() : state.snapshot
    set({ key, snapshot: baseline, loading: true, error: '' })
    try {
      const result = await readRatios(
        source,
        symbols,
        baseline,
        (list, signal) =>
          get<DataResponse<Comparison>>(
            marketUrl(source, 'comparison', { feed: 'ratios', symbols: list.join(',') }),
            signal,
          ),
        controller.signal,
        (snapshot) => set({ key, snapshot, loading: true, error: '' }),
      )
      if (!controller.signal.aborted) set({ key, snapshot: result, loading: false, error: '' })
    } catch (error) {
      if (!controller.signal.aborted)
        set((old) => ({
          ...old,
          loading: false,
          error: error instanceof Error ? error.message : 'Financial ratios unavailable.',
        }))
    } finally {
      if (pending.current === controller) pending.current = null
    }
  }
  function stop() {
    pending.current?.abort()
    pending.current = null
    set((old) => ({ ...old, loading: false, error: 'Load cancelled.' }))
  }
  const { dates, selected, best, observations } = useMemo(
    () => ratioDates(state.snapshot.records, query.ratioDate),
    [state.snapshot.records, query.ratioDate],
  )
  const enriched = useMemo(() => joinRatios(rows, observations), [rows, observations])
  const measured = ratioCoverage(enriched, observations, query)
  return {
    source,
    ...state,
    rows: enriched,
    dates,
    selected,
    best,
    load,
    stop,
    total: symbols.length,
    measured,
  }
}

export function FundamentalFilters({
  result,
  date,
  pick,
}: {
  result: ReturnType<typeof useFundamentals>
  date: string
  pick: (date: string) => void
}) {
  const { source, snapshot, loading, error, total, dates, best, load, stop, measured } = result
  const { checked, skipped, more, at } = snapshot
  const remaining = total - checked
  if (source === 'public')
    return (
      <p className="sc-fundamentals">
        Public does not supply financial ratios here. Remove fundamental filters to scan prices and
        volume.
      </p>
    )
  return (
    <section className="sc-fundamentals" aria-label="Fundamental filters">
      <div>
        <strong>{source === 'demo' ? 'Simulated' : 'Aries'} financial ratios</strong>
        {loading ? (
          <button type="button" onClick={stop}>
            Cancel load
          </button>
        ) : (
          <>
            {remaining > 0 && (
              <button type="button" className="dc-primary" onClick={() => void load()}>
                {checked ? 'Load next ' + Math.min(remaining, ratioChunk) : 'Load fundamentals'}
              </button>
            )}
            {checked > 0 && (
              <button type="button" onClick={() => void load(true)}>
                Refresh ratios
              </button>
            )}
          </>
        )}
        <label>
          Calculation date
          <select value={date} onChange={(e) => pick(e.target.value)} disabled={!dates.length && !date}>
            <option value="">Best coverage{best ? ' · ' + best : ''}</option>
            {date && !dates.includes(date) && (
              <option disabled value={date}>
                Missing · {date}
              </option>
            )}
            {dates.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
        <span role="status">
          {error && error + ' '}
          {!total
            ? 'No priced company symbols.'
            : checked || loading
              ? (loading ? 'Loading · ' : '') +
                checked +
                ' / ' +
                total +
                ' checked · ' +
                measured +
                ' with complete inputs' +
                (more || skipped ? ' · Partial response' : '')
              : total + ' symbols · up to ' + Math.min(total, ratioChunk) + ' per load'}
        </span>
      </div>
      <p>
        {at > 0 && 'Last check ' + timestamp(at) + '. '}One calculation date at a time. Raw returns and
        yield retain the reported scale. Empty fields have no value. Use the symbol search to narrow the
        list.
      </p>
    </section>
  )
}
