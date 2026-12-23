import { useState, useRef, useId } from 'react'
import { ArrowUp, ArrowDown, ChevronRight, Settings2, Search, BookOpen } from 'lucide-react'
import { Dialog, IconButton } from '../components/Core.tsx'
import { markBook, type PaperBook } from '../broker/index.ts'
import type { Quote } from '../../shared/model.ts'
import { money, percent, signed, tone, unitPrice } from '../lib/format.ts'
import {
  cards,
  keys,
  readNavigation,
  commandId,
  destinations,
  quickDefaults,
  mobileChoices,
  searchTools,
  type Destination,
  type NavigationSettings,
  type Shortcut,
} from './destinations.ts'

type Jump = (command: Destination, symbol?: string) => void
type Common = { jump: Jump; close: () => void; settings: NavigationSettings }
export function Finder({
  jump,
  guide,
  close,
  settings,
  aries,
  mobile,
}: Common & { aries: boolean; mobile: boolean; guide: (query: string) => void }) {
  const [text, search] = useState('')
  const [selected, select] = useState(0)
  const list = searchTools(text, aries)
  const active = list[selected]
  const listRef = useRef<HTMLDivElement>(null)
  const id = useId()
  function move(i: number) {
    if (!list.length) return
    const index = (i + list.length) % list.length
    select(index)
    listRef.current?.querySelectorAll('button')[index]?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <Dialog title={mobile ? 'More' : 'Find a tool'} wide close={close}>
      <div className="qa-finder">
        <div className="qa-search">
          <Search size={16} />
          <input
            type="search"
            autoComplete="off"
            maxLength={60}
            value={text}
            data-focus={mobile ? undefined : true}
            aria-label="Search tools and workspaces"
            aria-describedby={active ? id : undefined}
            placeholder="Search charts, scans, orders…"
            onChange={(e) => {
              search(e.target.value)
              select(0)
              listRef.current?.scrollTo(0, 0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                move(selected + (e.key === 'ArrowDown' ? 1 : -1))
              }
              if (e.key === 'Enter') {
                e.preventDefault()
                if (active) jump(active)
                else guide(text)
              }
            }}
          />
          <span id={id} className="selection-announcement" aria-live="polite" aria-atomic="true">
            {active &&
              `${active.group}, ${active.label}, ${selected + 1} of ${list.length}. Use the arrow keys to choose and Enter to open.`}
          </span>
          <IconButton label="Search the workstation guide" onClick={() => guide(text)}>
            <BookOpen size={17} />
          </IconButton>
          <IconButton
            label="Customize navigation and keys"
            onClick={() => jump({ group: 'Workspace', label: 'Navigation & hot keys' })}
          >
            <Settings2 size={17} />
          </IconButton>
        </div>
        <div ref={listRef} className="qa-results" role="group" aria-label="Destinations">
          {!list.length && (
            <p role="status">
              No matching command. Press Enter or use the book icon to search the guide.
            </p>
          )}
          {list.map((d, i) => (
            <button
              key={commandId(d)}
              data-highlighted={i === selected || undefined}
              aria-current={i === selected || undefined}
              onFocus={() => select(i)}
              onClick={() => jump(d)}
            >
              <span>
                <small>{d.group}</small>
                {d.label}
              </span>
              {settings.enabled && settings.bindings[commandId(d)] ? (
                <kbd>Alt+{settings.bindings[commandId(d)]}</kbd>
              ) : (
                <ChevronRight size={14} />
              )}
            </button>
          ))}
        </div>
        <button
          className="qa-foot"
          onClick={() => jump({ group: 'Workspace', label: 'Navigation & hot keys' })}
        >
          Edit phone shortcuts, overview and hot keys <ChevronRight size={14} />
        </button>
      </div>
    </Dialog>
  )
}
const shift = <T,>(items: T[], i: number, j: number) => {
  const copy = [...items]
  ;[copy[i], copy[j]] = [copy[j], copy[i]]
  return copy
}
export function EditNavigation({
  settings,
  save,
  close,
  aries,
}: Omit<Common, 'jump'> & { save: (v: NavigationSettings) => void; aries: boolean }) {
  const [draft, set] = useState(settings)
  const [pick, choose] = useState('Workspace/Find a tool')
  const [filter, search] = useState('')
  const [message, report] = useState('')
  const options = searchTools(filter, aries)
  const selected = options.find((d) => commandId(d) === pick) ?? options[0]
  const id = selected && commandId(selected)
  function bind(key: string) {
    const taken = destinations.find((d) => draft.bindings[commandId(d)] === key)
    if (taken && commandId(taken) !== id) {
      report('Already assigned to ' + taken.group + ' / ' + taken.label + '. Clear that shortcut first.')
      return
    }
    const bindings = { ...draft.bindings }
    if (key) bindings[id] = key
    else delete bindings[id]
    report('')
    set({ ...draft, bindings })
  }
  return (
    <Dialog title="Navigation & hot keys" wide close={close}>
      <div className="qa-custom">
        <h3>Phone menu</h3>
        <div className="qa-choice">
          {[false, true].map((c) => (
            <button
              key={String(c)}
              aria-pressed={draft.compact === c}
              onClick={() => set({ ...draft, compact: c })}
            >
              {c ? 'Four + More' : 'All eight tabs'}
            </button>
          ))}
        </div>
        {draft.compact && (
          <div className="qa-grid">
            {draft.dock.map((label, i) => (
              <label key={i}>
                Shortcut {i + 1}
                <select
                  value={label}
                  onChange={(e) => {
                    const v = e.target.value as Shortcut
                    const index = draft.dock.indexOf(v)
                    set({
                      ...draft,
                      dock:
                        index === -1
                          ? draft.dock.map((x, j) => (i === j ? v : x))
                          : shift(draft.dock, i, index),
                    })
                  }}
                >
                  {mobileChoices.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        )}
        <p>Hold any bottom tab to edit it. More always opens the complete tool list.</p>
        <h3>Overview</h3>
        {[...draft.panels, ...cards.filter((c) => !draft.panels.includes(c))].map((name, i) => {
          const checked = draft.panels.includes(name)
          return (
            <div className="qa-reorder" key={name}>
              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={checked && draft.panels.length === 1}
                  onChange={() =>
                    set({
                      ...draft,
                      panels: checked ? draft.panels.filter((c) => c !== name) : [...draft.panels, name],
                    })
                  }
                />
                {name}
              </label>
              {checked &&
                ([-1, 1] as const).map((dir) => (
                  <IconButton
                    key={dir}
                    label={'Move ' + name + ' ' + (dir < 0 ? 'up' : 'down')}
                    disabled={i + dir < 0 || i + dir >= draft.panels.length}
                    onClick={() => set({ ...draft, panels: shift(draft.panels, i, i + dir) })}
                  >
                    {dir < 0 ? <ArrowUp size={15} /> : <ArrowDown size={15} />}
                  </IconButton>
                ))}
            </div>
          )
        })}
        <h3>Navigation hot keys</h3>
        <label className="qa-check">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={() => set({ ...draft, enabled: !draft.enabled })}
          />
          Enable navigation shortcuts
        </label>
        <div className="qa-binding">
          <input
            aria-label="Filter shortcut commands"
            type="search"
            placeholder="Find a command"
            maxLength={50}
            value={filter}
            onChange={(e) => {
              search(e.target.value)
              report('')
            }}
          />
          <select
            aria-label="Shortcut command"
            disabled={!selected}
            value={id ?? ''}
            onChange={(e) => {
              choose(e.target.value)
              report('')
            }}
          >
            {!selected && <option value="">No results</option>}
            {options.map((d) => (
              <option key={commandId(d)} value={commandId(d)}>
                {d.group} / {d.label}
              </option>
            ))}
          </select>
          <select
            aria-label="Shortcut key"
            value={draft.bindings[id] ?? ''}
            disabled={!selected}
            onChange={(e) => bind(e.target.value)}
          >
            <option value="">None</option>
            {keys.map((k) => (
              <option key={k} value={k}>
                Alt+{k}
              </option>
            ))}
          </select>
        </div>
        {message && <p role="alert">{message}</p>}
        <p>Use Option on Mac. B and S are reserved for paper tickets. Shortcuts never submit orders.</p>
        <div className="qa-actions">
          <button
            className="subtle"
            onClick={() => {
              set(readNavigation(null))
              report('')
              search('')
            }}
          >
            Defaults
          </button>
          <button className="subtle" onClick={close}>
            Cancel
          </button>
          <button className="action" onClick={() => save(draft)}>
            Apply menu
          </button>
        </div>
      </div>
    </Dialog>
  )
}
export function Overview({
  benchmarks,
  close,
  jump,
  settings,
  quotes,
  rows,
  book,
  unread,
  alertCount,
  session,
  listName,
}: Common & {
  benchmarks: string[]
  quotes: Map<string, Quote>
  rows: string[]
  book: PaperBook
  unread: number
  alertCount: number
  session: string
  listName: string
}) {
  const marks = markBook(book, quotes)
  const working = book.orders.filter((o) => o.status === 'working')
  const queued = book.orders.filter((o) => o.status === 'queued')
  const [expanded, expand] = useState(false)
  const row = (symbol: string) => {
    const quote = quotes.get(symbol),
      move = percent(quote)
    return (
      <button
        key={symbol}
        className="qa-quote"
        onClick={() => jump({ group: 'Go to', label: 'Charts' }, symbol)}
      >
        <strong>{symbol}</strong>
        <span>{unitPrice(quote?.last)}</span>
        <span className={tone(move)}>{signed(move, '%')}</span>
      </button>
    )
  }
  const movers = rows
    .filter((s) => percent(quotes.get(s)) !== null)
    .sort((a, b) => Math.abs(percent(quotes.get(b))!) - Math.abs(percent(quotes.get(a))!))
    .slice(0, 5)
  return (
    <Dialog title="Overview" close={close} wide>
      <div className="qa-overview">
        <div className="qa-head">
          <span>{session}</span>
          <button onClick={() => jump({ group: 'Workspace', label: 'Navigation & hot keys' })}>
            <Settings2 size={14} /> Edit overview
          </button>
        </div>
        <div className="qa-shortcuts">
          {quickDefaults
            .slice(1)
            .concat('Charts')
            .map((label) => (
              <button key={label} onClick={() => jump({ group: 'Go to', label })}>
                {label}
              </button>
            ))}
        </div>
        {settings.panels.map((card) => (
          <section key={card}>
            <h3>
              {card}
              {card === 'Watchlist' || card === 'Movers' ? ' · ' + listName : ''}
            </h3>
            {card === 'Markets' && <div className="qa-markets">{benchmarks.map(row)}</div>}
            {card === 'Watchlist' && (
              <>
                {rows.slice(0, expanded ? rows.length : 5).map(row)}
                {rows.length > 5 && (
                  <button className="qa-foot" onClick={() => expand(!expanded)}>
                    {expanded ? 'Show fewer' : 'Show all ' + rows.length + ' symbols'}
                  </button>
                )}
                {!rows.length && <p>This list is empty.</p>}
              </>
            )}
            {card === 'Movers' && (movers.length ? movers.map(row) : <p>No changes available.</p>)}
            {card === 'Paper positions' && (
              <>
                <div className="qa-capital">
                  <span>
                    Equity<b>{money(marks.equity)}</b>
                  </span>
                  <span>
                    Cash<b>{money(book.cash)}</b>
                  </span>
                  <span>
                    Open P/L<b className={tone(marks.unrealized)}>{money(marks.unrealized)}</b>
                  </span>
                </div>
                {marks.positions.map((p) => (
                  <button
                    className="qa-quote"
                    key={p.symbol}
                    onClick={() => jump({ group: 'Go to', label: 'Charts' }, p.symbol)}
                  >
                    <strong>{p.symbol}</strong>
                    <span>{p.quantity} sh</span>
                    <span className={tone(p.unrealized)}>{money(p.unrealized)}</span>
                  </button>
                ))}
              </>
            )}
            {card === 'Paper orders' && (
              <button
                className="qa-foot"
                onClick={() => jump({ group: 'Go to', label: 'Paper orders' })}
              >
                {working.length} working{queued.length > 0 && ' · ' + queued.length + ' queued'} · Open
                Monitor <ChevronRight size={14} />
              </button>
            )}
            {card === 'Alerts' && (
              <button
                className="qa-foot"
                onClick={() => jump({ group: 'MarketWatch', label: 'Alerts' })}
              >
                {alertCount} enabled · {unread} unread <ChevronRight size={14} />
              </button>
            )}
          </section>
        ))}
      </div>
    </Dialog>
  )
}
