import { useMemo, useState, useSyncExternalStore } from 'react'
import { deviceStorage, ephemeral } from '../lib/deviceStorage.ts'
import {
  drawingSetKey,
  readDrawingSets,
  remember,
  maxDrawingSets,
  type DrawingHistory,
} from './drawingSets.ts'
import { readDrawings, type Drawing } from './settings.ts'
import { setName } from './chartSets.ts'
import type { Source } from '../../shared/model.ts'

// All panes, including pop-outs rendered by this owner, share a document.
// Browser storage events cover other demo tabs. Connected desks keep everything
// in the existing in-memory deviceStorage and never subscribe to storage.
const changed = new EventTarget()
function parse(text: string) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}
function value(key: string) {
  try {
    return deviceStorage().getItem(key) ?? ''
  } catch {
    return ''
  }
}

function useStored(key: string) {
  const [fallback, setFallback] = useState<Record<string, string>>({})
  const subscribe = useMemo(
    () => (notify: () => void) => {
      const other = (event: StorageEvent) => {
        if (event.key === null || event.key === key) notify()
      }
      changed.addEventListener(key, notify)
      if (!ephemeral) window.addEventListener('storage', other)
      return () => {
        changed.removeEventListener(key, notify)
        if (!ephemeral) window.removeEventListener('storage', other)
      }
    },
    [key],
  )
  const text = useSyncExternalStore(subscribe, () => fallback[key] ?? value(key))
  function save(next: string) {
    try {
      deviceStorage().setItem(key, next)
      if (fallback[key] !== undefined)
        setFallback((old) => {
          const copy = { ...old }
          delete copy[key]
          return copy
        })
      changed.dispatchEvent(new Event(key))
    } catch {
      setFallback((old) => ({ ...old, [key]: next }))
    }
  }
  return { text, save, failed: fallback[key] !== undefined }
}

export function useDrawings(source: Source, defaultKey: string, symbol: string, replay: boolean) {
  const local = useStored(defaultKey)
  const selected = useStored(defaultKey + ':selected:' + source)
  const shared = useStored(drawingSetKey(source, symbol))
  const sets = useMemo(() => readDrawingSets(parse(shared.text)), [shared.text])
  const mine = useMemo(() => readDrawings(parse(local.text)), [local.text])
  const current = sets.find((x) => x.id === selected.text)
  const marks = useMemo(() => (replay ? [] : (current?.marks ?? mine)), [replay, current, mine])
  // A stale undo or in-progress edit must never overwrite another pane's work.
  const scope = defaultKey + '|' + (current?.id ?? '') + '|' + replay
  const revision = useMemo(() => scope + '|' + JSON.stringify(marks), [scope, marks])
  const [last, setLast] = useState<{ revision: string; history: DrawingHistory }>()
  const history = last?.revision === revision ? last.history : { current: marks, back: [], ahead: [] }
  const write = (items: typeof sets) => shared.save(JSON.stringify(items))
  function select(id: string) {
    selected.save(id)
    setLast(undefined)
  }
  function save(name: string, mode: 'copy' | 'rename' | 'empty' | 'import', incoming?: Drawing[]) {
    const normalized = setName(name)
    if (
      !normalized ||
      normalized.toLowerCase() === 'default' ||
      sets.some(
        (x) => x.name.toLowerCase() === normalized.toLowerCase() && (mode !== 'rename' || x !== current),
      )
    )
      return false
    if (mode === 'rename') {
      if (!current) return false
      write(sets.map((x) => (x === current ? { ...x, name: normalized } : x)))
    } else {
      if (sets.length >= maxDrawingSets) return false
      const id = crypto.randomUUID()
      const imported = mode === 'import' ? readDrawings(incoming) : []
      if (mode === 'import' && (replay || !imported.length || imported.length !== incoming?.length))
        return false
      write([...sets, { id, name: normalized, marks: mode === 'copy' ? marks : imported }])
      select(id)
    }
    return true
  }
  function remove() {
    if (!current) return
    write(sets.filter((x) => x !== current))
    select('')
  }
  function update(next: Drawing[] | 'undo' | 'redo') {
    if (replay) return
    const updated = remember(history, next)
    if (updated === history) return
    const text = JSON.stringify(updated.current)
    if (current) write(sets.map((x) => (x === current ? { ...x, marks: updated.current } : x)))
    else local.save(text)
    setLast({ revision: scope + '|' + text, history: updated })
  }
  function identify(index: number) {
    const item = marks[index]
    if (replay || !item || item.hidden) return
    if (item.drawingId) return item.drawingId
    // Bind the active watcher to an identity, never an array position. Keep
    // drawings from earlier versions readable without rewriting on open.
    const drawingId = crypto.randomUUID()
    const next = readDrawings(marks.map((mark, i) => (i === index ? { ...mark, drawingId } : mark)))
    if (next[index]?.drawingId !== drawingId) return
    const text = JSON.stringify(next)
    if (current) write(sets.map((x) => (x === current ? { ...x, marks: next } : x)))
    else local.save(text)
    setLast({ revision: scope + '|' + text, history: { ...history, current: next } })
    return drawingId
  }
  return {
    marks,
    revision,
    sets,
    current,
    select,
    save,
    remove,
    update,
    identify,
    failed: local.failed || selected.failed || shared.failed,
    canUndo: !!history.back.length,
    canRedo: !!history.ahead.length,
  }
}

export type DrawingBook = ReturnType<typeof useDrawings>
