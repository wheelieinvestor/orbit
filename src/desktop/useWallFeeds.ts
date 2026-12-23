import { useEffect, useRef, useState } from 'react'
import { loadWall, refreshPause, type Snapshot } from './wallFeeds.ts'
import { uniqueFeeds, type WallFeed } from './wallModel.ts'

import type { Source } from '../../shared/model.ts'
export function useWallFeeds(feeds: WallFeed[], source: Source) {
  const [history, update] = useState(new Map<string, Snapshot>())
  const [status, note] = useState('')
  const [loading, show] = useState<string[]>([])
  const current = useRef<AbortController | null>(null)
  const scope = uniqueFeeds(feeds)
    .map((f) => f.key)
    .sort()
    .join(',')
  useEffect(() => {
    const stop = () => current.current?.abort()
    const hidden = () => {
      if (document.hidden) stop()
    }
    window.addEventListener('aries:disconnect', stop)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      stop()
      window.removeEventListener('aries:disconnect', stop)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [scope])
  async function load(items: WallFeed[], continuous = false) {
    if (current.current || document.hidden || !items.length) return
    const job = new AbortController()
    current.current = job
    const requested = uniqueFeeds(items)
    show(requested.map((item) => item.key))
    try {
      do {
        note('Loading ' + requested.length + ' histories…')
        await loadWall(
          requested,
          job.signal,
          (key, snapshot, done, total) => {
            update((old) => {
              const active = new Set(feeds.map((f) => f.key))
              const next = new Map([...old].filter(([key]) => active.has(key)))
              next.set(key, snapshot)
              return next
            })
            note('Checked ' + done + ' of ' + total)
          },
          undefined,
          undefined,
          source,
        )
        if (!continuous) {
          note('Snapshot complete')
          break
        }
        note('Refreshing · Next batch in 60 seconds')
        await refreshPause(job.signal)
      } while (!job.signal.aborted)
    } catch (e) {
      note(
        job.signal.aborted
          ? 'Stopped · Check each timestamp'
          : e instanceof Error
            ? e.message
            : 'History unavailable.',
      )
    } finally {
      current.current = null
      show([])
    }
  }
  return { history, status, loading, load, stop: () => current.current?.abort() }
}
