import { useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  ChartCandlestick,
  ChevronDown,
  Columns2,
  Ellipsis,
  Grid2x2,
  Maximize2,
  Minimize2,
  Pin,
  PinOff,
  RotateCcw,
  RotateCw,
  GripVertical,
  Pencil,
  Check,
  Rows2,
  Save,
  Search,
  Trash2,
  X,
  ArrowLeftRight,
} from 'lucide-react'
import type { Quote } from '../../shared/model.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import { OneChart, OptionDesk } from '../components/Desk.tsx'
import { Dialog, IconButton, Item, Menu, SymbolSearch } from '../components/Core.tsx'
import { PaperTable } from '../components/Paper.tsx'
import { preview, type PaperControls, type PaperDraft } from '../broker/index.ts'
import { PriceLadder } from '../ladder/index.ts'
import { groupSymbol, groups, panelSymbol, useStored, type Workspace } from '../lib/store.ts'
import { ephemeral } from '../lib/deviceStorage.ts'
import {
  compact,
  money,
  now,
  percent,
  signed,
  timestamp,
  tone,
  unitPrice,
  valid,
} from '../lib/format.ts'
import { quoteOptions } from '../lib/data.ts'
import {
  cells,
  clampSize,
  arrangeGrid,
  balanceGrid,
  rotateGrid,
  swapCells,
  splitBounds,
  compactHeight,
  dimensions,
  editGrid,
  extraSymbols,
  linkedSelection,
  maxCells,
  maxSaved,
  readGrids,
  recipients,
  selectedList,
  split,
  splitter,
  templates,
  widgets,
  type Cell,
  type Grid,
  type Widget,
} from './gridModel.ts'
import { Grip, useBox } from './ChartSizing.tsx'
import './flexibleGrid.css'

interface Props extends DiscoveryProps {
  w: Workspace
  patch: (change: Partial<Workspace>) => void
  controls: PaperControls
}

