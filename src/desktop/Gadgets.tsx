import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  Activity,
  Layers,
  ListOrdered,
  ArrowDown,
  ArrowUp,
  ChartNoAxesColumn,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock3,
  Ellipsis,
  GripVertical,
  Maximize2,
  Minimize2,
  List,
  Newspaper,
  Mail,
  ListChecks,
  ChartSpline,
  NotebookPen,
  Pin,
  PinOff,
  Plus,
  Settings,
  Trash2,
  TrendingUp,
  WalletCards,
  ChartCandlestick,
  PanelTop,
  Landmark,
  Radio,
  Globe2,
} from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import { Dialog, IconButton, Item, Menu } from '../components/Core.tsx'
import { Panel } from '../components/Panel.tsx'
import {
  compact,
  now,
  percent,
  sessionLabel,
  signed,
  time,
  timestamp,
  tone,
  unitPrice,
} from '../lib/format.ts'
import { useStored, type Workspace, type Watchlist } from '../lib/store.ts'
import {
  addGadget,
  canAdd,
  kinds,
  listStats,
  maxGadgets,
  maxNotes,
  moveGadget,
  rankMovers,
  readGadgets,
  tapeLabels,
  types,
  type Gadget,
  type GadgetType,
} from './gadgetModel.ts'
import './gadgets.css'
import type { SidebarDesk } from './sidebarDesk.ts'

const TradingGadget = lazy(() => import('./TradingGadget.tsx'))
const TapeGadget = lazy(() => import('./TapeGadget.tsx'))
const FlashGadget = lazy(() => import('./FlashGadget.tsx'))
const FxDesk = lazy(() => import('../fx/FxDesk.tsx'))
const MessageCenter = lazy(() => import('../messages/MessageCenter.tsx'))
const ScoreGadget = lazy(() => import('./ScoreGadget.tsx'))

