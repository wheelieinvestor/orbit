import { useEffect, useRef, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  FileInput,
  List,
  ScanSearch,
  PanelsTopLeft,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import type { Source } from '../../shared/model.ts'
import { exportPortable } from '../components/workspacePortable.ts'
import { applyDisplay, exportDisplay } from '../desktop/displayFile.ts'
import { Review } from '../desktop/DisplayFiles.tsx'
import type { Workspace } from '../lib/store.ts'
import { validateList } from '../lib/watchlists.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import { addScan, scanLibrary, listRefs, remapScan, conflictFor } from './scans.ts'
import { ScanReview } from './ScanReview.tsx'
import {
  encode,
  historyFor,
  invalidName,
  maxBytes,
  maxHistory,
  parseItem,
  record,
  saveHistory,
  subscribe,
  summary,
  type Direction,
  type Item,
  type Receipt,
} from './catalog.ts'
import './items.css'

interface Props {
  source: Source
  workspace: Workspace
  onImport: (p: Partial<Workspace>) => void
  onSaveList: (name: string, symbols: string[]) => boolean
  onDisplay: () => void
}
const modes = ['Workspace', 'Chart settings', 'Watchlist', 'Saved scan'] as const
const icons = {
  Watchlist: List,
  Workspace: PanelsTopLeft,
  'Chart settings': SlidersHorizontal,
  'Saved scan': ScanSearch,
}
const filenames = {
  Workspace: 'orbit-workspace-v1.json',
  'Chart settings': 'orbit-chart-settings.json',
  Watchlist: 'orbit-watchlist-v1.json',
  'Saved scan': 'orbit-scan-v1.json',
}
function localDay(at: number) {
  const d = new Date(at)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
function describe(item: Item) {
  if (item.kind === 'Saved scan') return <ScanReview scan={item.data} />
  if (item.kind === 'Chart settings') return <Review file={item.data} />
  if (item.kind === 'Watchlist')
    return (
      <>
        <p>List name and ticker symbols only. Import adds a new list and selects it.</p>
        <div className="transfer-tickers">
          {item.data.symbols.map((s) => (
            <b key={s}>{s}</b>
          ))}
        </div>
      </>
    )
  const w = item.data
  return (
    <>
      <p>
        Includes watchlist names, symbols and pinned charts. Account information, orders, credentials and
        notes stay on this desk.
      </p>
      <dl>
        <dt>Layout</dt>
        <dd>
          {w.layout} · {w.classic ? 'Classic' : 'Modern'} · {w.dense ? 'Compact' : 'Standard'}
        </dd>
        <dt>Panels</dt>
        <dd>
          {[
            w.sidebar && 'Watchlist',
            w.ticket && (w.ladder ? 'Ladder' : 'Order entry'),
            w.bottom && 'Bottom panel',
          ]
            .filter(Boolean)
            .join(' · ') || 'Charts only'}
        </dd>
        <dt>Columns</dt>
        <dd>{w.columns.join(' · ')}</dd>
        <dt>Benchmark</dt>
        <dd>{w.benchmark}</dd>
        <dt>Active list</dt>
        <dd>{w.activeList}</dd>
      </dl>
      <details>
        <summary>Chart slots and links</summary>
        {w.panes.map((p, i) => (
          <p key={i}>
            {i + 1} · {p.pinned ?? 'Link ' + (p.group + 1)} · {p.interval} · {p.session}
          </p>
        ))}
      </details>
      {w.watchlists.map((l) => (
        <details key={l.name}>
          <summary>
            {l.name} · {l.symbols.length}
          </summary>
          <p>{l.symbols.join(', ') || 'Empty list'}</p>
        </details>
      ))}
    </>
  )
}
export default function SharedItems({ source, workspace: w, onImport, onSaveList, onDisplay }: Props) {
  const [history, refresh] = useState(() => historyFor(source))
  const [filter, choose] = useState('')
  const [direction, scope] = useState('')
  const [date, day] = useState('')
  const [selected, pick] = useState(w.activeList)
  const [library, updateLibrary] = useState(() => scanLibrary(source))
  const [selectedScan, pickScan] = useState(0)
  const [refs, bind] = useState(new Map<string, string>())
  const [preview, show] = useState<{ item: Item; mode: 'archive' | 'download' | 'import' } | null>(null)
  const [rename, name] = useState('')
  const [status, say] = useState('')
  const [error, fail] = useState('')
  const [busy, reading] = useState(false)
  const [clearing, clear] = useState(false)
  const request = useRef(0)
  const review = useRef<HTMLHeadingElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  useEffect(() => subscribe(() => refresh(historyFor(source))), [source])
  useEffect(
    () => () => {
      request.current++
    },
    [],
  )
  useEffect(() => {
    if (preview) {
      review.current?.focus({ preventScroll: true })
      review.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [preview])
  const list =
    w.watchlists.find((l) => l.name === selected) ??
    w.watchlists.find((l) => l.name === w.activeList) ??
    w.watchlists[0]
  const chosen = library.scans[selectedScan]
  function reset() {
    request.current++
    show(null)
    reading(false)
    fail('')
    say('')
    clear(false)
  }
  function open(item: Item, mode: 'archive' | 'download' | 'import') {
    reset()
    name(item.kind === 'Watchlist' || item.kind === 'Saved scan' ? item.data.name : '')
    bind(new Map())
    show({ item, mode })
  }
  function prepare(kind: Item['kind'], button: HTMLButtonElement) {
    reset()
    trigger.current = button
    try {
      const text =
        kind === 'Workspace'
          ? exportPortable(w)
          : kind === 'Chart settings'
            ? exportDisplay(source)
            : kind === 'Saved scan'
              ? encode({ kind, data: chosen })
              : encode({ kind: 'Watchlist', data: list })
      open(parseItem(text), 'download')
    } catch {
      if (kind === 'Saved scan')
        return fail('Check the selected scan and the names and filters in the search.')
      fail(
        'Check the selected list, its name and your browser storage. Empty lists cannot be shared on their own.',
      )
    }
  }
  async function read(file: File) {
    reset()
    const id = request.current
    if (!file.size || file.size > maxBytes) return fail('Choose a nonempty JSON file up to 64 KiB.')
    reading(true)
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (request.current === id) open(parseItem(text), 'import')
    } catch {
      if (request.current === id)
        fail(
          'Choose a valid Orbit workspace, chart settings, watchlist or saved scan file. Nothing was applied.',
        )
    } finally {
      if (request.current === id) reading(false)
    }
  }
  function done(action: Direction, item: Item, copy: string) {
    const ok = record(source, action, item)
    reset()
    say(copy + (ok ? '' : ' Transfer history could not be saved.'))
    trigger.current?.focus()
  }
  function download(item: Item) {
    try {
      const text = encode(item)
      parseItem(text)
      const link = document.createElement('a')
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      try {
        link.href = url
        link.download = filenames[item.kind]
        document.body.append(link)
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 30000)
      }
      done('Exported', item, 'Download prepared.')
    } catch {
      fail('Could not download this file. Check browser download settings.')
    }
  }
  const item = preview?.item
  const scan =
    item?.kind === 'Saved scan' && preview?.mode !== 'download'
      ? remapScan(item.data, rename.trim(), refs)
      : null
  const required = item?.kind === 'Saved scan' && scan ? listRefs(item.data) : []
  const conflict = scan
    ? library.errors.includes(scan.tool)
      ? 'Cannot read saved searches for ' + scan.tool + '.'
      : listRefs(scan).length !== required.length
        ? 'Choose distinct watchlists to preserve the scan.'
        : conflictFor(scan, w.watchlists, library.scans, library.manual)
    : item?.kind === 'Watchlist' && preview?.mode !== 'download'
      ? invalidName(rename.trim())
        ? 'Enter a valid list name.'
        : validateList(rename, w.watchlists, item.data.symbols)
      : ''
  function apply(item: Item) {
    if (conflict || preview?.mode === 'download') return
    if (item.kind === 'Saved scan') {
      if (!scan) return
      const result = addScan(source, scan, w.watchlists)
      const latest = scanLibrary(source)
      updateLibrary(latest)
      if (result) return fail(result)
      pickScan(
        Math.max(
          0,
          latest.scans.findIndex((s) => s.tool === scan.tool && s.name === scan.name),
        ),
      )
      done(
        'Imported',
        { kind: item.kind, data: scan },
        'Search added to Scan → ' + scan.tool + '. Load ' + scan.name + ' to use it.',
      )
    } else if (item.kind === 'Watchlist') {
      if (!onSaveList(rename.trim(), item.data.symbols)) return fail('Choose another list name.')
      done(
        'Imported',
        { kind: 'Watchlist', data: { name: rename.trim(), symbols: item.data.symbols } },
        'Watchlist added.',
      )
      pick(rename.trim())
    } else if (item.kind === 'Workspace') {
      onImport(item.data)
      pick(item.data.activeList)
      done('Imported', item, 'Layout and watchlists applied.')
    } else {
      try {
        applyDisplay(item.data, source)
      } catch {
        return fail('Unable to apply chart settings. Check browser storage.')
      }
      done('Imported', item, 'Chart settings applied.')
      onDisplay()
    }
  }
  function forget(remove?: Receipt) {
    if (!saveHistory(source, remove ? history.filter((row) => row.id !== remove.id) : []))
      return fail('Could not remove history. Check browser storage.')
    reset()
    say(remove ? 'Transfer removed.' : 'Transfer history cleared.')
  }
  const rows = history.filter(
    (r) =>
      (!filter || r.item.kind === filter) &&
      (!direction || direction === r.action) &&
      (!date || localDay(r.at) === date),
  )
  return (
    <section className="tw-page transfers" aria-label="Shared Items">
      <div className="transfer-head">
        <div>
          <h2>Shared Items</h2>
          <span>Exchange files directly. Orbit never publishes a link or uploads the file.</span>
        </div>
        <button
          type="button"
          onClick={(e) => {
            trigger.current = e.currentTarget
            input.current?.click()
          }}
        >
          <FileInput size={15} />
          {busy ? 'Reading…' : 'Open file'}
        </button>
        <input
          hidden
          type="file"
          aria-label="Orbit JSON file"
          accept=".json,application/json"
          ref={input}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void read(file)
          }}
        />
      </div>
      <div className="transfer-body">
        <aside aria-label="Export from this desk">
          <h3>Export from this desk</h3>
          {modes.map((kind) => {
            const Icon = icons[kind]
            return (
              <div className="transfer-source" key={kind}>
                <button
                  disabled={
                    (kind === 'Watchlist' && !list.symbols.length) || (kind === 'Saved scan' && !chosen)
                  }
                  onClick={(e) => prepare(kind, e.currentTarget)}
                >
                  <Icon size={16} />
                  {kind}
                  <ArrowDownToLine size={14} />
                </button>
                {kind === 'Saved scan' ? (
                  <>
                    {library.scans.length ? (
                      <select
                        aria-label="Saved scan to share"
                        value={selectedScan}
                        onChange={(e) => {
                          pickScan(Number(e.target.value))
                          reset()
                        }}
                      >
                        {library.scans.map((s, i) => (
                          <option key={i} value={i}>
                            {s.tool} · {s.name}
                          </option>
                        ))}
                      </select>
                    ) : !library.manual.length ? (
                      <p>Save a stock, option or spread search in Scan.</p>
                    ) : null}
                    {!!library.manual.length && (
                      <p>Manual study scans stay local and cannot be shared.</p>
                    )}
                    {!!library.errors.length && (
                      <p className="transfer-warn">
                        Unavailable saved searches in {library.errors.join(', ')}.
                      </p>
                    )}
                  </>
                ) : kind === 'Watchlist' ? (
                  <>
                    <select
                      aria-label="Watchlist to share"
                      value={list.name}
                      onChange={(e) => {
                        pick(e.target.value)
                        reset()
                      }}
                    >
                      {w.watchlists.map((l) => (
                        <option key={l.name} value={l.name}>
                          {l.name} · {l.symbols.length}
                        </option>
                      ))}
                    </select>
                    {!list.symbols.length && <p>Select a nonempty list.</p>}
                  </>
                ) : (
                  <span>
                    {kind === 'Workspace'
                      ? 'Layout, chart links and all watchlists'
                      : 'Chart appearance and studies only'}
                  </span>
                )}
              </div>
            )
          })}
          <p>
            Review files before sharing. List names and symbols can reveal interests. Files leave this
            desk only when you download them.
          </p>
        </aside>
        <div className="transfer-main">
          {status && (
            <div className="transfer-status" role="status">
              {status}
            </div>
          )}
          {error && (
            <div className="transfer-error" role="alert">
              {error}
            </div>
          )}
          {preview && item && (
            <section className="transfer-preview" aria-label="Review file">
              <h3 tabIndex={-1} ref={review}>
                Review {item.kind.toLowerCase()} · {summary(item)}
              </h3>
              <div>
                {describe(item)}
                {preview.mode !== 'download' && (
                  <>
                    {item.kind === 'Workspace' && (
                      <p className="transfer-warn">
                        Applying replaces the current layout and all {w.watchlists.length} watchlists.
                        Export first to keep a copy.
                      </p>
                    )}
                    {scan && (
                      <>
                        <label className="transfer-bind">
                          New search name
                          <input value={rename} onChange={(e) => name(e.target.value)} maxLength={36} />
                        </label>
                        {required.map((ref) => (
                          <label className="transfer-bind" key={ref}>
                            Local watchlist for {ref}
                            <select
                              value={
                                refs.get(ref) ??
                                (w.watchlists.some((l) => l.name === ref && l.symbols.length) ? ref : '')
                              }
                              onChange={(e) => bind(new Map(refs).set(ref, e.target.value))}
                            >
                              <option value="" disabled>
                                Choose a watchlist
                              </option>
                              {w.watchlists.map((l) => (
                                <option key={l.name} value={l.name} disabled={!l.symbols.length}>
                                  {l.name} · {l.symbols.length}
                                </option>
                              ))}
                            </select>
                          </label>
                        ))}
                      </>
                    )}
                    {item.kind === 'Watchlist' && (
                      <label>
                        New list name{' '}
                        <input value={rename} onChange={(e) => name(e.target.value)} maxLength={36} />
                      </label>
                    )}
                    {conflict && <p className="transfer-warn">{conflict}</p>}
                    {source !== 'demo' && (item.kind === 'Watchlist' || item.kind === 'Workspace') && (
                      <p>Applying may request prices for these symbols from your provider.</p>
                    )}
                  </>
                )}
                <div className="transfer-actions">
                  <button
                    onClick={() => {
                      reset()
                      trigger.current?.focus()
                    }}
                  >
                    Cancel
                  </button>
                  {preview.mode !== 'import' && (
                    <button onClick={() => download(item)}>
                      <ArrowDownToLine size={14} />
                      Download JSON
                    </button>
                  )}
                  {preview.mode !== 'download' && (
                    <button disabled={!!conflict} onClick={() => apply(item)}>
                      <ArrowUpFromLine size={14} />
                      {item.kind === 'Saved scan'
                        ? 'Add saved scan'
                        : item.kind === 'Watchlist'
                          ? 'Add watchlist'
                          : item.kind === 'Workspace'
                            ? 'Replace workspace'
                            : 'Apply chart settings'}
                    </button>
                  )}
                </div>
              </div>
            </section>
          )}
          <h3>
            Transfer history{' '}
            <span>
              {rows.length} of {history.length}
            </span>
          </h3>
          <div className="transfer-filters">
            <select aria-label="File type" value={filter} onChange={(e) => choose(e.target.value)}>
              <option value="">All types</option>
              {modes.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
            <select aria-label="Direction" value={direction} onChange={(e) => scope(e.target.value)}>
              <option value="">Both directions</option>
              <option>Exported</option>
              <option>Imported</option>
            </select>
            <input
              type="date"
              aria-label="Transfer date"
              value={date}
              onChange={(e) => day(e.target.value)}
            />
            {(filter || direction || date) && (
              <button
                onClick={() => {
                  choose('')
                  scope('')
                  day('')
                }}
              >
                Reset filters
              </button>
            )}
            <button disabled={!history.length} onClick={() => clear(!clearing)}>
              {clearing ? 'Keep history' : 'Clear history'}
            </button>
          </div>
          {clearing && (
            <div className="transfer-actions">
              <span>Remove all saved transfers? Your files and workspace stay intact.</span>
              <button onClick={() => forget()}>Confirm clear</button>
            </div>
          )}
          {rows.length === 0 && (
            <div className="transfer-empty">
              {history.length
                ? 'No transfers match these filters.'
                : 'Open a file or select an item to export. Completed transfers appear here.'}
            </div>
          )}
          {rows.map((row) => (
            <div key={row.id} className="transfer-row">
              <button
                onClick={(e) => {
                  trigger.current = e.currentTarget
                  open(row.item, 'archive')
                }}
              >
                <strong>{row.item.kind}</strong>
                <span>{summary(row.item)}</span>
                <span>{row.action}</span>
                <time dateTime={new Date(row.at).toISOString()}>
                  {new Date(row.at).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </time>
              </button>
              <button
                aria-label={'Remove ' + summary(row.item) + ' from history'}
                onClick={() => forget(row)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          <p>
            Up to {maxHistory} recent files or 512 KiB, whichever comes first.{' '}
            {ephemeral ? 'Held in memory until you leave this desk.' : 'Saved for this tab only.'} Dates
            use this device’s clock.
          </p>
        </div>
      </div>
    </section>
  )
}
