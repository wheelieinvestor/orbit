import { lazy, Suspense, useState, useEffect, useRef, type CSSProperties } from 'react'
import {
  ChevronDown,
  Plus,
  ArrowUp,
  ArrowDown,
  Ellipsis,
  PanelLeftClose,
  Pencil,
  Trash2,
  ArrowDownUp,
  Pin,
  ListPlus,
  GripVertical,
  Columns3,
  ArrowLeftRight,
  PanelsTopLeft,
} from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import { names } from '../../shared/symbols.ts'
import { percent, price, signed, tone, timestamp } from '../lib/format.ts'
import {
  quoteFields,
  useStored,
  type Workspace,
  type Sort,
  type WatchField,
  type Watchlist as List,
} from '../lib/store.ts'
import { ColumnSets } from './QuoteColumns.tsx'
import {
  columnPatch,
  fieldName,
  validateList,
  watchLabel,
  watchText,
  watchTone,
  watchValue,
} from '../lib/watchlists.ts'
import { useBars } from '../lib/data.ts'
import {
  Dialog,
  IconButton,
  Menu,
  Item,
  Sparkline,
  SymbolSearch,
  lastSession,
  dataDay,
} from './Core.tsx'
import './watchlist-columns.css'
import type { SidebarDesk } from '../desktop/sidebarDesk.ts'
import { Panel } from './Panel.tsx'
const IndustryDialog = lazy(() => import('../discovery/IndustryDialog.tsx'))
const Gadgets = lazy(async () => ({ default: (await import('../desktop/Gadgets.tsx')).Gadgets }))

