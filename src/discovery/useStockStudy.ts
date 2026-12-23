import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Source } from '../../shared/model.ts'
import { now } from '../lib/format.ts'
import { historySnapshot } from '../strategy/history.ts'
import { patternLimit } from './patternHistory.ts'
import {
  defaultStudy,
  runStudies,
  studyBatch,
  studyPlan,
  type Reading,
  type StudyConfig,
} from './stockStudies.ts'

function fresh(key: string, error = '') {
  return { key, results: [] as Reading[], ceiling: 0, loading: false, checked: 0, all: false, error }
}

interface Inputs {
  initial?: StudyConfig
  source: Source
  asOf: number
  scope: string
  symbols: string[]
  blocked: string
  expanded: boolean
}

export function useStockStudy({ source, asOf, scope, symbols, blocked, expanded, initial }: Inputs) {
  const [config, edit] = useState<StudyConfig | null>(initial ?? null)
  const pending = useRef<AbortController | null>(null)
  const pace = useRef({ next: 0 })
  const validation = useMemo(() => {
    if (!config) return ''
    try {
      studyPlan(config)
      return ''
    } catch (error) {
      return error instanceof Error ? error.message : 'Invalid study.'
    }
  }, [config])
  const total = symbols.length
  const issue =
    validation ||
    blocked ||
    (!asOf
      ? 'Waiting for quotes.'
      : !total
        ? 'No stock matches to check.'
        : total > patternLimit
          ? 'Narrow the list to ' + patternLimit + ' matches or fewer.'
          : '')
  // Membership changes invalidate a pass immediately. Quote ticks that only
  // reorder the same symbols leave the explicitly dated results in place.
  const key = config ? JSON.stringify([source, scope, [...symbols].sort(), config, issue]) : ''
  const [saved, set] = useState(() => fresh(key))
  if (saved.key !== key) set(fresh(key))
  const state = saved.key === key ? saved : fresh(key)
  useLayoutEffect(() => {
    if (!key) return
    function stop() {
      if (!pending.current) return
      pending.current.abort()
      pending.current = null
      set(fresh(key, 'Study stopped while hidden. Run again to refresh.'))
    }
    function hide() {
      if (document.hidden) stop()
    }
    function disconnect() {
      stop()
      edit(null)
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', stop)
    window.addEventListener('aries:disconnect', disconnect)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('aries:disconnect', disconnect)
      pending.current?.abort()
      pending.current = null
    }
  }, [key])
  useLayoutEffect(() => {
    // A lazy tab can suspend the scanner and tear down its effects before it
    // unmounts. If React restores it, never resurrect a canceled busy state.
    if (state.loading && (!expanded || !pending.current)) {
      pending.current?.abort()
      pending.current = null
      set(fresh(key, 'Study stopped when the panel was hidden.'))
    }
  }, [expanded, key, state.loading])
  function cancel() {
    pending.current?.abort()
    pending.current = null
    set(fresh(key, 'Study canceled. Stock filters still apply.'))
  }

  const checked = state.results.length
  const remaining = Math.max(0, total - checked)
  const next = Math.min(studyBatch, remaining)
  async function run(restart = false) {
    if (!config || issue || !expanded || pending.current || document.hidden || (!restart && !next))
      return
    const baseline = restart ? fresh(key) : state
    const ceiling = baseline.ceiling || (source === 'demo' ? asOf : Math.min(asOf, now()))
    const task = new AbortController()
    pending.current = task
    const results = [...baseline.results]
    // Keep the visible order for the first batch. Subsequent sorts can
    // change priority but never duplicate or omit a checked symbol.
    const done = new Set(results.map((r) => r.symbol))
    const batch = symbols.filter((s) => !done.has(s)).slice(0, studyBatch)
    set({ ...baseline, ceiling, loading: true, error: '' })
    try {
      await runStudies(
        source,
        batch,
        config,
        ceiling,
        task.signal,
        historySnapshot,
        (reading) => {
          if (task.signal.aborted) return
          results.push(reading)
          const checked = results.length
          set((old) => (old.key === key ? { ...old, checked } : old))
        },
        pace.current,
      )
      if (!task.signal.aborted)
        set({ ...baseline, ceiling, results, checked: results.length, loading: false, error: '' })
    } catch (error) {
      if (!task.signal.aborted)
        set(fresh(key, error instanceof Error ? error.message : 'Study stopped.'))
    } finally {
      if (pending.current === task) pending.current = null
    }
  }
  const readings = useMemo(() => new Map(state.results.map((r) => [r.symbol, r])), [state.results])
  function restore(next: StudyConfig | null) {
    // Loading the same definition again must also discard its old snapshot
    // and abort an in-progress pass, even if the membership key is identical.
    pending.current?.abort()
    pending.current = null
    set(fresh(''))
    edit(next)
  }
  return {
    ...state,
    config,
    validation,
    issue,
    readings,
    source,
    total,
    next,
    active: config !== null,
    filtered: checked > 0 && !state.all,
    ready: checked === total && !state.loading && !state.all,
    measured: state.results.filter((r) => r.match !== undefined).length,
    matched: state.results.filter((r) => r.match).length,
    add: () => edit(defaultStudy),
    change: (patch: Partial<StudyConfig>) => edit((old) => (old ? { ...old, ...patch } : null)),
    clear: () => restore(null),
    restore,
    showAll: () => set((old) => ({ ...old, all: !old.all })),
    run,
    cancel,
  }
}
