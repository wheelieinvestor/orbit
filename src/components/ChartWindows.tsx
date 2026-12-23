import { marketName } from '../../shared/model.ts'
import { attachView, viewEnded } from './detached.ts'
import { ViewDocument } from './viewDocument.ts'
import { Dialog } from './Core.tsx'
import { AppWindow, Grid2X2, LocateFixed, PanelsTopLeft, Save } from 'lucide-react'
import { linked } from '../lib/deviceStorage.ts'
import { trackBounds, useManagedGadgets } from '../desktop/gadgetWindows.ts'
import {
  arrange,
  displayBounds,
  fit,
  matches,
  measure,
  overlaps,
  readLayout,
  requestBounds,
  windowName,
  type Bounds,
  type ChildView,
  type Slot,
  type WindowRecord,
} from '../desktop/windowLayout.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Source, Quote } from '../../shared/model.ts'
import {
  groups,
  groupSymbol,
  panelSymbol,
  read,
  write,
  type Workspace,
  type Pane,
} from '../lib/store.ts'
import { OneChart } from './Desk.tsx'
import './windows.css'

export type DeskWindow = {
  slot: 0 | 1 | 2 | 3
  page: Document
  view: Window
  pane: Pane
  kind: 'chart' | 'order'
  inline: boolean
  close: () => void
}
export type WindowChange = (item: DeskWindow, data: Partial<Pane>) => void

const storageKey = 'window-layout.demo'
type Active = { item: DeskWindow; bounds?: Bounds; stop?: () => void }

export function useChartWindows(w: Workspace, source: Source, notify: (s: string) => void) {
  const [windows, set] = useState<DeskWindow[]>([])
  const active = useRef(new Map<Document, Active>())
  const [recent, setRecent] = useState<WindowRecord[]>([])
  const persistent = source === 'demo' && !linked
  const [saved, setSaved] = useState(() => (persistent ? read(storageKey, readLayout) : []))
  const [storageError, setStorageError] = useState(false)
  function save(layout: WindowRecord[]) {
    setSaved(layout)
    const ok = !persistent || write(storageKey, readLayout(layout))
    setStorageError(!ok)
    return ok
  }
  useEffect(() => {
    const views = active.current
    function closeAll() {
      for (const { item } of [...views.values()]) item.close()
      views.clear()
      set([])
      setRecent([])
      setSaved(persistent ? read(storageKey, readLayout) : [])
    }
    window.addEventListener('pagehide', closeAll)
    window.addEventListener('aries:disconnect', closeAll)
    return () => {
      window.removeEventListener('pagehide', closeAll)
      window.removeEventListener('aries:disconnect', closeAll)
      for (const { item } of [...views.values()]) item.close()
      views.clear()
    }
  }, [persistent])
  const gadget = windows.find((item) => item.kind === 'order')
  function open(kind: DeskWindow['kind'], record?: WindowRecord) {
    if (kind === 'order' && gadget && !viewEnded(gadget.page)) {
      gadget.view.focus()
      return gadget
    }
    const slot =
      kind === 'order'
        ? 3
        : groups.find(
            (n) =>
              (!record || record.slot === n) &&
              !windows.some((item) => item.slot === n && !viewEnded(item.page)),
          )
    if (slot === undefined) {
      notify('Three linked windows are open. Close a chart to open another.')
      return
    }
    function drop(page: Document) {
      const entry = active.current.get(page)
      active.current.delete(page)
      entry?.stop?.()
      if (entry?.bounds) {
        const last = {
          slot: entry.item.slot,
          bounds: measure(entry.item) ?? entry.bounds,
          pane: entry.item.kind === 'chart' ? entry.item.pane : undefined,
        }
        setRecent((old) => [last, ...old.filter((row) => row.slot !== last.slot)])
      }
      set((current) => current.filter((item) => item.page !== page))
    }
    const small = innerWidth < 680 || innerHeight < 470
    const detached =
      small && kind === 'order'
        ? null
        : attachView(kind === 'chart' ? 'width=990,height=650' : 'width=830,height=780', drop)
    if (!detached && kind === 'chart') {
      notify('Allow pop-ups for this site to open a linked chart.')
      return
    }
    const { view, page, close } = detached ?? {
      view: window,
      page: document,
      close: () => drop(document),
    }
    const base = w.panes.find((p) => !p.pinned && p.group === w.group) ?? w.panes[0]
    const pane =
      record?.pane && kind === 'chart'
        ? { ...record.pane, pinned: record.pane.pinned ?? null }
        : { ...base, pinned: kind === 'order' ? w.symbol : null, group: w.group }
    const item: DeskWindow = { view, slot, page, pane, kind, inline: !detached, close }
    const entry: Active = { item }
    if (detached) entry.stop = trackBounds(item, (box) => (entry.bounds = box))
    active.current.set(page, entry)
    set((current) => [...current.filter((row) => !viewEnded(row.page)), item])
    if (detached) view.focus()
    return item
  }
  const change: WindowChange = (item, data) => {
    const entry = active.current.get(item.page)
    if (!entry) return
    const updated = { ...entry.item, pane: { ...entry.item.pane, ...data } }
    entry.item = updated
    set((current) => current.map((row) => (row.page === item.page ? updated : row)))
  }
  const symbols = windows.map((item) => panelSymbol(w, item.pane))
  const charts = (quotes: Map<string, Quote>) =>
    windows
      .filter((item) => item.kind === 'chart')
      .map((item) =>
        createPortal(
          <ViewDocument.Provider value={item.page}>
            <LinkedChart
              item={item}
              w={w}
              quotes={quotes}
              source={source}
              change={(data) => change(item, data)}
            />
          </ViewDocument.Provider>,
          item.page.body,
          'chart-window-' + item.slot,
        ),
      )
  return {
    open: () => open('chart'),
    order: () => open('order'),
    reopen: (record: WindowRecord) => open(record.slot === 3 ? 'order' : 'chart', record),
    recent,
    saved,
    save,
    persistent,
    storageError,
    charts,
    windows,
    gadget,
    change,
    symbols,
  }
}
export type DeskWindows = ReturnType<typeof useChartWindows>