interface Props {
  desk: SidebarDesk
  onInspect: (s: string) => void
  actions?: (s: string) => void
  w: Workspace
  list: List
  onPatch: (patch: Partial<Workspace>) => void
  source: Source
  rows: string[]
  onSelect: (s: string) => void
  quotes: Map<string, Quote>
  onHide: () => void
  mobile: boolean
  loading: boolean
}
export function Watchlist({
  desk,
  onInspect,
  actions,
  w,
  list,
  onPatch,
  source,
  rows,
  onSelect,
  quotes,
  onHide,
  mobile,
  loading,
}: Props) {
  const [action, show] = useState<'add' | 'new' | 'edit' | 'delete' | 'columns' | 'industries' | null>(
    null,
  )
  const [cards, setCards, unsaved] = useStored('watchlist-cards.' + source, (v) => v === true)
  const [message, say] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLDivElement>(null)
  const closed = Array.from(quotes.values()).some((q) => !!q.closeDate)
  const columnNames = w.columns.map((field) => watchLabel(field, closed)).join(', ')
  const [drag, grab] = useState('')
  const benchmarks = ['SPY', 'QQQ', 'IWM', 'DIA', 'GLD', 'VIX']
  const pin = w.benchmark
  const pinned = useBars(source, pin, '5m', 'regular')
  const data = lastSession(pinned.error ? [] : pinned.data?.data)
  const ticker = quotes.get(pin)
  useEffect(() => {
    const view = scroll.current
    const current = view?.querySelector<HTMLButtonElement>('.current-row')
    if (!view || !current) return
    if (view.contains(document.activeElement)) current.focus({ preventScroll: true })
    current.scrollIntoView({ block: 'nearest' })
    if (typeof ResizeObserver === 'undefined') return

    // The gadget footer can finish loading after the drawer opens. Keep the
    // selection in view through resizes until the reader scrolls elsewhere.
    let anchor = view.scrollTop
    const observer = new ResizeObserver(() => {
      if (view.scrollTop !== anchor) return observer.disconnect()
      const box = view.getBoundingClientRect()
      const row = current.getBoundingClientRect()
      if (!row.height || row.height > box.height) return
      if (row.bottom > box.bottom) view.scrollTop += Math.ceil(row.bottom - box.bottom)
      else if (row.top < box.top) view.scrollTop -= Math.ceil(box.top - row.top)
      anchor = view.scrollTop
    })
    observer.observe(view)
    observer.observe(current)
    return () => observer.disconnect()
  }, [w.symbol, list.name])
  useEffect(() => {
    if (message) {
      const id = setTimeout(() => say(''), 3000)
      return () => clearTimeout(id)
    }
  }, [message])
  function replace(l: List) {
    onPatch({
      watchlists: w.watchlists.map((other) => (other.name === list.name ? l : other)),
      activeList: l.name,
    })
  }
  function add(symbol: string) {
    if (list.symbols.includes(symbol)) return say(symbol + ' is already on this list.')
    if (list.symbols.length >= 50) return say('This list already has 50 symbols.')
    replace({ ...list, symbols: [...list.symbols, symbol] })
    onSelect(symbol)
  }
  const changeSort = (key: Sort['key']) =>
    onPatch({
      sort: {
        key,
        direction: w.sort.key === key ? (w.sort.direction === 1 ? -1 : 1) : key === 'symbol' ? 1 : -1,
      },
    })
  const column = (key: Sort['key'], label: string) => (
    <button
      key={key}
      type="button"
      onClick={() => changeSort(key)}
      title={'Sort by ' + label}
      aria-description={
        w.sort.key === key
          ? w.sort.direction === 1
            ? 'Sorted ascending'
            : 'Sorted descending'
          : undefined
      }
    >
      {label}
      {w.sort.key === key && (w.sort.direction === 1 ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
    </button>
  )
  return (
    <aside
      data-cards={cards}
      className={'watch-pane' + (mobile ? ' floating' : '')}
      aria-label="Watchlist"
    >
      <div className="watch-head" ref={heading}>
        <Menu
          label="Choose watchlist"
          align="left"
          width={225}
          className="list-select"
          button={
            <>
              <span>{list.name}</span>
              <ChevronDown size={14} />
            </>
          }
        >
          {(close) => (
            <>
              <span className="menu-label">Watchlists</span>
              {w.watchlists.map((l) => (
                <Item
                  key={l.name}
                  current={list.name === l.name}
                  onClick={() => {
                    onPatch({ activeList: l.name })
                    close()
                  }}
                >
                  {l.name}
                  <small>{l.symbols.length}</small>
                </Item>
              ))}
              <hr />
              <Item
                onClick={() => {
                  show('industries')
                  close()
                }}
              >
                <Columns3 size={15} />
                By industry
              </Item>
              <Item
                onClick={() => {
                  show('new')
                  close()
                }}
              >
                <ListPlus size={15} />
                New watchlist
              </Item>
            </>
          )}
        </Menu>
        <IconButton label="Add symbol" onClick={() => show('add')}>
          <Plus size={17} />
        </IconButton>
        <Menu label="Watchlist settings" button={<Ellipsis size={17} />} className="icon-btn">
          {(close) => (
            <>
              {actions && (
                <Item
                  onClick={() => {
                    close()
                    actions(w.symbol)
                  }}
                >
                  <Ellipsis size={15} />
                  Symbol actions · {w.symbol}
                </Item>
              )}
              <Item
                onClick={() => {
                  show('new')
                  close()
                }}
              >
                <ListPlus size={15} />
                New watchlist
              </Item>
              <Item
                onClick={() => {
                  show('edit')
                  close()
                }}
              >
                <Pencil size={14} />
                Edit watchlist
              </Item>
              <Item
                onClick={() => {
                  heading.current
                    ?.querySelector<HTMLButtonElement>('[aria-label="Watchlist settings"]')
                    ?.focus()
                  show('columns')
                  close()
                }}
              >
                <Columns3 size={14} />
                Customize columns
              </Item>
              <Item
                onClick={() => {
                  setCards(!cards)
                  close()
                }}
              >
                <PanelsTopLeft size={14} />
                {cards ? 'View as list' : 'View as cards'}
              </Item>
              <Item
                onClick={() => {
                  onPatch({ sort: { key: 'manual', direction: 1 } })
                  close()
                }}
                current={w.sort.key === 'manual'}
              >
                <ArrowDownUp size={14} />
                Manual order
              </Item>
              <hr />
              <Item
                disabled={w.watchlists.length <= 1}
                onClick={() => {
                  show('delete')
                  close()
                }}
              >
                <Trash2 size={14} />
                Delete watchlist
              </Item>
            </>
          )}
        </Menu>
        <IconButton label="Hide watchlist" onClick={onHide}>
          <PanelLeftClose size={15} />
        </IconButton>
      </div>
      <div className="watch-cols">
        {column('symbol', 'Symbol')}
        {w.columns.map((field) => column(field, watchLabel(field, closed)))}
      </div>
      <div className="watch-scroll" ref={scroll}>
        {rows.map((s) => {
          const candidate = quotes.get(s)
          const q = candidate?.symbol === s ? candidate : undefined
          return (
            <button
              type="button"
              key={s}
              className={
                'ticker-row ' + (w.symbol === s ? 'current-row ' : '') + (drag === s ? 'moving' : '')
              }
              data-symbol={s}
              aria-pressed={w.symbol === s}
              aria-description={columnNames}
              onClick={() => onSelect(s)}
              onContextMenu={(e) => {
                if (actions) {
                  e.preventDefault()
                  actions(s)
                }
              }}
              onKeyDown={(e) => {
                if (actions && ((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu')) {
                  e.preventDefault()
                  actions(s)
                }
              }}
              title={
                (names[s] ? s + ' · ' + names[s] : s) +
                ' · ' +
                (q?.closeDate ? 'Close ' + q.closeDate : timestamp(q?.lastTime))
              }
              draggable={!mobile && w.sort.key === 'manual'}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/plain', s)
                grab(s)
              }}
              onDragEnd={() => grab('')}
              onDragOver={(e) => {
                if (drag) e.preventDefault()
              }}
              onDrop={(e) => {
                e.preventDefault()
                if (!drag || !rows.includes(drag) || w.sort.key !== 'manual') return
                const symbols = rows.filter((x) => x !== drag)
                symbols.splice(rows.indexOf(s), 0, drag)
                replace({ ...list, symbols })
                grab('')
              }}
            >
              <strong>
                <GripVertical className="drag-handle" size={11} />
                <span className={s.length > 6 ? 'watch-symbol long' : 'watch-symbol'}>{s}</span>
              </strong>
              {cards && <small className="watch-company">{names[s] ?? s}</small>}
              {w.columns.map((field) => (
                <WatchCell key={field} field={field} quote={q} loading={loading} showLabel={cards} />
              ))}
            </button>
          )
        })}
        {!rows.length && (
          <button className="empty-list" onClick={() => show('add')}>
            <Plus size={14} /> Add first symbol
          </button>
        )}
      </div>
      {(message || unsaved) && (
        <span role="status" className="watch-message">
          {message || 'View preference not saved.'}
        </span>
      )}
      <Suspense fallback={<div className="list-info">Opening gadgets…</div>}>
        <Gadgets
          desk={desk}
          onInspect={onInspect}
          key={source}
          w={w}
          list={list}
          source={source}
          onSelect={onSelect}
          quotes={quotes}
          loading={loading}
        />
      </Suspense>
      <div className="quick-chart">
        <div className="quick-head">
          <Menu
            label="Pinned benchmark"
            align="left"
            className="quick-select"
            button={
              <>
                <Pin size={13} />
                {pin}
                <ChevronDown size={13} />
              </>
            }
          >
            {(close) => (
              <>
                {benchmarks.map((s) => (
                  <Item
                    key={s}
                    current={pin === s}
                    onClick={() => {
                      onPatch({ benchmark: s })
                      close()
                    }}
                  >
                    {s}
                  </Item>
                ))}
              </>
            )}
          </Menu>
          <span>{price(ticker?.last)}</span>
          <span className={tone(percent(ticker))}>{signed(percent(ticker), '%')}</span>
        </div>
        <button onClick={() => onSelect(pin)} className="quick-graph" title={'Inspect ' + pin}>
          {data.length ? (
            <Sparkline bars={data} width={228} height={60} positive={(percent(ticker) ?? 0) >= 0} />
          ) : pinned.isLoading ? (
            'Loading benchmark…'
          ) : (
            'No benchmark data'
          )}
        </button>
        <div className="quick-caption">
          <span>5 min · {dataDay(data)}</span>
          <span>Regular hours</span>
        </div>
      </div>
      {action === 'add' && (
        <SymbolSearch adding close={() => show(null)} onSelect={add} quotes={quotes} />
      )}
      {(action === 'new' || action === 'edit') && (
        <ListEditor
          initial={action === 'edit' ? list : undefined}
          lists={w.watchlists}
          close={() => show(null)}
          save={(newList) => {
            if (action === 'edit') replace(newList)
            else
              onPatch({
                watchlists: [...w.watchlists, newList],
                activeList: newList.name,
                sort: { key: 'manual', direction: 1 },
              })
            show(null)
          }}
        />
      )}
      {action === 'industries' && (
        <Panel name="Industry classification" close={() => show(null)}>
          <IndustryDialog
            key={source}
            source={source}
            symbols={rows}
            lists={w.watchlists}
            close={() => show(null)}
            onSaveList={(name, symbols) => {
              if (validateList(name, w.watchlists, symbols)) return false
              onPatch({
                watchlists: [...w.watchlists, { name, symbols }],
                activeList: name,
                sort: { key: 'manual', direction: 1 },
              })
              return true
            }}
          />
        </Panel>
      )}
      {action === 'columns' && (
        <ColumnEditor
          source={source}
          initial={w.columns}
          symbol={w.symbol}
          quote={quotes.get(w.symbol)}
          closed={closed}
          close={() => show(null)}
          save={(columns) => {
            onPatch(columnPatch(columns, w.sort))
            show(null)
          }}
        />
      )}
      {action === 'delete' && (
        <Dialog title="Delete watchlist?" close={() => show(null)}>
          <div className="modal-body">
            <p>Remove “{list.name}” from this device? Other lists and paper positions stay intact.</p>
            <div className="actions">
              <button className="subtle" onClick={() => show(null)}>
                Cancel
              </button>
              <button
                className="action danger"
                onClick={() => {
                  const watchlists = w.watchlists.filter((l) => l.name !== list.name)
                  if (watchlists.length) onPatch({ watchlists, activeList: watchlists[0].name })
                  show(null)
                }}
              >
                Delete watchlist
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </aside>
  )
}
function WatchCell({
  field,
  quote,
  loading,
  showLabel,
}: {
  showLabel?: boolean
  field: WatchField
  quote: Quote | undefined
  loading?: boolean
}) {
  const value = watchValue(field, quote)
  const text = watchText(field, value)
  const pct = field === 'change'
  const color = watchTone(field, value)
  const exact =
    ['volume', 'bidSize', 'askSize', 'turnover'].includes(field) && value !== null
      ? value.toLocaleString('en-US')
      : text
  const clock =
    field === 'bid'
      ? quote?.bidTime
      : field === 'ask'
        ? quote?.askTime
        : field === 'last' || field === 'change' || field === 'net'
          ? quote?.lastTime
          : null
  const stamp = quote?.closeDate ?? (clock ? timestamp(clock) : '')
  const title = fieldName(field, !!quote?.closeDate) + ' · ' + exact + (stamp ? ' · ' + stamp : '')
  const classes = [
    'watch-value',
    color,
    pct ? 'pct-box' : '',
    text.length > 10 ? 'detailed' : text.length > 8 ? 'long' : '',
    !quote && loading && field === 'last' ? 'num-placeholder' : '',
  ]
  return (
    <span
      className={classes.filter(Boolean).join(' ')}
      data-field={field}
      title={title}
      style={
        pct
          ? ({ '--intensity': Math.min(22, 6 + Math.abs(value ?? 0) * 3.2) + '%' } as CSSProperties)
          : undefined
      }
    >
      {showLabel && <small>{watchLabel(field, !!quote?.closeDate)}</small>}
      {text.length > 11 ? text.replaceAll(',', '') : text}
    </span>
  )
}

type Columns = Workspace['columns']
const presets: Columns[] = [
  ['last', 'change'],
  ['bid', 'ask'],
  ['last', 'volume'],
]
function ColumnEditor({
  source,
  initial,
  symbol,
  quote,
  closed,
  close,
  save,
}: {
  source: Source
  initial: Columns
  symbol: string
  quote: Quote | undefined
  closed: boolean
  close: () => void
  save: (pair: Columns) => void
}) {
  const [pair, setPair] = useState(initial)
  const picker = (i: 0 | 1) => (
    <label className="field">
      {i === 0 ? 'First column' : 'Second column'}
      <select
        data-focus={i === 0 ? true : undefined}
        value={pair[i]}
        onChange={(e) => {
          const field = quoteFields.find((key) => key === e.target.value)
          if (field && field !== pair[1 - i]) setPair(i === 0 ? [field, pair[1]] : [pair[0], field])
        }}
      >
        {quoteFields.map((field) => (
          <option key={field} value={field} disabled={field === pair[1 - i]}>
            {fieldName(field, closed)}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <Dialog title="Watchlist columns" close={close}>
      <form
        className="modal-body watch-column-editor"
        onSubmit={(e) => {
          e.preventDefault()
          save(pair)
        }}
      >
        <div role="group" aria-label="Column presets" className="watch-pairs">
          {presets.map((p) => (
            <button
              key={p.join()}
              type="button"
              aria-pressed={pair[0] === p[0] && pair[1] === p[1]}
              onClick={() => setPair(p)}
            >
              {p.map((field) => watchLabel(field, closed)).join(' + ')}
            </button>
          ))}
        </div>
        <div className="watch-pickers">
          {picker(0)}
          <IconButton label="Swap columns" onClick={() => setPair([pair[1], pair[0]])}>
            <ArrowLeftRight size={16} />
          </IconButton>
          {picker(1)}
        </div>
        <div className="watch-preview" role="group" aria-label="Column preview" aria-live="polite">
          <small>Symbol</small>
          {pair.map((field) => (
            <small key={field}>{watchLabel(field, closed)}</small>
          ))}
          <strong>{symbol}</strong>
          {pair.map((field) => (
            <WatchCell key={field} field={field} quote={quote?.symbol === symbol ? quote : undefined} />
          ))}
        </div>
        <ColumnSets
          source={source}
          columns={pair}
          sidebar
          apply={(fields) => setPair([fields[0], fields[1]])}
        />
        <p className="mini-note">
          {closed
            ? 'Session closes have no bid or ask. Bid, ask, spread and mark show a dash.'
            : pair.includes('mark') || pair.includes('spread')
              ? 'Mark is the midpoint of the bid and ask. Spread is the ask minus the bid. Both require a valid two-sided quote.'
              : 'These columns apply to all watchlists in this workspace.'}
        </p>
        <div className="actions">
          <button type="button" className="subtle" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="action">
            Apply columns
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function ListEditor({
  initial,
  lists,
  save,
  close,
}: {
  initial?: List
  lists: List[]
  save: (l: List) => void
  close: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [items, setItems] = useState(initial?.symbols.join(', ') ?? '')
  const symbols = Array.from(
    new Set(
      items
        .trim()
        .toUpperCase()
        .split(/[\s,]+/)
        .filter(Boolean),
    ),
  )
  const err = validateList(name, lists, symbols, initial?.name)
  return (
    <Dialog title={initial ? 'Edit watchlist' : 'New watchlist'} close={close}>
      <form
        className="modal-body"
        onSubmit={(e) => {
          e.preventDefault()
          if (!err) save({ name: name.trim(), symbols })
        }}
      >
        <label className="field">
          Name
          <input
            data-focus
            maxLength={36}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="My watchlist"
          />
        </label>
        <label className="field">
          Symbols · {symbols.length}/50
          <textarea
            rows={5}
            value={items}
            onChange={(e) => setItems(e.target.value)}
            placeholder="SPY, QQQ, NVDA"
          />
        </label>
        <p className="mini-note">
          {name && err
            ? err
            : 'Separate tickers with commas or spaces. Remove a ticker here to delete it from this list.'}
        </p>
        <div className="actions">
          <button type="button" className="subtle" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="action" disabled={!!err}>
            Save watchlist
          </button>
        </div>
      </form>
    </Dialog>
  )
}
