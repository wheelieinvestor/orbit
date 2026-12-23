import { useLayoutEffect, useRef, useState } from 'react'

// Keep the chart in place while it covers the viewport. Reparenting into a
// dialog would discard its canvas, its visible range and the active replay.
// Chart menus in the owner document and native modal dialogs stay above it.
export function useFullChart() {
  const root = useRef<HTMLElement>(null)
  const [full, show] = useState(false)
  useLayoutEffect(() => {
    const pane = root.current
    const owner = pane?.ownerDocument
    const view = owner?.defaultView
    if (!pane || !owner || !view || !full) return
    const prior = owner.activeElement
    const inactive: HTMLElement[] = []
    for (
      let child: Element | null = pane;
      child?.parentElement && child.parentElement !== owner.body;
      child = child.parentElement
    ) {
      for (const sibling of child.parentElement.children) {
        if (sibling === child || !(sibling instanceof view.HTMLElement) || sibling.inert) continue
        inactive.push(sibling)
        sibling.inert = true
      }
    }
    pane.querySelector<HTMLElement>('.ct-screen-trigger')?.focus({ preventScroll: true })
    const marker = String(Date.now()) + '-' + view.performance.now()
    let pushed = false
    try {
      if (view.location.protocol === 'https:' || view.location.protocol === 'http:') {
        view.history.pushState({ ...view.history.state, orbitFullChart: marker }, '')
        pushed = true
      }
    } catch {
      // Some embedded web views disable history. Exit and Escape still work.
    }
    const back = () => {
      pushed = false
      show(false)
    }
    view.addEventListener('popstate', back)
    return () => {
      view.removeEventListener('popstate', back)
      inactive.forEach((el) => (el.inert = false))
      if (prior instanceof view.HTMLElement && prior.isConnected) prior.focus({ preventScroll: true })
      if (pushed && !view.closed && view.history.state?.orbitFullChart === marker) view.history.back()
    }
  }, [full])
  return { root, full, show }
}
