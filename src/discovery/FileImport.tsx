import { useEffect, useRef, useState } from 'react'
import { readSnapshot } from './fileScan.ts'
import { sizzleExample } from './sizzle.ts'
import type { Row } from './market.ts'

export function FileImport({ cancel, accept }: { cancel: () => void; accept: (rows: Row[]) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [error, show] = useState('')
  const [busy, working] = useState(false)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  async function load(file: File) {
    if (busy) return
    working(true)
    show('')
    try {
      const rows = await readSnapshot(file)
      if (dialog.current?.open) accept(rows)
    } catch (e) {
      if (dialog.current?.open) show(e instanceof Error ? e.message : 'Could not read this CSV.')
    } finally {
      working(false)
    }
  }
  return (
    <dialog className="dc-dialog" ref={dialog} onCancel={cancel} aria-label="Import CSV snapshot">
      <form onSubmit={(e) => e.preventDefault()}>
        <h3>Scan a local CSV</h3>
        <p>
          Use a static price snapshot in this tab only. It stays in memory on this device. Leaving Scan
          clears the file. It cannot change your watchlists or submit orders.
        </p>
        <p>
          Include <strong>symbol</strong> and <strong>last</strong>. Optional columns include
          previousClose, change %, bid, ask, volume and lastTime (Unix seconds or ISO with time zone).
        </p>
        <details className="sc-sizzle-help">
          <summary>Sizzle Index · import six sessions</summary>
          <p>
            Add calls@YYYY-MM-DD and puts@YYYY-MM-DD for each session. Use volume across every expiration
            for the latest session and the five prior full sessions. Use one optionsAsOf timestamp with a
            time zone for all rows.
          </p>
          <p>
            For the Top 10 defaults include marketCapUSD in dollars and volume in shares. This is a
            static import. Orbit cannot verify the counts or fill in missing sessions.
          </p>
          <a
            href={'data:text/csv;charset=utf-8,' + encodeURIComponent(sizzleExample)}
            download="sizzle-example.csv"
          >
            Download simulated CSV example
          </a>
        </details>
        <p>UTF-8 · 4 MiB max · 10,000 symbols</p>
        <input
          type="file"
          hidden
          accept=".csv,text/csv"
          ref={input}
          aria-label="Local price CSV"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void load(f)
          }}
        />
        {error && <div role="alert">{error}</div>}
        <div>
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button
            className="dc-primary"
            type="button"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? 'Reading…' : 'Choose CSV'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
