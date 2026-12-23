import { useEffect, useRef, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import type { Workspace } from '../lib/store.ts'
import { watchLabel } from '../lib/watchlists.ts'
import type { Source } from '../../shared/model.ts'
import { record } from '../transfers/catalog.ts'
import { exportPortable, readPortable, type PortableWorkspace } from './workspacePortable.ts'
import './workspaceFiles.css'

export function WorkspaceFiles({
  w,
  apply,
  source,
}: {
  w: Workspace
  apply: (p: Partial<Workspace>) => void
  source: Source
}) {
  const [preview, set] = useState<PortableWorkspace | null>(null)
  const [error, fail] = useState('')
  const [message, notify] = useState('')
  const [loading, read] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const review = useRef<HTMLHeadingElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (preview) review.current?.focus()
  }, [preview])
  function download() {
    fail('')
    notify('')
    try {
      const text = exportPortable(w)
      const file = new Blob([text], { type: 'application/json' })
      const url = URL.createObjectURL(file)
      try {
        const link = document.createElement('a')
        link.href = url
        link.download = 'orbit-workspace-v1.json'
        document.body.append(link)
        try {
          link.click()
          record(source, 'Exported', text)
        } finally {
          link.remove()
        }
      } finally {
        window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      }
    } catch {
      fail('Unable to export this workspace. Check list names and browser download settings.')
    }
  }
  async function load(file: File) {
    if (loading) return
    read(true)
    fail('')
    notify('')
    set(null)
    try {
      set(await readPortable(file))
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Unable to read this workspace.')
    } finally {
      read(false)
    }
  }
  function end() {
    set(null)
    button.current?.focus()
  }
  return (
    <section className="workspace-files" aria-label="Workspace transfer">
      <h3>Workspace file</h3>
      <p>
        Move your current layout, colors and watchlists between devices. The JSON includes list names and
        symbols. Account data, credentials, trades and notes stay out.
      </p>
      <div>
        <button type="button" className="subtle" onClick={download}>
          <Download size={14} />
          Export JSON
        </button>
        <button
          ref={button}
          type="button"
          className="subtle"
          disabled={loading}
          onClick={() => input.current?.click()}
        >
          <Upload size={14} />
          {loading ? 'Reading…' : 'Import JSON'}
        </button>
        <input
          type="file"
          ref={input}
          hidden
          accept=".json,application/json"
          aria-label="Workspace JSON file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void load(file)
          }}
        />
      </div>
      {error && (
        <p className="wf-error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {preview && (
        <section className="wf-preview" aria-label="Workspace import preview">
          <h3 tabIndex={-1} ref={review}>
            Review before replacing
          </h3>
          <p>
            This replaces the layout and all {w.watchlists.length} current watchlists. Export first to
            keep a copy. Connected workspaces may request prices for imported symbols.
          </p>
          <dl>
            <dt>Layout</dt>
            <dd>
              {preview.layout} · {preview.classic ? 'Classic desktop' : 'Modern'} ·{' '}
              {preview.dense ? 'Compact' : 'Standard'}
            </dd>
            <dt>Panels</dt>
            <dd>
              {[
                preview.sidebar ? 'Watchlist' : null,
                preview.bottom ? 'Bottom panel' : null,
                preview.ticket ? (preview.ladder ? 'Ladder' : 'Ticket') : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Charts only'}
            </dd>
            <dt>Columns</dt>
            <dd>{preview.columns.map((c) => watchLabel(c, false)).join(' · ')}</dd>
            <dt>Benchmark</dt>
            <dd>{preview.benchmark}</dd>
            <dt>Active list</dt>
            <dd>{preview.activeList}</dd>
          </dl>
          <details>
            <summary>Chart panes and sizing</summary>
            <p>
              Sidebar {Math.round(preview.sideWidth)} px · Split {Math.round(preview.sizes.x)}% ×{' '}
              {Math.round(preview.sizes.y)}%
            </p>
            <p>
              Watchlist {preview.docks.watchSide} · Ticket{' '}
              {preview.docks.ticketWidth ? preview.docks.ticketWidth + ' px' : 'auto'} · Toolbar spacing{' '}
              {preview.docks.density} · Benchmarks {preview.docks.ribbon}
            </p>
            {preview.panes.map((p, i) => (
              <p key={i}>
                {i + 1} · {p.pinned ?? 'Link ' + (p.group + 1)} · {p.interval} · {p.session}
              </p>
            ))}
          </details>
          <strong>{preview.watchlists.length} incoming watchlists</strong>
          {preview.watchlists.map((l) => (
            <details key={l.name}>
              <summary>
                {l.name} ({l.symbols.length})
              </summary>
              <p>{l.symbols.join(', ') || 'Empty list'}</p>
            </details>
          ))}
          <div>
            <button className="subtle" type="button" onClick={end}>
              Cancel import
            </button>
            <button
              className="action"
              type="button"
              onClick={() => {
                apply(preview)
                record(source, 'Imported', { kind: 'Workspace', data: preview })
                notify('Layout and watchlists applied.')
                end()
              }}
            >
              Apply workspace
            </button>
          </div>
        </section>
      )}
    </section>
  )
}