type Managed = { slot: Slot; child: ChildView; item?: DeskWindow }
type Move = { slot: Slot; child: ChildView; target: Bounds }
type Confirmation = { action: 'close' | 'replace' | 'forget'; pages: Map<Slot, Document> }
const windowsChanged = 'Open windows changed. Review the list and try again.'

const size = (box: Bounds) => box.width + ' × ' + box.height
function guide(slot: Slot) {
  if (slot === 'Portfolio Digest') return 'Open Monitor → Portfolio Digest with a paper holding.'
  if (slot === 'FX Currency Map' || slot === 'Financing Rates') return 'Open this tab in MarketWatch.'
  return 'Add or expand this sidebar gadget.'
}

export function WindowManager({
  desk,
  w,
  close,
}: {
  desk: DeskWindows
  w: Workspace
  close: () => void
}) {
  const gadgets = useManagedGadgets()
  const [pending, setPending] = useState<Confirmation | null>(null)
  const [status, report] = useState('')
  const [, refresh] = useState(0)
  const timer = useRef<number>(undefined)
  const focus = useRef<HTMLButtonElement>(null)
  const rows: Managed[] = []
  for (const item of desk.windows)
    if (!item.inline && !viewEnded(item.page)) rows.push({ slot: item.slot, child: item, item })
  for (const { slot, popup } of gadgets)
    if (popup && !viewEnded(popup.page)) rows.push({ slot, child: popup })
  const area = displayBounds(window)
  const full = rows.filter((r) => r.item?.kind === 'chart').length >= groups.length
  const live = (slot: Slot) => rows.find((r) => r.slot === slot)
  const saved = desk.saved
  const recent = [
    ...desk.recent,
    ...gadgets.flatMap(({ slot, previous }) => (previous ? [{ slot, bounds: previous }] : [])),
  ].filter((entry) => !live(entry.slot))

  // A reopened slot may hold a different document. Resizes and link changes
  // on the same page should leave the confirmation alone.
  function matchesPending() {
    return (
      pending?.pages.size === rows.length &&
      rows.every(({ slot, child }) => pending.pages.get(slot) === child.page && !viewEnded(child.page))
    )
  }
  const changed = !!pending && !matchesPending()
  const confirm = changed ? undefined : pending?.action
  useLayoutEffect(() => {
    if (!changed) return
    window.clearTimeout(timer.current)
    setPending(null)
    report(windowsChanged)
  }, [changed])

  useEffect(() => {
    const update = () => refresh((n) => n + 1)
    // Moving a window has no standard browser event.
    const poll = window.setInterval(update, 1000)
    const clear = () => {
      window.clearTimeout(timer.current)
      report('')
      setPending(null)
    }
    window.addEventListener('focus', update)
    window.addEventListener('aries:disconnect', clear)
    return () => {
      window.removeEventListener('focus', update)
      window.removeEventListener('aries:disconnect', clear)
      window.clearInterval(poll)
      window.clearTimeout(timer.current)
    }
  }, [])

  function ask(action: Confirmation['action']) {
    window.clearTimeout(timer.current)
    report('')
    setPending({ action, pages: new Map(rows.map(({ slot, child }) => [slot, child.page])) })
  }
  function message(text: string) {
    window.clearTimeout(timer.current)
    setPending(null)
    report(text)
  }
  function place(moves: Move[]) {
    message('Checking window positions…')
    for (const { child, target } of moves) requestBounds(child, target)
    timer.current = window.setTimeout(() => {
      const missed = moves.filter(({ child, target }) => !matches(measure(child), target))
      report(
        missed.length
          ? 'Could not verify ' +
              missed.length +
              ' of ' +
              moves.length +
              ' (' +
              missed.map(({ slot }) => windowName(slot)).join(', ') +
              '). The browser may limit moving or resizing. Adjust those windows manually.'
          : 'Position and size verified for ' +
              moves.length +
              (moves.length === 1 ? ' window.' : ' windows.'),
      )
    }, 450)
  }
  function arrangeAll(mode: 'Tile' | 'Cascade') {
    const targets = arrange(displayBounds(window), rows.length, mode)
    place(rows.map(({ child, slot }, index) => ({ child, slot, target: targets[index] })))
  }
  function restore() {
    const moves: Move[] = []
    for (const { slot, bounds } of saved) {
      const row = live(slot)
      if (!row || !measure(row.child)) continue
      const current = displayBounds(row.child.view)
      moves.push({
        slot,
        child: row.child,
        target: fit(bounds, overlaps(bounds, current) ? current : displayBounds(window)),
      })
    }
    if (moves.length) place(moves)
    else message('Reopen a saved window first.')
  }
  function save() {
    // Recheck at activation too. A manual close can precede the next render.
    if (!rows.length || (saved.length && (confirm !== 'replace' || !matchesPending())))
      return message(windowsChanged)
    const records: WindowRecord[] = []
    for (const { slot, child, item } of rows) {
      const bounds = measure(child)
      if (!bounds) return message('Could not read every window. Check the open windows and try again.')
      records.push({ slot, bounds, pane: item?.kind === 'chart' ? item.pane : undefined })
    }
    if (!readLayout(records).length)
      return message('Could not save these windows. Check the layout and try again.')
    message(
      desk.save(records)
        ? desk.persistent
          ? 'Layout saved on this browser.'
          : 'Layout saved for this page.'
        : 'Layout kept for this page only.',
    )
  }
  function recover(record: WindowRecord) {
    if (live(record.slot)) return
    const child =
      typeof record.slot === 'number'
        ? desk.reopen(record)
        : gadgets.find((g) => g.slot === record.slot)?.open()
    if (!child) return message('Window blocked. Allow pop-ups for this site and try again.')
    if (child.view === window) return close()
    focus.current?.focus({ preventScroll: true })
    place([{ slot: record.slot, child, target: fit(record.bounds, displayBounds(window)) }])
  }
  function entry(record: WindowRecord, from: 'saved' | 'recent') {
    const { slot, bounds, pane } = record
    const name = windowName(slot)
    const ready = typeof slot === 'number' || gadgets.some((g) => g.slot === slot)
    return (
      <li key={slot}>
        <div>
          <strong>{name}</strong> <span>{size(bounds)}</span>
          {pane && (
            <small>
              {pane.pinned ? 'Pinned · ' + pane.pinned : 'Group ' + (pane.group + 1)} · {pane.interval} ·{' '}
              {pane.session}
            </small>
          )}
        </div>
        {live(slot) ? (
          <span>Open</span>
        ) : ready ? (
          <button
            type="button"
            aria-label={'Reopen ' + from + ' ' + name}
            onClick={() => recover(record)}
          >
            Reopen
          </button>
        ) : (
          <small>{guide(slot)}</small>
        )}
      </li>
    )
  }
  return (
    <Dialog title="Window manager" close={close} wide>
      <div className="modal-body window-manager">
        <div className="window-actions wm-launch">
          <button
            type="button"
            data-focus={!full || undefined}
            disabled={full}
            onClick={() => {
              if (desk.open()) close()
              else message('Window blocked. Allow pop-ups for this site and try again.')
            }}
          >
            <AppWindow size={15} aria-hidden /> Open linked chart
          </button>
          <button
            type="button"
            ref={focus}
            data-focus={full || undefined}
            onClick={() => {
              desk.order()
              close()
            }}
          >
            {desk.gadget ? 'Show order gadget' : 'Open order gadget'}
          </button>
          <span>{rows.filter((r) => r.item?.kind === 'chart').length} / 3 charts</span>
        </div>
        {rows.length > 0 ? (
          <>
            <div className="wm-toolbar window-actions">
              <span>Desk display · {size(area)}</span>
              <button type="button" onClick={() => arrangeAll('Tile')}>
                <Grid2X2 size={14} aria-hidden /> Tile windows
              </button>
              <button type="button" onClick={() => arrangeAll('Cascade')}>
                <PanelsTopLeft size={14} aria-hidden /> Cascade windows
              </button>
            </div>
            <div className="wm-list">
              {rows.map(({ slot, child, item }) => {
                const bounds = measure(child)
                const name = windowName(slot)
                return (
                  <section aria-label={name} key={slot}>
                    <header>
                      <strong>{name}</strong>
                      {item && (
                        <b>
                          {panelSymbol(w, item.pane)}{' '}
                          {item.kind === 'chart' && '· ' + item.pane.interval}
                        </b>
                      )}
                      <span>
                        {bounds
                          ? size(bounds) + ' · X ' + bounds.left + '  Y ' + bounds.top
                          : 'Size unavailable'}
                      </span>
                      {bounds && !overlaps(bounds, area) && <em>Outside desk display</em>}
                    </header>
                    <div className="window-actions">
                      {item && (
                        <WindowLink
                          item={item}
                          w={w}
                          change={(data) => desk.change(item, data)}
                          label={name + ' link'}
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (viewEnded(child.page))
                            return message('Window closed. Use Reopen to recover it.')
                          child.view.focus()
                          close()
                        }}
                      >
                        Show
                      </button>
                      <button
                        type="button"
                        disabled={!bounds}
                        title="Fit this window on the desk display"
                        onClick={() =>
                          bounds &&
                          place([{ slot, child, target: fit(bounds, displayBounds(window), true) }])
                        }
                      >
                        <LocateFixed size={14} aria-hidden /> Center
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          message('')
                          focus.current?.focus({ preventScroll: true })
                          child.close()
                        }}
                      >
                        {item ? 'Close' : 'Dock'}
                      </button>
                    </div>
                  </section>
                )
              })}
            </div>
          </>
        ) : (
          <p>
            Open up to three charts and one paper order gadget. Detach a sidebar gadget to manage it
            here.
          </p>
        )}
        <div className="wm-layout">
          <div className="window-actions">
            <button
              type="button"
              disabled={!rows.length}
              onClick={() => (saved.length ? ask('replace') : save())}
            >
              <Save size={14} aria-hidden /> Save layout
            </button>
            {saved.length > 0 && (
              <>
                <button type="button" disabled={!saved.some(({ slot }) => live(slot))} onClick={restore}>
                  Restore layout
                </button>
                <button type="button" onClick={() => ask('forget')}>
                  Forget layout
                </button>
              </>
            )}
          </div>
          <p>
            {desk.persistent
              ? 'Demo layout stays in this browser. Pins clear on reload.'
              : 'Connected layout stays on this page only.'}{' '}
            No order drafts are saved.
          </p>
          {desk.storageError && (
            <p role="alert">Browser storage unavailable. A previous layout may return on reload.</p>
          )}
          {confirm && confirm !== 'close' && (
            <div className="window-actions wm-confirm">
              <button type="button" onClick={() => setPending(null)}>
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm === 'replace') save()
                  else if (!matchesPending()) message(windowsChanged)
                  else message(desk.save([]) ? 'Layout removed.' : 'Layout cleared for this page only.')
                  focus.current?.focus({ preventScroll: true })
                }}
              >
                {confirm === 'replace' ? 'Replace saved layout' : 'Confirm forget layout'}
              </button>
            </div>
          )}
          <div role="status" aria-atomic="true">
            {status}
          </div>
          {saved.length > 0 && (
            <div className="wm-records">
              <h3>Saved layout</h3>
              <p>Restore moves and resizes matching windows. Reopen closed windows one at a time.</p>
              <ul>{saved.map((record) => entry(record, 'saved'))}</ul>
            </div>
          )}
          {recent.length > 0 && (
            <div className="wm-records">
              <h3>Recently closed</h3>
              <ul>{recent.map((record) => entry(record, 'recent'))}</ul>
            </div>
          )}
        </div>
        <p>
          Keep the desk visible for updates. Reloading or closing it closes its windows. Browser settings
          can limit window placement.
        </p>
        {rows.length > 0 && (
          <div className="window-actions wm-close">
            {confirm === 'close' && (
              <button type="button" onClick={() => setPending(null)}>
                Keep open
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (confirm !== 'close') return ask('close')
                if (!matchesPending()) return message(windowsChanged)
                focus.current?.focus({ preventScroll: true })
                for (const { child } of rows) child.close()
                message('')
              }}
            >
              {confirm === 'close' ? 'Confirm close all' : 'Close all windows'}
            </button>
          </div>
        )}
      </div>
    </Dialog>
  )
}

