import { useEffect, useRef, useState } from 'react'
import type { Bar, DataResponse, Source } from '../../shared/model.ts'
import { get, marketUrl } from '../lib/data.ts'
import {
  collectHistory,
  historyPlan,
  betaExposure,
  WINDOWS,
  benchmarkChoices,
  BadBenchmark,
  type WindowLength,
  type RiskRow,
  type BetaSnapshot,
} from './risk.ts'

// Both views share a single on-demand, paced history loader. Remount on
// membership, data source or completed-session changes to cancel old jobs.
export function useBeta(rows: RiskRow[], source: Source, at: number, stale: boolean) {
  const [benchmark, change] = useState('SPY')
  const [length, windowSize] = useState<WindowLength>(63)
  const [snapshot, store] = useState<BetaSnapshot>()
  const [done, progress] = useState<number>()
  const [note, report] = useState('')
  const job = useRef<AbortController | null>(null)
  const symbols = historyPlan(rows, benchmark)
  const result = snapshot ? betaExposure(rows, snapshot) : undefined
  const running = done !== undefined
  function cancel() {
    job.current?.abort()
    job.current = null
    progress(undefined)
    report('Calculation canceled. No further requests will be made.')
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden && job.current) cancel()
    }
    const clear = () => {
      job.current?.abort()
      job.current = null
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('aries:disconnect', clear)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('aries:disconnect', clear)
      clear()
    }
  }, [])
  function reset() {
    store(undefined)
    report('')
  }
  async function run() {
    if (job.current || !symbols.length || stale || !at || document.hidden) return
    const controller = new AbortController()
    job.current = controller
    reset()
    progress(0)
    try {
      const data = await collectHistory(
        rows,
        benchmark,
        length,
        source,
        at,
        AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
        (symbol, signal) =>
          get<DataResponse<Bar[]>>(
            marketUrl(source, 'bars', { symbol, interval: '1d', session: 'regular' }),
            signal,
          ),
        (n) => {
          if (!controller.signal.aborted) progress(n)
        },
      )
      if (!controller.signal.aborted) store(data)
    } catch (error) {
      if (!controller.signal.aborted)
        report(
          error instanceof BadBenchmark
            ? benchmark +
                ' history unavailable. ' +
                error.message +
                '. Try a different period or benchmark.'
            : 'History request stopped. Check your connection or provider limits before trying again.',
        )
    } finally {
      if (job.current === controller) {
        job.current = null
        progress(undefined)
      }
    }
  }
  return {
    benchmark,
    length,
    progress: done,
    note,
    snapshot,
    symbols,
    result,
    running,
    cancel,
    run,
    reset,
    change,
    windowSize,
    stale,
    at,
  }
}
export function BetaControls({ state }: { state: ReturnType<typeof useBeta> }) {
  const {
    benchmark,
    length,
    progress: done,
    note,
    symbols,
    result,
    running,
    cancel,
    run,
    reset,
    change,
    windowSize,
    stale,
    at,
  } = state
  return (
    <>
      <div className="tw-actions">
        <label>
          Benchmark{' '}
          <select
            value={benchmark}
            disabled={running}
            onChange={(e) => {
              change(e.target.value)
              reset()
            }}
          >
            {benchmarkChoices.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          Lookback{' '}
          <select
            value={length}
            disabled={running}
            onChange={(e) => {
              windowSize(Number(e.target.value) as WindowLength)
              reset()
            }}
          >
            {WINDOWS.map((w) => (
              <option key={w} value={w}>
                {w} sessions
              </option>
            ))}
          </select>
        </label>
        {running ? (
          <button onClick={cancel}>Cancel history</button>
        ) : (
          <button
            className="tw-primary"
            disabled={!symbols.length || stale || !at}
            onClick={() => void run()}
          >
            {result ? 'Refresh beta' : 'Calculate beta'}
          </button>
        )}
        <span className="tw-badge">
          {running
            ? done + ' / ' + symbols.length + ' loaded'
            : symbols.length
              ? symbols.length + ' market histories'
              : 'No supported positions'}
        </span>
      </div>
      {running && <progress aria-label="History progress" value={done} max={symbols.length} />}
      {note && (
        <p className="tw-note" role="status">
          {note}
        </p>
      )}
    </>
  )
}
