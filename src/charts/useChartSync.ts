import { useLayoutEffect, useMemo, useRef, useSyncExternalStore, type RefObject } from 'react'
import type { MouseEventParams } from 'lightweight-charts'
import type { Bar, Source } from '../../shared/model.ts'
import { matchedBar, overlap, type BarClock, type TimeSlice } from './chartSync.ts'
import type { createPlot } from './plot.ts'

type Options = {
  plot: RefObject<ReturnType<typeof createPlot> | null>
  host: RefObject<HTMLDivElement | null>
  source: Source
  group?: string | number
  symbol: string
  bars: Bar[]
  clock: BarClock
  replaying: boolean
  pinned?: boolean
}
type Member = {
  symbol: string
  cross: (event: TimeSlice | null) => void
  range: (event: TimeSlice) => void
}
type Group = {
  flags: number
  listen: Set<() => void>
  members: Set<Member>
  cursor?: Member
  leader?: Member
}

// Only mounted panes from this app instance, including its own React portals.
// No cross-tab messages, device storage, server writes or exported group data.
const groups = new Map<string, Group>()
const cursors = 1,
  ranges = 2
function subscribe(key: string, notify: () => void) {
  if (!key) return () => {}
  let group = groups.get(key)
  if (!group) {
    group = { flags: 0, listen: new Set(), members: new Set() }
    groups.set(key, group)
  }
  group.listen.add(notify)
  return () => {
    group.listen.delete(notify)
    if (!group.listen.size) groups.delete(key)
  }
}
export function useChartSync({
  plot,
  host,
  source,
  group,
  symbol,
  bars,
  clock,
  replaying,
  pinned,
}: Options) {
  const key = group === undefined || pinned ? '' : source + '|' + group
  const listen = useMemo(() => (notify: () => void) => subscribe(key, notify), [key])
  const flags = useSyncExternalStore(listen, () => groups.get(key)?.flags ?? 0)
  const start = useRef<() => void>(() => {})
  const keyboardCursor = useRef<(time: number | null) => void>(() => {})
  const loaded = useRef(bars)
  useLayoutEffect(() => {
    loaded.current = bars
  }, [bars])
  const enabled = !replaying && !!bars.length && !!flags && !!key
  useLayoutEffect(() => {
    const family = groups.get(key),
      view = plot.current,
      el = host.current
    if (!family || !view || !el || !enabled) return
    // The owner removes the plot before this hook on unmount. Never call
    // into a chart instance that has already been disposed.
    const mounted = () => plot.current === view
    const { chart } = view
    const scale = chart.timeScale()
    let synced = false,
      programmatic = false
    const peer: Member = {
      symbol,
      cross(event) {
        if (!mounted()) return
        const chosen = event ? matchedBar(loaded.current, clock, event) : undefined
        programmatic = true
        try {
          // Clear an unmatched previous selection together with its readout.
          // A remote leave should only release the cursor that peer supplied.
          if (event || synced) view.inspectBar(chosen)
          synced = !!chosen
        } finally {
          programmatic = false
        }
      },
      range(event) {
        if (!mounted()) return
        const hit = overlap(loaded.current, clock, event)
        if (!hit || hit.to === hit.from) return
        scale.setVisibleLogicalRange({ from: hit.from - 0.5, to: hit.to + 0.5 })
      },
    }
    family.members.add(peer)
    function sendCursor(at: number | null) {
      if (!family || !family.members.has(peer)) return
      if (at === null && family.cursor !== peer) return
      synced = false
      family.cursor = at === null ? undefined : peer
      for (const target of family.members) {
        if (target !== peer && target.symbol === symbol)
          target.cross(at === null ? null : { from: at, to: at, clock })
      }
    }
    const cursor = (event: MouseEventParams) => {
      if (programmatic || !event.sourceEvent || view.hasInspection() || !(flags & cursors)) return
      sendCursor(typeof event.time === 'number' ? event.time : null)
    }
    let frame = 0,
      until = 0
    function broadcast() {
      frame = 0
      if (!family || family.leader !== peer || !mounted() || performance.now() > until) return
      const visible = scale.getVisibleRange()
      if (!visible || typeof visible.from !== 'number' || typeof visible.to !== 'number') return
      for (const target of family.members) {
        if (target !== peer && target.symbol === symbol)
          target.range({ from: visible.from, to: visible.to, clock })
      }
    }
    const rangeChanged = () => {
      if (family.leader === peer && performance.now() <= until && !frame)
        frame = requestAnimationFrame(broadcast)
    }
    const begin = () => {
      if (!(flags & ranges)) return
      family.leader = peer
      until = performance.now() + 650
    }
    const manual = () => {
      begin()
      rangeChanged()
    }
    const move = (event: PointerEvent) => {
      if (event.buttons) begin()
    }
    const leave = () => {
      if (!programmatic && !view.hasInspection()) sendCursor(null)
    }
    if (flags & cursors) {
      keyboardCursor.current = sendCursor
      chart.subscribeCrosshairMove(cursor)
      el.addEventListener('pointerleave', leave)
    }
    if (flags & ranges) {
      start.current = manual
      scale.subscribeVisibleLogicalRangeChange(rangeChanged)
      el.addEventListener('pointerdown', begin, true)
      el.addEventListener('pointermove', move, true)
      el.addEventListener('wheel', begin, { capture: true, passive: true })
      el.addEventListener('touchmove', begin, { capture: true, passive: true })
    }
    return () => {
      cancelAnimationFrame(frame)
      if (family.leader === peer) family.leader = undefined
      sendCursor(null)
      if (synced && mounted()) peer.cross(null)
      family.members.delete(peer)
      if (mounted()) {
        if (flags & cursors) chart.unsubscribeCrosshairMove(cursor)
        if (flags & ranges) scale.unsubscribeVisibleLogicalRangeChange(rangeChanged)
      }
      el.removeEventListener('pointerdown', begin, true)
      el.removeEventListener('pointermove', move, true)
      el.removeEventListener('wheel', begin, true)
      el.removeEventListener('touchmove', begin, true)
      el.removeEventListener('pointerleave', leave)
      start.current = () => {}
      keyboardCursor.current = () => {}
    }
  }, [key, enabled, flags, clock, host, plot, symbol])
  function toggle(flag: number) {
    const family = groups.get(key)
    if (!family || replaying) return
    family.flags ^= flag
    family.listen.forEach((notify) => notify())
  }
  return {
    available: !!key && !replaying,
    cursor: !!(flags & cursors),
    range: !!(flags & ranges),
    toggleCursor: () => toggle(cursors),
    toggleRange: () => toggle(ranges),
    publish: () => start.current(),
    publishCursor: (time: number | null) => keyboardCursor.current(time),
  }
}
export type ChartSync = ReturnType<typeof useChartSync>