function QuoteView({ quote: q, symbol, loading }: { quote?: Quote; symbol: string; loading: boolean }) {
  if (!q || q.symbol !== symbol)
    return (
      <p className="fg-message">
        {loading ? 'Loading prices…' : 'Quote unavailable for ' + symbol + '.'}
      </p>
    )
  const pct = percent(q)
  const fraction =
    valid(q.last) &&
    valid(q.low) &&
    valid(q.high) &&
    q.high > q.low &&
    q.last >= q.low &&
    q.last <= q.high
      ? (100 * (q.last - q.low)) / (q.high - q.low)
      : null
  const spread = valid(q.ask) && valid(q.bid) && q.bid > 0 && q.ask >= q.bid ? q.ask - q.bid : null
  return (
    <div className="fg-quote">
      <div>
        <strong>{unitPrice(q.last)}</strong>
        <b className={tone(pct)}>{signed(pct, '%')}</b>
        <small>{q.closeDate ? 'Close · ' + q.closeDate : timestamp(q.lastTime)}</small>
      </div>
      <dl>
        {[
          ['Bid', unitPrice(q.bid), 'positive'],
          ['Ask', unitPrice(q.ask), 'negative'],
          ['Spread', unitPrice(spread)],
          ['Open', unitPrice(q.open)],
          ['High', unitPrice(q.high)],
          ['Low', unitPrice(q.low)],
          ['Prev close', unitPrice(q.previousClose)],
          ['Volume', compact(q.volume)],
          ['Bid × ask', compact(q.bidSize) + ' × ' + compact(q.askSize)],
        ].map(([label, value, cls]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className={value === '—' ? '' : cls}>{value}</dd>
          </div>
        ))}
      </dl>
      {fraction !== null && (
        <section className="fg-range">
          <span>Day range</span>
          <b>{unitPrice(q.low)}</b>
          <div title={fraction.toFixed(1) + '% of day range'}>
            <i style={{ left: fraction + '%' }} />
          </div>
          <b>{unitPrice(q.high)}</b>
        </section>
      )}
    </div>
  )
}
function GridWatchlist({
  cell,
  ctx,
  change,
  select,
}: {
  cell: Cell
  ctx: Props
  change: (c: Partial<Cell>) => void
  select: (s: string) => void
}) {
  const list = selectedList(ctx.w, cell)
  return (
    <div className="fg-list">
      <select
        aria-label={'Watchlist in cell ' + cell.id}
        value={cell.list ?? ''}
        onChange={(e) => change({ list: e.target.value || null })}
      >
        <option value="">Follow · {ctx.w.activeList}</option>
        {!list && cell.list && <option value={cell.list}>Missing · {cell.list}</option>}
        {ctx.lists.map((l) => (
          <option key={l.name}>{l.name}</option>
        ))}
      </select>
      <div className="fg-rows">
        <div>
          <span>Symbol</span>
          <span>{ctx.closeDate ? 'Close' : 'Last'}</span>
          <span>Day %</span>
          <span>Volume</span>
        </div>
        {list?.symbols.map((symbol) => {
          const q = ctx.quotes.get(symbol),
            pct = percent(q)
          return (
            <button
              key={symbol}
              aria-pressed={symbol === groupSymbol(ctx.w, cell.group)}
              onClick={() => select(symbol)}
              title={
                'Send ' +
                symbol +
                ' to group ' +
                (cell.group + 1) +
                ' · ' +
                (q?.closeDate ?? timestamp(q?.lastTime))
              }
              onKeyDown={(e) => {
                if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
                e.preventDefault()
                const next =
                  e.key === 'ArrowDown'
                    ? e.currentTarget.nextElementSibling
                    : e.currentTarget.previousElementSibling
                if (next instanceof HTMLButtonElement) {
                  next.focus()
                  next.click()
                }
              }}
            >
              <strong>{symbol}</strong>
              <span>{unitPrice(q?.last)}</span>
              <span className={tone(pct)}>{signed(pct, '%')}</span>
              <span>{compact(q?.volume)}</span>
            </button>
          )
        })}
        {!list?.symbols.length && (
          <p className="fg-message">
            {list ? 'No symbols on this list.' : 'Choose an available watchlist.'}
          </p>
        )}
      </div>
    </div>
  )
}

