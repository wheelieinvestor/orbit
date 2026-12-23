import { useState } from 'react'
import { read, write } from '../lib/store.ts'
import { parseResultColumns, type ResultScheme } from './resultColumns.ts'
import type { ColumnSet } from '../lib/quoteColumns.ts'

export function useResultColumns<T extends string>(scope: string, scheme: ResultScheme<T>) {
  const key = 'scan.columns.' + scope
  const load = () => ({
    key,
    value: read(key, (v) => parseResultColumns(v, scheme)),
    failed: false,
  })
  const [state, set] = useState(load)
  // Files, ratio snapshots and calendars each support different fields.
  // Switch atomically so a narrower catalog cannot overwrite the wider one.
  const active = state.key === key ? state : load()
  if (active !== state) set(active)
  const { columns, saved } = active.value
  function change(value: typeof active.value) {
    const stored = write(key, value)
    set({ key, value, failed: !stored })
  }
  return {
    scheme,
    base: columns ?? scheme.presets[0].columns,
    columns,
    saved,
    scope,
    failed: active.failed,
    apply: (next: T[] | null) => change({ columns: next, saved }),
    save: (next: ColumnSet<T>[]) => change({ columns, saved: next }),
  }
}