interface Props {
  desk: SidebarDesk
  onInspect: (s: string) => void
  w: Workspace
  source: Source
  list: Watchlist
  quotes: Map<string, Quote>
  onSelect: (s: string) => void
  loading: boolean
}
interface CardProps {
  item: Gadget
  ctx: Props
  update: (patch: Partial<Gadget>) => void
}
const icons = {
  chart: ChartCandlestick,
  dashboard: PanelTop,
  flash: Radio,
  fx: Globe2,
  prices: Layers,
  depth: ListOrdered,
  sales: Activity,
  account: Landmark,
  quote: WalletCards,
  list: List,
  leaders: TrendingUp,
  breadth: ChartNoAxesColumn,
  news: Newspaper,
  notes: NotebookPen,
  clock: Clock3,
  messages: Mail,
  scores: ListChecks,
  describe: ChartSpline,
}
const localTime = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
function MarketClock({ demo }: { demo: boolean }) {
  const [stamp, set] = useState(now)
  useEffect(() => {
    const timer = setInterval(() => set(now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <div className="sg-contents">
      <div className="sg-pair">
        <span>New York</span>
        <b>{time(stamp)} ET</b>
      </div>
      <div className="sg-pair">
        <span>Local</span>
        <b>{localTime.format(stamp * 1000)}</b>
      </div>
      <div className="sg-meta">
        {sessionLabel(stamp)} · {demo ? 'Wall clock, outside replay' : 'US equity schedule'}
      </div>
    </div>
  )
}

const NewsGadget = lazy(() => import('../research/NewsGadget.tsx'))

function QuoteInfo({ item, ctx, update }: CardProps) {
  const symbol = item.pin ?? ctx.w.symbol
  const candidate = ctx.quotes.get(symbol)
  const quote = candidate?.symbol === symbol ? candidate : undefined
  const change = percent(quote)
  return (
    <div className="sg-contents">
      <div className="sg-quote">
        <button onClick={() => ctx.onSelect(symbol)} title={'Open ' + symbol}>
          {symbol}
        </button>
        <b>{unitPrice(quote?.last)}</b>
        <span className={tone(change)}>{signed(change, '%')}</span>
        <IconButton
          label={item.pin ? 'Unpin quick quote' : 'Pin quick quote'}
          onClick={() => update({ pin: item.pin ? undefined : symbol })}
        >
          {item.pin ? <PinOff size={14} /> : <Pin size={14} />}
        </IconButton>
      </div>
      {quote ? (
        <>
          <dl className="sg-details">
            {!quote.closeDate && (
              <>
                <div>
                  <dt>Bid</dt>
                  <dd>{unitPrice(quote.bid)}</dd>
                </div>
                <div>
                  <dt>Ask</dt>
                  <dd>{unitPrice(quote.ask)}</dd>
                </div>
              </>
            )}
            <div>
              <dt>High</dt>
              <dd>{unitPrice(quote.high)}</dd>
            </div>
            <div>
              <dt>Low</dt>
              <dd>{unitPrice(quote.low)}</dd>
            </div>
            <div>
              <dt>Prev</dt>
              <dd>{unitPrice(quote.previousClose)}</dd>
            </div>
            <div>
              <dt>Vol</dt>
              <dd>{compact(quote.volume)}</dd>
            </div>
          </dl>
          <div className="sg-meta">
            {quote.closeDate ? 'Close · ' + quote.closeDate : timestamp(quote.lastTime)}
          </div>
        </>
      ) : (
        <div className="sg-meta">{ctx.loading ? 'Loading quote…' : 'No quote in this workspace.'}</div>
      )}
    </div>
  )
}

function ListGadget({ item, ctx, update }: CardProps) {
  const { quotes, w, list } = ctx
  const specific = w.watchlists.find((l) => l.name === item.list)
  const chosen = specific ?? list
  const { covered, up, flat, down } = listStats(chosen.symbols, quotes)
  const count = covered.length
  const rank = item.rank ?? 'Movers'
  const symbols =
    item.kind === 'leaders' ? rankMovers(covered, rank).map((x) => x.symbol) : chosen.symbols
  const label = types[item.kind]
  return (
    <>
      <div className="sg-pickers">
        <Menu
          label={'Choose list for ' + label}
          align="left"
          className="sg-picker"
          button={
            <>
              <span>{chosen.name}</span>
              <ChevronDown size={13} />
            </>
          }
        >
          {(close) => (
            <>
              <Item
                current={!specific}
                onClick={() => {
                  update({ list: undefined })
                  close()
                }}
              >
                Follow active watchlist
              </Item>
              <hr />
              {w.watchlists.map((l) => (
                <Item
                  key={l.name}
                  current={specific === l}
                  onClick={() => {
                    update({ list: l.name })
                    close()
                  }}
                >
                  {l.name}
                </Item>
              ))}
            </>
          )}
        </Menu>
        {item.kind === 'leaders' && (
          <Menu
            label="Rank movers"
            className="sg-picker"
            button={
              <>
                <span>{rank}</span>
                <ChevronDown size={13} />
              </>
            }
          >
            {(close) => (
              <>
                {(['Movers', 'Gainers', 'Losers'] as const).map((mode) => (
                  <Item
                    key={mode}
                    current={mode === rank}
                    onClick={() => {
                      update({ rank: mode })
                      close()
                    }}
                  >
                    {mode}
                  </Item>
                ))}
              </>
            )}
          </Menu>
        )}
      </div>
      {item.kind === 'breadth' ? (
        <div className="sg-contents">
          <div className="sg-ratio" aria-hidden="true">
            {!!count && (
              <>
                <i style={{ flex: up }} />
                <i style={{ flex: flat }} />
                <i style={{ flex: down }} />
              </>
            )}
          </div>
          <div className="sg-pair">
            <span className="positive">{up} Up</span>
            <span>{flat} Flat</span>
            <span className="negative">{down} Down</span>
          </div>
        </div>
      ) : (
        <div
          className="sg-focus-list"
          onKeyDown={(e) => {
            if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
            e.stopPropagation()
            e.preventDefault()
            const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
            const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
            const next = buttons[index + (e.key === 'ArrowDown' ? 1 : -1)]
            if (next) {
              next.focus()
              next.click()
            }
          }}
        >
          {symbols.map((s) => {
            const q = quotes.get(s)?.symbol === s ? quotes.get(s) : undefined
            const pct = percent(q)
            return (
              <button
                key={s}
                aria-pressed={s === w.symbol}
                onClick={() => ctx.onSelect(s)}
                title={q?.closeDate ? 'Close · ' + q.closeDate : timestamp(q?.lastTime)}
              >
                <strong>{s}</strong>
                <span>{unitPrice(q?.last)}</span>
                <span className={tone(pct)}>{signed(pct, '%')}</span>
              </button>
            )
          })}
          {!symbols.length && (
            <div className="sg-meta">
              {ctx.loading
                ? 'Loading…'
                : !chosen.symbols.length
                  ? 'Empty watchlist.'
                  : 'No qualifying moves.'}
            </div>
          )}
        </div>
      )}
      {item.kind !== 'list' && (
        <div className="sg-meta">
          {count}/{chosen.symbols.length} vs. previous close
        </div>
      )}
    </>
  )
}

function Content(props: CardProps) {
  const { item, ctx, update } = props
  switch (item.kind) {
    case 'fx':
      return <FxDesk compact />
    case 'flash':
      return (
        <FlashGadget
          key={ctx.source}
          w={ctx.w}
          source={ctx.source}
          desk={ctx.desk}
          quotes={ctx.quotes}
          list={ctx.list}
        />
      )
    case 'prices':
    case 'depth':
    case 'sales':
      if (ctx.source === 'public')
        return (
          <p className="sg-meta">
            Streaming depth and prints are unavailable with Public. Use the watchlist for quotes.
          </p>
        )
      return (
        <Suspense fallback={<span>Opening {types[item.kind]}…</span>}>
          <TapeGadget
            view={item.kind}
            source={ctx.source}
            symbol={ctx.w.symbol}
            symbols={ctx.list.symbols}
            onSelect={ctx.onSelect}
            quote={ctx.quotes.get(ctx.w.symbol)}
            asOf={ctx.desk.asOf}
          />
        </Suspense>
      )
    case 'account':
    case 'chart':
    case 'dashboard':
      return (
        <Suspense fallback={<span>Opening {types[item.kind]}…</span>}>
          <TradingGadget kind={item.kind} desk={ctx.desk} w={ctx.w} quotes={ctx.quotes} />
        </Suspense>
      )
    case 'scores':
    case 'describe':
      return (
        <Suspense fallback={<span>Opening daily analysis…</span>}>
          <ScoreGadget
            source={ctx.source}
            symbol={ctx.w.symbol}
            describe={item.kind === 'describe'}
            onInspect={ctx.onInspect}
          />
        </Suspense>
      )
    case 'messages':
      return (
        <Suspense fallback={<span>Loading messages…</span>}>
          <MessageCenter />
        </Suspense>
      )
    case 'quote':
      return <QuoteInfo {...props} />
    case 'notes':
      return (
        <div className="sg-notes">
          <textarea
            aria-label="Scratch pad note"
            autoComplete="off"
            spellCheck={false}
            maxLength={maxNotes}
            value={item.notes ?? ''}
            placeholder="Write a note…"
            onChange={(e) => update({ notes: e.target.value })}
          />
          <small>
            {ctx.source === 'demo' ? 'Stored on this browser' : 'Clears on reload'} ·{' '}
            {item.notes?.length ?? 0}/{maxNotes}
          </small>
        </div>
      )
    case 'news':
      if (ctx.source === 'public')
        return <p className="sg-meta">News is unavailable with Public market data.</p>
      return (
        <Suspense fallback={<span>Opening news…</span>}>
          <NewsGadget w={ctx.w} desk={ctx.desk} onSelect={ctx.onSelect} />
        </Suspense>
      )
    case 'clock':
      return <MarketClock demo={ctx.source === 'demo'} />
    default:
      return <ListGadget {...props} />
  }
}

export function Gadgets(ctx: Props) {
  const { w, source, list } = ctx
  const [items, set, failed] = useStored('gadgets.v1.' + source, readGadgets)
  const [manage, open] = useState(false)
  const [remove, confirm] = useState<number | null>(null)
  const [dragId, drag] = useState<number | null>(null)
  const [focused, focus] = useState<number | null>(null)
  const stack = useRef<HTMLDivElement>(null)
  const [preferred, size, sizeError] = useStored('gadgets.height.' + source, (n) =>
    typeof n === 'number' && Number.isInteger(n) && n >= 96 && n <= 4096 ? n : null,
  )
  const [bounds, measure] = useState({ room: 310, height: 300, actual: 220 })
  const dragHeight = useRef({ start: 0, from: 0 })
  const tall = items.some(
    (i) =>
      ['chart', 'dashboard', 'account', 'news', 'flash', 'fx', ...Object.keys(tapeLabels)].includes(
        i.kind,
      ) && !i.collapsed,
  )
  useLayoutEffect(() => {
    const strip = stack.current
    const parent = strip?.parentElement
    if (!strip || !parent) return
    const others = Array.from(parent.children).filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement && el !== strip && !el.classList.contains('watch-scroll'),
    )
    function check() {
      if (!parent || !strip) return
      const height = parent.clientHeight
      const fixed = others.reduce((n, el) => n + el.offsetHeight, 0)
      const room = Math.max(96, Math.min(4096, height - fixed - (height < 510 ? 44 : 80)))
      const actual = strip.offsetHeight
      measure((old) =>
        old.height === height && old.room === room && old.actual === actual
          ? old
          : { height, room, actual },
      )
    }
    const observer = new ResizeObserver(check)
    for (const el of [parent, strip, ...others]) observer.observe(el)
    check()
    return () => observer.disconnect()
  }, [items.length, tall, failed, sizeError])
  const clamp = (n: number) => Math.min(bounds.room, Math.max(96, Math.round(n)))
  const target = clamp(
    preferred ?? (tall ? Math.max(314, bounds.height * 0.38) : Math.min(420, bounds.height * 0.38)),
  )
  const [scrollEdges, edges] = useState(0)
  useEffect(() => {
    const strip = stack.current
    if (!strip) {
      edges(0)
      return
    }
    const check = () =>
      edges(
        (strip.scrollTop > 1 ? 1 : 0) |
          (strip.scrollHeight - strip.clientHeight > strip.scrollTop + 1 ? 2 : 0),
      )
    const resize = new ResizeObserver(check)
    resize.observe(strip)
    for (const child of strip.children) resize.observe(child)
    strip.addEventListener('scroll', check, { passive: true })
    check()
    return () => {
      resize.disconnect()
      strip.removeEventListener('scroll', check)
    }
  }, [items.length, focused])
  function step(direction: 1 | -1) {
    const strip = stack.current
    if (!strip) return
    // Stop at the next heading, or page through a single tall gadget.
    const end = strip.scrollTop + direction * Math.max(48, strip.clientHeight - 38)
    const positions = Array.from(strip.querySelectorAll<HTMLElement>('.sg-card'), (el) => el.offsetTop)
    strip.scrollTop =
      direction === 1
        ? Math.min(end, ...positions.filter((y) => y > strip.scrollTop + 1))
        : Math.max(end, ...positions.filter((y) => y < strip.scrollTop - 1))
  }
  const reveal = useRef<number | null>(null)
  useEffect(() => {
    if (reveal.current === null || manage) return
    const el = stack.current?.querySelector<HTMLElement>('[data-gadget-id="' + reveal.current + '"]')
    if (el && stack.current) stack.current.scrollTop = el.offsetTop
    reveal.current = null
  }, [items, manage, focused])
  function update(item: Gadget, patch: Partial<Gadget>) {
    set((prev) => prev.map((x) => (x.id === item.id ? { ...x, ...patch } : x)))
  }
  function add(kind: GadgetType) {
    const next = addGadget(items, kind, w.watchlists, list.name)
    if (next !== items) {
      reveal.current = next[next.length - 1].id
      set(next)
    }
  }
  function move(from: number, to: number) {
    focus(null)
    reveal.current = items[from]?.id ?? null
    set(moveGadget(items, from, to))
  }
  function discard(id: number) {
    focus(null)
    confirm(null)
    set((prev) => prev.filter((x) => x.id !== id))
  }
  function requestDelete(item: Gadget) {
    if (item.kind === 'notes' && item.notes) confirm(item.id)
    else discard(item.id)
  }
  const detail = (item: Gadget) =>
    ['scores', 'describe', ...Object.keys(tapeLabels)].includes(item.kind)
      ? w.symbol
      : item.kind === 'quote'
        ? (item.pin ?? w.symbol)
        : ['list', 'leaders', 'breadth'].includes(item.kind)
          ? (w.watchlists.find((l) => l.name === item.list)?.name ?? list.name)
          : ''
  const allCollapsed = items.length > 0 && items.every((x) => x.collapsed)
  return (
    <>
      {!!items.length && (
        <div
          role="separator"
          tabIndex={0}
          className="sg-height"
          aria-label="Gadget stack height"
          aria-orientation="horizontal"
          aria-valuemin={96}
          aria-valuemax={bounds.room}
          aria-valuenow={target}
          aria-valuetext={target + ' pixels maximum'}
          title="Resize gadgets · Drag or use arrow keys. Double-click to reset."
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.preventDefault()
            dragHeight.current = { start: e.clientY, from: bounds.actual }
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
            size(clamp(dragHeight.current.from + dragHeight.current.start - e.clientY))
          }}
          onDoubleClick={() => size(null)}
          onKeyDown={(e) => {
            if (!['ArrowUp', 'ArrowDown', 'Home', 'End', 'Enter'].includes(e.key)) return
            e.preventDefault()
            e.stopPropagation()
            if (e.key === 'Enter') size(null)
            else if (e.key === 'Home') size(96)
            else if (e.key === 'End') size(bounds.room)
            else
              size(
                clamp(
                  (preferred === null ? bounds.actual : target) +
                    (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 40 : 10),
                ),
              )
          }}
        />
      )}
      <div className="list-info sg-controls">
        <span>{list.symbols.length} symbols</span>
        {scrollEdges ? (
          <div className="sg-scroll-controls">
            <IconButton label="Scroll gadgets up" disabled={!(scrollEdges & 1)} onClick={() => step(-1)}>
              <ChevronUp size={15} />
            </IconButton>
            <IconButton
              label="Scroll gadgets down"
              disabled={!(scrollEdges & 2)}
              onClick={() => step(1)}
            >
              <ChevronDown size={15} />
            </IconButton>
          </div>
        ) : (
          <span className="key-tip">
            <kbd>↑</kbd>
            <kbd>↓</kbd> Switch
          </span>
        )}
        <Menu
          label="Add gadget"
          className="sg-add"
          button={
            <>
              <Plus size={14} />
              Gadgets
            </>
          }
        >
          {(close) => (
            <>
              <span className="menu-label">
                Add gadget · {items.length}/{maxGadgets}
              </span>
              {kinds.map((kind) => {
                const Icon = icons[kind]
                const available = canAdd(items, kind)
                return (
                  <Item
                    key={kind}
                    disabled={!available}
                    onClick={() => {
                      add(kind)
                      close()
                    }}
                  >
                    <Icon size={15} />
                    {types[kind]}
                    {!available && <small>{items.length === maxGadgets ? 'Full' : 'Added'}</small>}
                  </Item>
                )
              })}
              {!!items.length && (
                <>
                  <hr />
                  <Item
                    onClick={() => {
                      set(items.map((i) => ({ ...i, collapsed: !allCollapsed })))
                      close()
                    }}
                  >
                    {allCollapsed ? 'Expand all gadgets' : 'Collapse all gadgets'}
                  </Item>
                  <Item
                    onClick={() => {
                      open(true)
                      close()
                    }}
                  >
                    <Settings size={14} />
                    Customize gadgets
                  </Item>
                </>
              )}
            </>
          )}
        </Menu>
        {!!items.length && (
          <IconButton label="Customize gadgets" onClick={() => open(true)}>
            <Settings size={14} />
          </IconButton>
        )}
      </div>
      {(failed || sizeError) && (
        <span className="sg-error" role="status">
          Unable to save gadgets.
        </span>
      )}
      {!!items.length && (
        <div
          className="sg-stack"
          role="region"
          aria-label="Sidebar gadgets"
          data-focused={focused !== null || undefined}
          ref={stack}
          style={
            {
              maxHeight: focused === null ? target : '100%',
              '--sg-height': (focused === null ? target : bounds.actual) + 'px',
            } as CSSProperties
          }
        >
          {items.map((item, index) => {
            if (focused !== null && focused !== item.id) return null
            const title = types[item.kind]
            return (
              <section key={item.id} data-gadget-id={item.id} className="sg-card" aria-label={title}>
                <div className="sg-head">
                  <button
                    aria-expanded={!item.collapsed}
                    aria-label={(item.collapsed ? 'Expand ' : 'Collapse ') + title}
                    onClick={() => {
                      focus(null)
                      if (item.collapsed) reveal.current = item.id
                      update(item, { collapsed: !item.collapsed })
                    }}
                  >
                    {item.collapsed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                    <b>{title}</b>
                    {item.collapsed && <span>{detail(item)}</span>}
                  </button>
                  {!item.collapsed && (
                    <IconButton
                      label={(focused === item.id ? 'Restore ' : 'Maximize ') + title + ' gadget'}
                      onClick={() => {
                        reveal.current = item.id
                        focus(focused === item.id ? null : item.id)
                      }}
                    >
                      {focused === item.id ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
                    </IconButton>
                  )}
                  <Menu
                    label={title + ' gadget actions'}
                    className="icon-btn"
                    button={<Ellipsis size={16} />}
                  >
                    {(close) => (
                      <>
                        <Item
                          disabled={!index}
                          onClick={() => {
                            move(index, index - 1)
                            close()
                          }}
                        >
                          <ArrowUp size={15} />
                          Move up
                        </Item>
                        <Item
                          disabled={index === items.length - 1}
                          onClick={() => {
                            move(index, index + 1)
                            close()
                          }}
                        >
                          <ArrowDown size={15} />
                          Move down
                        </Item>
                        <Item
                          onClick={() => {
                            requestDelete(item)
                            close()
                          }}
                        >
                          <Trash2 size={15} />
                          Remove gadget
                        </Item>
                      </>
                    )}
                  </Menu>
                </div>
                {!item.collapsed && (
                  <Panel name={title}>
                    <Content item={item} ctx={ctx} update={(patch) => update(item, patch)} />
                  </Panel>
                )}
              </section>
            )
          })}
        </div>
      )}
      {manage && (
        <Dialog title="Customize gadgets" close={() => open(false)}>
          <div className="modal-body sg-dialog">
            <p>
              {items.length
                ? 'Drag rows or use the arrows to change the order.'
                : 'Add gadgets with the + button below the watchlist.'}
            </p>
            <div className="sg-manager-list">
              {items.map((item, index) => {
                const title = types[item.kind]
                return (
                  <div
                    className="sg-manager-row"
                    key={item.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData('text/plain', String(item.id))
                      drag(item.id)
                    }}
                    onDragEnd={() => drag(null)}
                    onDragOver={(e) => {
                      if (dragId !== null) e.preventDefault()
                    }}
                    onDrop={(e) => {
                      e.preventDefault()
                      move(
                        items.findIndex((x) => x.id === dragId),
                        index,
                      )
                      drag(null)
                    }}
                  >
                    <GripVertical size={15} />
                    <button
                      aria-label={(item.collapsed ? 'Expand ' : 'Collapse ') + title}
                      aria-expanded={!item.collapsed}
                      onClick={() => update(item, { collapsed: !item.collapsed })}
                    >
                      {item.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                      <span>
                        {title}
                        <small>{detail(item)}</small>
                      </span>
                    </button>
                    <IconButton
                      disabled={!index}
                      label={'Move ' + title + ' up'}
                      onClick={() => move(index, index - 1)}
                    >
                      <ArrowUp size={15} />
                    </IconButton>
                    <IconButton
                      disabled={index === items.length - 1}
                      label={'Move ' + title + ' down'}
                      onClick={() => move(index, index + 1)}
                    >
                      <ArrowDown size={15} />
                    </IconButton>
                    <IconButton label={'Remove ' + title} onClick={() => requestDelete(item)}>
                      <Trash2 size={14} />
                    </IconButton>
                  </div>
                )
              })}
            </div>
            <div className="actions">
              <button className="action" onClick={() => open(false)}>
                Done
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {remove !== null && (
        <Dialog title="Remove scratch pad?" close={() => confirm(null)}>
          <div className="modal-body">
            <p>Removing this scratch pad also deletes its note.</p>
            <div className="actions">
              <button className="action" data-focus onClick={() => confirm(null)}>
                Keep note
              </button>
              <button className="action" onClick={() => discard(remove)}>
                Delete note
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}
