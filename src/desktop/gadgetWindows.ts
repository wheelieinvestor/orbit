import { useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import {
  displayBounds,
  fit,
  measure,
  type Bounds,
  type ChildView,
  type GadgetName,
} from './windowLayout.ts'

export const gadgetSize = { width: 530, height: 645 }

// A detached gadget is still owned by its original panel. Only mounted
// panels can reopen it. The manager never mounts a reader or runs a query.
type Gadget = {
  slot: GadgetName
  popup: ChildView | null
  previous: Bounds | null
  open: () => ChildView | null
}

let mounted: Gadget[] = []
const listeners = new Set<() => void>()
function publish(next: Gadget[]) {
  mounted = next
  for (const listener of listeners) listener()
}
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function useManagedGadgets() {
  return useSyncExternalStore(subscribe, () => mounted)
}

// Some browsers close an initial about:blank page without pagehide and
// immediately zero its dimensions. Keep the last readable outer frame.
export function trackBounds(child: ChildView, record: (bounds: Bounds) => void) {
  function update() {
    const box = measure(child)
    if (box) record(box)
  }
  update()
  child.view.addEventListener('resize', update)
  child.view.addEventListener('blur', update)
  window.addEventListener('focus', update)
  return () => {
    window.removeEventListener('focus', update)
    try {
      child.view.removeEventListener('resize', update)
      child.view.removeEventListener('blur', update)
    } catch {
      // A new document may have navigated to another origin.
    }
  }
}

export function useGadgetRegistration(
  slot: GadgetName | null,
  popup: ChildView | null,
  open: () => ChildView | null,
) {
  const last = useRef<Bounds | null>(null)
  const detach = useRef(open)
  useLayoutEffect(() => {
    detach.current = open
  }, [open])
  useLayoutEffect(() => {
    if (!slot) return
    const stop = popup && trackBounds(popup, (box) => (last.current = box))
    // A popup can close before its first nonzero outer frame. Keep it
    // reopenable at its requested size until the browser supplies a real
    // measurement. Saving a layout still requires live measured bounds.
    if (popup && !last.current) {
      const size = slot === 'Portfolio Digest' ? { width: 920, height: 640 } : gadgetSize
      last.current = fit({ left: 0, top: 0, ...size }, displayBounds(window), true)
    }
    const entry = { slot, popup, previous: last.current, open: () => detach.current() }
    publish([...mounted, entry])
    function clear() {
      stop?.()
      last.current = null
      if (entry.previous) {
        entry.previous = null
        publish([...mounted])
      }
    }
    window.addEventListener('aries:disconnect', clear)
    window.addEventListener('pagehide', clear)
    return () => {
      window.removeEventListener('aries:disconnect', clear)
      window.removeEventListener('pagehide', clear)
      stop?.()
      publish(mounted.filter((item) => item !== entry))
    }
  }, [slot, popup])
}
