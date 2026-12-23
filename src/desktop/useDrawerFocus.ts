import { useLayoutEffect } from 'react'

// The triggers disappear when the corresponding rail opens. Look up the
// replacement after the close commit. Never steal focus from a nested dialog.
export function useDrawerFocus(drawer: 'watch' | 'ticket' | null) {
  useLayoutEffect(() => {
    if (!drawer) return
    const label = drawer === 'watch' ? 'watchlist' : 'order entry'
    const panel = document.querySelector<HTMLElement>(
      drawer === 'watch' ? '.watch-pane.floating' : '.ticket-wrap.floating',
    )
    if (!panel) return
    const previous = document.activeElement
    const close = panel.querySelector<HTMLElement>('[aria-label="Hide ' + label + '"]')
    const overlay = () => document.querySelector('dialog[open],.flyout,.ct-chart-pop')
    if (!overlay()) close?.focus({ preventScroll: true })
    function tab(event: KeyboardEvent) {
      if (
        !panel ||
        event.defaultPrevented ||
        event.key !== 'Tab' ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        overlay()
      )
        return
      const nodes = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button,input,select,textarea,a[href],[tabindex],[contenteditable="true"]',
        ),
      ).filter(
        (el) =>
          el.tabIndex >= 0 &&
          !el.matches(':disabled') &&
          !el.closest('[inert]') &&
          el.getClientRects().length &&
          getComputedStyle(el).visibility === 'visible',
      )
      const first = nodes[0],
        last = nodes.at(-1)
      if (!first || !last) return
      const active = document.activeElement
      if (!panel.contains(active) || (event.shiftKey ? active === first : active === last)) {
        event.preventDefault()
        ;(event.shiftKey ? last : first).focus()
      }
    }
    document.addEventListener('keydown', tab)
    return () => {
      document.removeEventListener('keydown', tab)
      queueMicrotask(() => {
        if (
          overlay() ||
          document.querySelector('.workarea .floating') ||
          document.activeElement !== document.body
        )
          return
        const target =
          previous instanceof HTMLElement && previous !== document.body && previous.isConnected
            ? previous
            : document.querySelector<HTMLElement>('[aria-label="Show ' + label + '"]')
        target?.focus({ preventScroll: true })
      })
    }
  }, [drawer])
}
