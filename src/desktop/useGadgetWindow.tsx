import { useLayoutEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { attachView, viewEnded } from '../components/detached.ts'
import { ViewDocument } from '../components/viewDocument.ts'
import { gadgetSize, useGadgetRegistration } from './gadgetWindows.ts'
import type { GadgetName } from './windowLayout.ts'
import './tapeGadget.css'

export function useGadgetWindow(
  title: GadgetName,
  symbol: string,
  onDock?: () => void,
  slot: GadgetName = title,
) {
  const [popup, link] = useState<ReturnType<typeof attachView>>(null)
  const [blocked, block] = useState(false)
  function detach() {
    if (popup && !viewEnded(popup.page)) return popup
    const next = attachView(`width=${gadgetSize.width},height=${gadgetSize.height}`, (page) => {
      onDock?.()
      link((current) => (current?.page === page ? null : current))
    })
    block(!next)
    if (next) link(next)
    return next
  }
  useGadgetRegistration(slot, popup, detach)
  useLayoutEffect(() => {
    if (!popup) return
    const sync = () => {
      if (!viewEnded(popup.page))
        popup.page.documentElement.dataset.skin = document.documentElement.dataset.skin
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-skin'] })
    window.addEventListener('pagehide', popup.close)
    window.addEventListener('aries:disconnect', popup.close)
    return () => {
      observer.disconnect()
      window.removeEventListener('pagehide', popup.close)
      window.removeEventListener('aries:disconnect', popup.close)
      popup.close()
    }
  }, [popup])
  useLayoutEffect(() => {
    if (popup && !viewEnded(popup.page)) popup.page.title = symbol + ' · ' + title + ' · Orbit'
  }, [symbol, title, popup])

  function place(panel: ReactNode) {
    if (!popup || viewEnded(popup.page)) return panel
    return (
      <>
        <div className="tg-docked">
          <strong>{symbol} · Separate window</strong>
          <button type="button" onClick={() => popup.view.focus()}>
            Focus
          </button>
          <button type="button" onClick={popup.close}>
            Dock {title}
          </button>
        </div>
        {createPortal(
          <ViewDocument.Provider value={popup.page}>{panel}</ViewDocument.Provider>,
          popup.page.body,
        )}
      </>
    )
  }
  return { popup, blocked, detach, place }
}
