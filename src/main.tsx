import { siteName } from './lib/edition.ts'
import { createRoot } from 'react-dom/client'
import { Component, StrictMode, Suspense, lazy, type ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { client } from './lib/data.ts'
import './styles.css'
import './classic.css'
import './phone.css'

const App = lazy(async () => ({ default: (await import('./App.tsx')).App }))
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <main className="fatal">
        <h1>{siteName} couldn’t load the workspace</h1>
        <p>Reload to reopen your workspace. Unsaved changes may be lost.</p>
        <button className="action" onClick={() => location.reload()}>
          Try again
        </button>
      </main>
    ) : (
      this.props.children
    )
  }
}
function Opening() {
  return (
    <main className="orbit-boot" aria-label={'Starting ' + siteName}>
      <div>
        <img src="/orbit.svg" width="44" height="44" alt="" />
        <strong role="status">Opening {siteName}…</strong>
        <form method="get">
          <p>If the page is still loading, check your connection and try again.</p>
          <button type="submit">Reload {siteName}</button>
        </form>
      </div>
    </main>
  )
}

// A missing base stylesheet leaves the dense desk unusable. Keep the
// self-contained startup UI intact in that case, before any desk reads.
function start() {
  if (!getComputedStyle(document.documentElement).getPropertyValue('--orbit-shell-loaded').trim()) {
    // WebKit can execute the module and fire DOMContentLoaded before a
    // subsequent link has applied the shell CSS. Load waits for that link.
    if (document.readyState !== 'complete') window.addEventListener('load', start, { once: true })
    return
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Boundary>
        <QueryClientProvider client={client}>
          <Suspense fallback={<Opening />}>
            <App />
          </Suspense>
        </QueryClientProvider>
      </Boundary>
    </StrictMode>,
  )
}
if (document.readyState === 'loading')
  document.addEventListener('DOMContentLoaded', start, { once: true })
else start()
