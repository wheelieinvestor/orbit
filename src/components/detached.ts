import mono from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2?url'
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?url'

// The desk loads immutable, first-party assets once. An about:blank pop-up
// shouldn't have to resolve a relative URL or initiate authenticated requests.
const styles = new Map<string, Promise<string>>()
const fonts = new Map<string, Promise<ArrayBuffer>>()
async function asset(url: string) {
  const reply = await fetch(url, {
    cache: 'force-cache',
    credentials: 'omit',
    mode: 'same-origin',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  })
  if (!reply.ok) throw Error('Asset unavailable')
  return reply
}
function stylesheet(url: string) {
  const cached = styles.get(url)
  if (cached) return cached
  const response = asset(url).then(async (reply) => {
    if (!reply.headers.get('Content-Type')?.toLowerCase().startsWith('text/css'))
      throw Error('Invalid stylesheet')
    // Font families are registered using the matching compiled font bytes.
    return (await reply.text()).replace(/@font-face\s*\{[^}]*\}/gi, '')
  })
  styles.set(url, response)
  void response.catch(() => styles.delete(url))
  return response
}
function typeface(page: Document, url: string, family: string, weight: string) {
  let bytes = fonts.get(url)
  if (!bytes) {
    bytes = asset(url).then((r) => r.arrayBuffer())
    fonts.set(url, bytes)
    void bytes.catch(() => fonts.delete(url))
  }
  void bytes
    .then(async (data) => {
      const face = new FontFace(family, data, { weight, display: 'swap' })
      await face.load()
      if (page.defaultView && !page.defaultView.closed) page.fonts.add(face)
    })
    .catch(() => {
      /* System fallbacks remain available when an asset is offline. */
    })
}

// Only mirror stylesheets, excluding scripts, app state, and arbitrary links.
// Hydrate an immediate CSSOM copy from the original CSS bytes. In particular,
// serialized CSSOM can drop shorthand declarations containing var().
export function syncWindowStyles(page: Document) {
  type Copy = { node: HTMLStyleElement; href?: string; fallback?: HTMLLinkElement }
  const copies = new Map<Element, Copy>()
  typeface(page, inter, 'Inter Variable', '100 900')
  typeface(page, mono, 'IBM Plex Mono', '400')
  const base = page.createElement('style')
  base.textContent = ':root{font:13px/1.4 var(--font,system-ui);color-scheme:dark;background:#191919}'
  page.head.append(base)
  const reflect = () => {
    const active = new Set<Element>()
    for (const style of document.head.querySelectorAll('style,link[rel="stylesheet"]')) {
      const href = style instanceof HTMLLinkElement ? style.href : undefined
      if (href) {
        const url = new URL(href)
        if (
          url.origin !== location.origin ||
          !/^\/assets\/[A-Za-z0-9_.$-]+\.css$/.test(url.pathname) ||
          url.search ||
          url.hash
        )
          continue
      }
      active.add(style)
      const old = copies.get(style)
      if (old && old.href === href) {
        if (!href && old.node.textContent !== style.textContent) old.node.textContent = style.textContent
        continue
      }
      const node = page.createElement('style')
      if (old) {
        old.fallback?.remove()
        old.node.replaceWith(node)
      } else page.head.append(node)
      copies.set(style, { node, href })
      if (!href || !(style instanceof HTMLLinkElement)) {
        node.textContent = style.textContent
        continue
      }
      try {
        if (style.sheet)
          node.textContent = Array.from(style.sheet.cssRules, (rule) =>
            rule instanceof CSSFontFaceRule ? '' : rule.cssText,
          ).join('\n')
      } catch {
        /* A non-readable CSSOM still has its original stylesheet below. */
      }
      void stylesheet(href)
        .then((css) => {
          if (copies.get(style)?.node === node) node.textContent = css
        })
        .catch(() => {
          const copy = copies.get(style)
          if (copy?.node !== node || node.textContent || !node.isConnected) return
          const fallback = page.createElement('link')
          fallback.rel = 'stylesheet'
          fallback.href = href
          copy.fallback = fallback
          node.after(fallback)
        })
    }
    for (const [style, copy] of copies) {
      if (active.has(style)) continue
      copy.fallback?.remove()
      copy.node.remove()
      copies.delete(style)
    }
  }
  reflect()
  const observer = new MutationObserver(reflect)
  observer.observe(document.head, {
    childList: true,
    subtree: true,
    characterData: true,
    attributeFilter: ['href', 'rel'],
  })
  return () => {
    observer.disconnect()
    copies.clear()
  }
}

// Initial about:blank windows may close without pagehide. A navigation also
// revokes a portal even when its WindowProxy outlives the desk document.
// A page that has detached is finished even if its browser window still
// looks open during the handoff back to the main desk.
const detachedPages = new WeakSet<Document>()
export function viewEnded(page: Document) {
  if (detachedPages.has(page)) return true
  try {
    const view = page.defaultView
    return !view || view.closed || view.document !== page
  } catch {
    return true
  }
}
export function attachView(size: string, detached: (page: Document) => void) {
  let view: Window | null = null
  try {
    view = window.open('about:blank', '_blank', 'popup,' + size)
    if (!view || view.closed || view === window) return null
    view.opener = null
    const page = view.document
    page.documentElement.lang = 'en'
    page.documentElement.dataset.skin = document.documentElement.dataset.skin
    const stop = syncWindowStyles(page)
    // Some browsers omit pagehide when closing an initial about:blank tab.
    const probe = window.setInterval(() => {
      if (viewEnded(page)) detach()
    }, 1200)
    let done = false
    function detach() {
      if (done) return
      done = true
      detachedPages.add(page)
      window.clearInterval(probe)
      stop()
      page.dispatchEvent(new Event('orbit:detached'))
      detached(page)
    }
    view.addEventListener('pagehide', detach, { once: true })
    function close() {
      detach()
      if (!view?.closed) view?.close()
    }
    return { view, page, close, detach }
  } catch {
    if (view && view !== window) view.close()
    return null
  }
}