export function WindowLink({
  item,
  w,
  change,
  label = 'Follow symbol group',
}: {
  item: DeskWindow
  w: Workspace
  change: (data: Partial<Pane>) => void
  label?: string
}) {
  const { pane } = item
  const symbol = panelSymbol(w, pane)
  return (
    <select
      aria-label={label}
      value={pane.pinned ? 'fixed' : pane.group}
      onChange={(e) => {
        if (e.target.value === 'fixed') return change({ pinned: symbol })
        const group = groups.find((g) => String(g) === e.target.value)
        if (group !== undefined) change({ group, pinned: null })
      }}
    >
      <option value="fixed">
        {pane.pinned ? 'Pinned' : 'Pin'} · {symbol}
      </option>
      {groups.map((g) => (
        <option key={g} value={g}>
          Group {g + 1} · {groupSymbol(w, g)}
        </option>
      ))}
    </select>
  )
}

function LinkedChart({
  item,
  w,
  quotes,
  source,
  change,
}: {
  item: DeskWindow
  w: Workspace
  quotes: Map<string, Quote>
  source: Source
  change: (data: Partial<Pane>) => void
}) {
  const { page, pane, slot } = item
  const symbol = panelSymbol(w, pane)
  const feed = source === 'demo' ? 'Simulated' : marketName(source) + ' · Market data'
  useLayoutEffect(() => {
    page.documentElement.dataset.skin = w.classic ? 'classic' : 'current'
    page.title = symbol + ' · ' + pane.interval + ' · ' + feed + ' · Orbit'
  }, [page, w.classic, symbol, pane.interval, feed])
  const [paused, setPaused] = useState(() => document.hidden)
  useEffect(() => {
    const visibility = () => setPaused(document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => document.removeEventListener('visibilitychange', visibility)
  }, [])
  return (
    <div className="chart-window">
      <header>
        <strong>{symbol}</strong>
        <WindowLink item={item} w={w} change={change} />
        <span>{feed}</span>
        <button onClick={() => window.focus()}>Show desk</button>
        <button onClick={item.close}>Close chart</button>
      </header>
      {paused && source !== 'demo' && (
        <div role="status">Keep the main desk visible for price updates.</div>
      )}
      <div className="window-plot">
        <OneChart
          owner={page}
          source={source}
          pane={pane}
          classic={w.classic}
          linkControl={null}
          change={change}
          symbol={symbol}
          quotes={quotes}
          expanded
          compact={false}
          index={slot + 4}
        />
      </div>
    </div>
  )
}
