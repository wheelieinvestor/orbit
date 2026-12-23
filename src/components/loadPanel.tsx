import { useSyncExternalStore, type ComponentType } from 'react'

// The main tabs should change immediately, even when the destination is
// still downloading. Only the component type is shared between visits.
// A slow import must never retain the previous desk, its props or its data.
export function loadPanel<P extends object>(name: string, load: () => Promise<ComponentType<P>>) {
  type Result = ComponentType<P> | 'failed'
  let result: Result | undefined
  let started = false
  const listeners = new Set<() => void>()
  const snapshot = () => result

  function finish(loaded: Result) {
    result = loaded
    for (const notify of listeners) notify()
    listeners.clear()
  }
  function subscribe(notify: () => void) {
    if (result) return () => {}
    listeners.add(notify)
    if (!started) {
      started = true
      void load().then(finish, () => finish('failed'))
    }
    return () => {
      listeners.delete(notify)
    }
  }

  return function RequestedPanel(props: P) {
    const View = useSyncExternalStore(subscribe, snapshot)
    // The enclosing Panel contains failures and clears them on navigation.
    if (View === 'failed') throw new Error('Panel unavailable')
    if (View) return <View {...props} />
    return (
      <div className="ws-progress" role="status">
        Opening {name}…
      </div>
    )
  }
}