function PaperLadder({
  ctx,
  symbol,
  quote,
  primary,
}: {
  ctx: Props
  symbol: string
  quote?: Quote
  primary: boolean
}) {
  const { controls, source } = ctx
  const [draft, setDraft] = useState<PaperDraft | null>(null)
  const [result, setResult] = useState('')
  const clock = source === 'demo' ? ctx.asOf : now()
  const check = draft && preview(controls.book, draft, quote, clock, source)
  // The shared paper store can act only on symbols currently in its own quote batch.
  const ready = !!check?.ok && controls.writable && primary && !ctx.error && !ctx.closeDate
  const clear = () => setDraft(null)
  return (
    <>
      <PriceLadder
        source={source}
        symbol={symbol}
        orders={controls.book.orders}
        asOf={clock}
        quote={quote ?? null}
        onStage={(side, limitPrice) => {
          setResult('')
          setDraft({ symbol, side, limitPrice, quantity: 1, type: 'limit' })
        }}
      />
      {result && (
        <div className="fg-receipt" role="status">
          {result}
          <IconButton label="Dismiss paper receipt" onClick={() => setResult('')}>
            <X size={14} />
          </IconButton>
        </div>
      )}
      {draft && check && (
        <Dialog title={'Paper limit · ' + symbol} close={clear}>
          <div className="modal-body fg-review">
            <p>
              Simulation only. This limit may remain working until the price crosses or you cancel it.
            </p>
            <label>
              {draft.side === 'buy' ? 'Buy' : 'Sell'} shares at ${unitPrice(draft.limitPrice)}
              <input
                type="number"
                data-focus
                aria-label="Paper limit quantity"
                min="1"
                step="1"
                value={draft.quantity || ''}
                onChange={(e) => setDraft({ ...draft, quantity: Number(e.target.value) })}
              />
            </label>
            <p>
              Estimated {draft.side === 'buy' ? 'cost' : 'proceeds'} · {money(check.total)}
            </p>
            {!primary && (
              <button className="subtle" onClick={() => ctx.onSelect(symbol)}>
                Load {symbol} on the desk to simulate
              </button>
            )}
            {(controls.error || ctx.error || check.error) && (
              <p role="alert">{controls.error || ctx.error || check.error}</p>
            )}
            <div className="actions">
              <button className="subtle" onClick={clear}>
                Cancel
              </button>
              <button
                className="action"
                disabled={!ready}
                onClick={() => {
                  if (ready && controls.submit(draft)) {
                    setResult(
                      (check.willFill ? 'Paper fill' : 'Paper limit working') +
                        ' · ' +
                        draft.side +
                        ' ' +
                        draft.quantity +
                        ' ' +
                        symbol +
                        ' @ ' +
                        unitPrice(check.price),
                    )
                    clear()
                  }
                }}
              >
                Confirm paper {draft.side}
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}

interface GridActions {
  root: Grid
  focus: number | null
  full: (id: number | null) => void
  update: (next: Grid) => void
  drag: (id: number | null) => void
  dragged: number | null
  move: (id: number) => void
  editing: boolean
  compact: boolean
  height: number
  selected: number | null
  preview: (tree: Grid | null) => void
}
function Gadget({
  cell,
  ctx,
  path,
  act,
  primary,
}: {
  cell: Cell
  ctx: Props
  path: string
  act: GridActions
  primary: Map<string, Quote>
}) {
  const [search, open] = useState(false)
  const { w, patch, quotes, source, controls } = ctx
  const { id, widget, group } = cell
  const symbol = panelSymbol(w, cell)
  const q = quotes.get(symbol)
  const items = cells(act.root)
  const fixed = !!cell.pinned && !recipients(cell)
  const change = (p: Partial<Cell>) => act.update(editGrid(act.root, path, () => ({ ...cell, ...p })))
  const select = (ticker: string) => {
    if (fixed) change({ pinned: ticker })
    else patch(linkedSelection(w, group, ticker))
  }
  const isFull = act.focus === id
  const height = compactHeight(widget, act.height)
  const phoneSize = act.compact && items.length > 1 && !isFull
  function scale(value: number) {
    return editGrid(act.root, path, () => ({ ...cell, phoneScale: value }))
  }
  const chosen = (next: Widget) => {
    if (next !== widget)
      change({
        widget: next,
        pinned: ['watchlist', 'positions', 'orders'].includes(next) ? null : cell.pinned,
      })
  }
  return (
    <section
      className="fg-cell"
      data-widget={widget}
      aria-label={'Grid cell ' + id + ' · ' + widgets[widget]}
      data-grid-cell={id}
      data-selected={act.selected === id || act.dragged === id || undefined}
      style={
        phoneSize
          ? { height: Math.round((height * (cell.phoneScale ?? 100)) / 100) + (act.editing ? 40 : 0) }
          : undefined
      }
      onDragOver={(e) => {
        if (act.dragged !== null && act.dragged !== id) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
        }
      }}
      onDrop={(e) => {
        if (act.dragged !== null) {
          e.preventDefault()
          act.move(id)
        }
      }}
    >
      {act.editing && (
        <div className="fg-cell-tools">
          <button
            className="fg-move"
            aria-pressed={act.selected === id}
            aria-label={'Move cell ' + id}
            title="Drag to another cell or choose two cells to swap"
            draggable={items.length > 1}
            disabled={items.length < 2}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move'
              e.dataTransfer.setData('text/plain', String(id))
              act.drag(id)
            }}
            onDragEnd={() => act.drag(null)}
            onClick={() => act.move(id)}
          >
            <GripVertical size={14} />
            {act.selected === id ? 'Selected' : 'Cell ' + id}
          </button>
          <span className="flex-space" />
          <IconButton
            label={'Split cell ' + id + ' right'}
            disabled={items.length >= maxCells}
            onClick={() => act.update(split(act.root, path, 'right'))}
          >
            <Columns2 size={14} />
          </IconButton>
          <IconButton
            label={'Split cell ' + id + ' below'}
            disabled={items.length >= maxCells}
            onClick={() => act.update(split(act.root, path, 'below'))}
          >
            <Rows2 size={14} />
          </IconButton>
          <IconButton
            label={'Remove cell ' + id}
            disabled={items.length < 2}
            onClick={() => act.update(editGrid(act.root, path, () => null))}
          >
            <X size={15} />
          </IconButton>
        </div>
      )}

      <header className="fg-cell-head">
        <Menu
          label={'Widget in cell ' + id}
          align="left"
          className="fg-chip fg-kind"
          button={
            <>
              <span>{widgets[widget]}</span>
              <ChevronDown size={12} />
            </>
          }
        >
          {(close) => (
            <>
              <span className="menu-label">Cell {id} · Widget</span>
              {(Object.keys(widgets) as Widget[]).map((k) => {
                const hasOptions = k === 'options' && items.some((c) => c.widget === k && c.id !== id)
                return (
                  <Item
                    key={k}
                    current={k === widget}
                    disabled={hasOptions}
                    onClick={() => {
                      chosen(k)
                      close()
                    }}
                  >
                    {widgets[k]}
                    {hasOptions ? ' · already open' : ''}
                  </Item>
                )
              })}
              <p className="link-explainer">
                The option chain has one shared simulated draft. Ladder, orders and positions use paper
                only.
              </p>
            </>
          )}
        </Menu>
        <Menu
          label={'Link cell ' + id}
          align="left"
          className={'group-link link-color-' + (fixed ? 'pinned' : group)}
          width={218}
          button={fixed ? <Pin size={12} /> : group + 1}
        >
          {(close) => (
            <>
              <span className="menu-label">{recipients(cell) ? 'Send symbols to' : 'Follow group'}</span>
              {groups.map((g) => (
                <Item
                  key={g}
                  current={!fixed && g === group}
                  onClick={() => {
                    change({ group: g, pinned: null })
                    close()
                  }}
                >
                  <b className={'group-link link-color-' + g}>{g + 1}</b>
                  {groupSymbol(w, g)}
                  {w.group === g ? ' · Active' : ''}
                </Item>
              ))}
              {!recipients(cell) && (
                <>
                  <hr />
                  <Item
                    onClick={() => {
                      change({ pinned: fixed ? null : symbol })
                      close()
                    }}
                  >
                    {fixed ? <PinOff size={14} /> : <Pin size={14} />}
                    {fixed ? 'Unpin symbol' : 'Pin ' + symbol}
                  </Item>
                </>
              )}
            </>
          )}
        </Menu>
        {!recipients(cell) ? (
          <button
            className="fg-symbol"
            aria-label={'Find symbol in cell ' + id}
            title={symbol + (fixed ? ' · Pinned' : ' · Linked to group ' + (group + 1))}
            onClick={() => open(true)}
          >
            <Search size={12} />
            <strong>{symbol}</strong>
          </button>
        ) : (
          <small className="fg-target">
            {widget === 'watchlist' ? '→ ' + groupSymbol(w, group) : 'PAPER'}
          </small>
        )}
        <span className="flex-space" />
        {items.length > 1 && (
          <IconButton
            label={isFull ? 'Restore grid' : 'Maximize cell ' + id}
            onClick={() => act.full(isFull ? null : id)}
          >
            {isFull ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </IconButton>
        )}
        <Menu className="icon-btn" label={'Cell ' + id + ' actions'} button={<Ellipsis size={16} />}>
          {(close) => (
            <>
              <span className="menu-label">
                Cell {id} · {items.length} of {maxCells}
              </span>
              {(['right', 'below'] as const).map((dir) => (
                <Item
                  key={dir}
                  disabled={items.length >= maxCells}
                  onClick={() => {
                    close()
                    act.full(null)
                    act.update(split(act.root, path, dir))
                  }}
                >
                  {dir === 'right' ? <Columns2 size={14} /> : <Rows2 size={14} />}
                  {dir === 'right' ? 'Add to right' : 'Add below'}
                </Item>
              ))}
              <Item
                disabled={!path}
                onClick={() => {
                  close()
                  act.full(null)
                  act.update(
                    editGrid(act.root, path.slice(0, -1), (n) =>
                      n.kind === 'cell' ? n : { ...n, a: n.b, b: n.a, ratio: 100 - n.ratio },
                    ),
                  )
                }}
              >
                <ArrowLeftRight size={14} />
                Swap with neighbor
              </Item>
              <hr />
              <Item
                disabled={items.length === 1}
                onClick={() => {
                  close()
                  act.full(null)
                  act.update(editGrid(act.root, path, () => null))
                }}
              >
                <Trash2 size={14} />
                Remove cell
              </Item>
            </>
          )}
        </Menu>
      </header>
      <div className="fg-content">
        {widget === 'chart' && (
          <OneChart
            pane={cell}
            symbol={symbol}
            classic={w.classic}
            linkControl={null}
            index={100 + id}
            source={source}
            quotes={quotes}
            compact={ctx.phone || (!isFull && items.length > 1)}
            expanded={isFull}
            change={change}
          />
        )}
        {widget === 'quote' && <QuoteView quote={q} symbol={symbol} loading={ctx.loading} />}
        {widget === 'watchlist' && (
          <GridWatchlist cell={cell} ctx={ctx} change={change} select={select} />
        )}
        {widget === 'options' && (
          <OptionDesk
            symbol={symbol}
            quote={q ?? null}
            source={source}
            asOf={source === 'demo' ? ctx.asOf : now()}
          />
        )}
        {widget === 'ladder' && (
          <PaperLadder key={symbol} symbol={symbol} ctx={ctx} quote={q} primary={primary.has(symbol)} />
        )}
        {(widget === 'positions' || widget === 'orders') && (
          <PaperTable
            section={widget === 'orders' ? 'Orders' : 'Positions'}
            controls={controls}
            quotes={quotes}
            onSelect={select}
          />
        )}
      </div>
      {act.editing && phoneSize && (
        <Grip
          className="fg-scale"
          label={'Cell ' + id + ' height'}
          axis="y"
          min={75}
          max={175}
          value={cell.phoneScale ?? 100}
          range={height}
          reset={100}
          preview={(value) => act.preview(value === null ? null : scale(value))}
          commit={(value) => act.update(scale(value))}
        />
      )}
      {search && (
        <SymbolSearch
          quotes={quotes}
          close={() => open(false)}
          onSelect={select}
          choices={ctx.universe}
        />
      )}
    </section>
  )
}

export function FlexibleGrid(props: Props) {
  const { w, source, universe, quotes } = props
  const [book, setBook, failed] = useStored('flex-grid.v1.' + source, (v) => readGrids(v, w.group))
  const [focus, full] = useState<number | null>(null)
  const [save, showSave] = useState(false)
  const [name, setName] = useState('')
  const [remove, confirmRemoval] = useState('')
  const [past, remember] = useState<Grid[]>([])
  const [future, forward] = useState<Grid[]>([])
  const [draft, preview] = useState<Grid | null>(null)
  const [editing, edit] = useState(false)
  const [selected, select] = useState<number | null>(null)
  const [dragged, drag] = useState<number | null>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const bounds = useBox(viewport)
  const compactDesk = bounds.width > 0 && bounds.width < 605
  const root = draft ?? book.layout
  const items = cells(root)
  const visible = focus === null ? items : items.filter((c) => c.id === focus)
  const extras = props.closeDate ? [] : extraSymbols(w, visible, universe)
  const extra = useQuery(quoteOptions(source, extras))
  const combined = new Map(quotes)
  if (!extra.error)
    for (const q of extra.data?.data ?? []) if (extras.includes(q.symbol)) combined.set(q.symbol, q)
  const ctx: Props = { ...props, quotes: combined, loading: props.loading || extra.isLoading }
  function clearGesture() {
    select(null)
    drag(null)
    preview(null)
  }
  function setFull(id: number | null) {
    clearGesture()
    full(id)
    if (id !== null) edit(false)
  }
  function update(next: Grid) {
    clearGesture()
    if (next === book.layout) return
    remember((old) => [...old.slice(-19), book.layout])
    forward([])
    setBook((old) => ({ ...old, layout: next }))
  }
  function history(back: boolean) {
    const stack = back ? past : future
    const previous = stack.at(-1)
    if (!previous) return
    setFull(null)
    if (back) {
      remember(stack.slice(0, -1))
      forward((old) => [...old, book.layout])
    } else {
      forward(stack.slice(0, -1))
      remember((old) => [...old, book.layout])
    }
    setBook((old) => ({ ...old, layout: previous }))
  }
  function move(id: number) {
    const origin = dragged ?? selected
    if (origin === null) select(id)
    else if (origin === id) clearGesture()
    else update(swapCells(root, origin, id))
  }
  const act: GridActions = {
    root,
    focus,
    full: setFull,
    update,
    preview,
    editing,
    selected,
    dragged,
    move,
    drag,
    compact: compactDesk,
    height: bounds.height,
  }
  const load = (next: Grid) => {
    setFull(null)
    viewport.current?.scrollTo(0, 0)
    update(next)
  }
  const [width, height] = dimensions(focus === null ? root : visible[0])
  const show = (
    node: Grid,
    path = '',
    dx = Math.max(bounds.width, width),
    dy = Math.max(bounds.height, height),
  ): ReactNode => {
    if (node.kind === 'cell')
      return <Gadget key={node.id} cell={node} path={path} act={act} ctx={ctx} primary={quotes} />
    if (focus !== null) {
      const side = cells(node.a).some((c) => c.id === focus) ? 'a' : 'b'
      return show(node[side], path + side)
    }
    const x = node.kind === 'right'
    const limits = splitBounds(node, x ? dx : dy)
    const tracks = limits.left + 'px ' + splitter + 'px minmax(0,1fr)'
    const style: CSSProperties = compactDesk
      ? {}
      : x
        ? { gridTemplateColumns: tracks, gridTemplateRows: 'minmax(0,1fr)' }
        : { gridTemplateRows: tracks, gridTemplateColumns: 'minmax(0,1fr)' }
    function sized(value: number) {
      return editGrid(root, path, () => ({ ...node, ratio: clampSize(value) }))
    }
    return (
      <div className={'fg-split fg-' + node.kind} style={style}>
        {show(node.a, path + 'a', x ? limits.left : dx, x ? dy : limits.left)}
        {!compactDesk && (
          <Grip
            className="fg-divider"
            label={(x ? 'Column' : 'Row') + ' divider ' + (path || 'main')}
            axis={x ? 'x' : 'y'}
            range={limits.range}
            value={limits.value}
            min={limits.min}
            max={limits.max}
            preview={(value) => preview(value === null ? null : sized(value))}
            commit={(value) => update(sized(value))}
          />
        )}
        {show(node.b, path + 'b', x ? limits.right : dx, x ? dy : limits.right)}
      </div>
    )
  }
  const duplicate = book.saved.some((s) => s.name.toLowerCase() === name.trim().toLowerCase())
  return (
    <section
      className="fg"
      aria-label="Flexible grid"
      data-editing={editing || undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !document.querySelector('.flyout,dialog[open],.ct-chart-pop')) {
          e.stopPropagation()
          setFull(null)
          edit(false)
        }
      }}
      data-full={focus !== null || items.length === 1 || undefined}
    >
      <div className="fg-bar">
        <Menu
          className="fg-chip"
          button={
            <>
              <Grid2x2 size={15} />
              Flexible Grid
              <ChevronDown size={12} />
            </>
          }
          label="Flexible grid layouts"
          align="left"
          width={237}
        >
          {(close) => (
            <>
              <span className="menu-label">Preset grids</span>
              {Object.entries(templates(w.group)).map(([title, next]) => (
                <Item
                  key={title}
                  onClick={() => {
                    close()
                    load(next)
                  }}
                >
                  <ChartCandlestick size={14} />
                  {title}
                </Item>
              ))}
              {book.saved.length > 0 && (
                <>
                  <hr />
                  <span className="menu-label">Saved grids</span>
                </>
              )}
              {book.saved.map((s) => (
                <div className="saved-layout" key={s.name}>
                  <Item
                    onClick={() => {
                      close()
                      load(s.layout)
                    }}
                  >
                    {s.name}
                  </Item>
                  <IconButton
                    label={'Delete grid ' + s.name}
                    onClick={() => {
                      close()
                      confirmRemoval(s.name)
                    }}
                  >
                    <Trash2 size={14} />
                  </IconButton>
                </div>
              ))}
              <p className="link-explainer">
                Use Edit grid to move, arrange or split cells. Choose a widget in each cell header.
                Select a link number to pin a symbol.
              </p>
            </>
          )}
        </Menu>
        {items.length > 1 && (
          <Menu
            label="Jump to grid cell"
            align="left"
            className="fg-chip fg-jump"
            button={
              <>
                {focus ? 'Cell ' + focus : items.length + ' cells'}
                <ChevronDown size={12} />
              </>
            }
          >
            {(close) => (
              <>
                <span className="menu-label">Jump to cell</span>
                {items.map((c) => (
                  <Item
                    key={c.id}
                    onClick={() => {
                      close()
                      if (focus !== null) full(c.id)
                      else {
                        const target = viewport.current?.querySelector<HTMLElement>(
                          '[data-grid-cell="' + c.id + '"]',
                        )
                        target?.scrollIntoView({ block: 'start', inline: 'nearest' })
                        target
                          ?.querySelector<HTMLButtonElement>('.fg-kind')
                          ?.focus({ preventScroll: true })
                      }
                    }}
                  >
                    {c.id} · {widgets[c.widget]} {recipients(c) ? '' : panelSymbol(w, c)}
                  </Item>
                ))}
              </>
            )}
          </Menu>
        )}
        {items.length === 1 && <span className="fg-count">1 cell</span>}
        <div className="flex-space" />
        <small>{ephemeral ? 'This tab only' : 'Saved on this device'}</small>
        <button
          type="button"
          className="fg-chip fg-edit"
          aria-label={editing ? 'Finish grid editing' : 'Edit grid'}
          aria-pressed={editing}
          onClick={() => {
            setFull(null)
            edit(!editing)
          }}
        >
          {editing ? <Check size={14} /> : <Pencil size={14} />}
          <span>{editing ? 'Done' : 'Edit grid'}</span>
        </button>
        <IconButton label="Undo grid change" disabled={!past.length} onClick={() => history(true)}>
          <RotateCcw size={14} />
        </IconButton>
        <button
          className="fg-chip"
          disabled={book.saved.length >= maxSaved}
          title={book.saved.length >= maxSaved ? 'Remove a saved grid first' : 'Save a named grid'}
          onClick={() => {
            setName('')
            showSave(true)
          }}
        >
          <Save size={14} />
          Save grid
        </button>
      </div>
      {editing && (
        <div className="fg-editbar">
          <Menu
            label="Arrange grid cells"
            className="fg-chip"
            align="left"
            button={
              <>
                <Grid2x2 size={14} />
                Arrange
                <ChevronDown size={13} />
              </>
            }
          >
            {(close) => (
              <>
                <span className="menu-label">Keep these cells</span>
                <Item
                  onClick={() => {
                    load(
                      arrangeGrid(
                        items,
                        Math.max(
                          1,
                          Math.min(
                            Math.floor(bounds.width / 295),
                            Math.round(
                              Math.sqrt((items.length * bounds.width) / Math.max(bounds.height, 1)),
                            ),
                          ),
                        ),
                      ),
                    )
                    close()
                  }}
                >
                  Fit to window
                </Item>
                {[1, 2, 3, 4]
                  .filter((n) => n <= items.length)
                  .map((n) => (
                    <Item
                      key={n}
                      onClick={() => {
                        load(arrangeGrid(items, n))
                        close()
                      }}
                    >
                      {n === 1 ? 'One column' : n + ' columns'}
                    </Item>
                  ))}
                <hr />
                <Item
                  disabled={items.length < 2}
                  onClick={() => {
                    load(rotateGrid(root))
                    close()
                  }}
                >
                  Rotate rows and columns
                </Item>
              </>
            )}
          </Menu>
          <button className="fg-chip" onClick={() => load(balanceGrid(root))}>
            Reset sizes
          </button>
          <span className="fg-help">
            {selected === null
              ? 'Drag a cell handle or select two cells to swap.'
              : 'Choose another cell to swap with cell ' + selected + '.'}
          </span>
          <IconButton label="Redo grid change" disabled={!future.length} onClick={() => history(false)}>
            <RotateCw size={14} />
          </IconButton>
        </div>
      )}
      {failed && (
        <div role="alert" className="fg-message">
          Grid changes could not be saved on this device.
        </div>
      )}
      {extra.error && (
        <div role="alert" className="fg-message">
          {extra.error.message}
        </div>
      )}
      <div className="fg-window" ref={viewport}>
        <div
          className="fg-layout"
          style={{ '--fg-width': width + 'px', '--fg-height': height + 'px' } as CSSProperties}
        >
          {show(root)}
        </div>
      </div>
      {save && (
        <Dialog title="Save flexible grid" close={() => showSave(false)}>
          <form
            className="modal-body fg-review"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim() || duplicate || book.saved.length >= maxSaved) return
              setBook((old) => ({ ...old, saved: [...old.saved, { name: name.trim(), layout: root }] }))
              showSave(false)
            }}
          >
            <label>
              Grid name
              <input
                data-focus
                required
                value={name}
                maxLength={36}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <p>
              {duplicate
                ? 'Choose a unique grid name.'
                : 'Saves the cell arrangement, widgets, intervals, pins and link groups. Linked symbols follow your workspace.'}
            </p>
            <p>
              {ephemeral
                ? 'This grid is kept in memory until you reload or leave this desk.'
                : 'Saved in this browser on this device.'}
            </p>
            <div className="actions">
              <button className="subtle" type="button" onClick={() => showSave(false)}>
                Cancel
              </button>
              <button className="action" disabled={!name.trim() || duplicate}>
                Save layout
              </button>
            </div>
          </form>
        </Dialog>
      )}
      {remove && (
        <Dialog title={'Delete “' + remove + '”?'} close={() => confirmRemoval('')}>
          <div className="modal-body fg-review">
            <p>Your current grid will stay open.</p>
            <div className="actions">
              <button className="subtle" onClick={() => confirmRemoval('')}>
                Cancel
              </button>
              <button
                className="action danger"
                onClick={() => {
                  setBook((old) => ({ ...old, saved: old.saved.filter((s) => s.name !== remove) }))
                  confirmRemoval('')
                }}
              >
                Delete saved grid
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}
