import { marketName } from '../../shared/model.ts'
import { Suspense, useEffect, useLayoutEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDown, ArrowUp, Search, Settings2 } from 'lucide-react'
import { names } from '../../shared/symbols.ts'
import { compact, percent, signed, timestamp, tone, unitPrice } from '../lib/format.ts'
import { panelSymbol, useStored, type Workspace } from '../lib/store.ts'
import { orderNames } from '../broker/presentation.ts'
import { Underlying } from '../desktop/Navigation.tsx'
import { Dialog, IconButton, SymbolSearch } from './Core.tsx'
import { WindowLink, type DeskWindow, type WindowChange } from './ChartWindows.tsx'
import { Ticket, type PaperProps, type StageQuote } from './Paper.tsx'
import { OptionDesk } from './Desk.tsx'
import { OrderGadgetScope, ViewDocument } from './viewDocument.ts'
import './orderGadget.css'

interface Props extends PaperProps {
  item: DeskWindow
  w: Workspace
  change: WindowChange
  asOf: number
  available: boolean
  onMonitor: () => void
}
const metrics = [
  'Change %',
  'Previous',
  'Open',
  'High',
  'Low',
  'Volume',
  'Bid size',
  'Ask size',
  'Last trade',
] as const
type Metric = (typeof metrics)[number]
const defaults: Metric[] = ['Change %', 'Previous', 'Volume', 'Last trade']
function readMetrics(input: unknown): Metric[] {
  if (!Array.isArray(input)) return defaults
  const values = [...new Set(input.filter((v): v is Metric => metrics.includes(v)))]
  return values.length ? values : defaults
}
function QuoteFields({
  chosen,
  save,
  close,
}: {
  chosen: Metric[]
  save: (value: Metric[]) => void
  close: () => void
}) {
  const [fields, set] = useState(chosen)
  function move(i: number, d: number) {
    const next = fields.slice()
    next.splice(i + d, 0, ...next.splice(i, 1))
    set(next)
  }
  return (
    <Dialog title="Quote details" close={close}>
      <div className="modal-body gadget-fields">
        {[...fields, ...metrics.filter((f) => !fields.includes(f))].map((f, i) => {
          const enabled = fields.includes(f)
          return (
            <div key={f}>
              <label>
                <input
                  type="checkbox"
                  checked={enabled}
                  disabled={enabled && fields.length === 1}
                  onChange={() => set(enabled ? fields.filter((v) => v !== f) : [...fields, f])}
                />
                {f}
              </label>
              {enabled && (
                <>
                  <IconButton label={'Move ' + f + ' up'} disabled={i === 0} onClick={() => move(i, -1)}>
                    <ArrowUp size={14} />
                  </IconButton>
                  <IconButton
                    label={'Move ' + f + ' down'}
                    disabled={i === fields.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown size={14} />
                  </IconButton>
                </>
              )}
            </div>
          )
        })}
        <footer className="window-actions">
          <button type="button" onClick={() => set(defaults)}>
            Default fields
          </button>
          <button
            type="button"
            onClick={() => {
              save(fields)
              close()
            }}
          >
            Apply quote details
          </button>
        </footer>
      </div>
    </Dialog>
  )
}

function Gadget({
  item,
  w,
  change,
  asOf,
  available,
  source,
  quotes,
  controls,
  onMonitor,
  onSelect,
}: Props) {
  const { page, inline, close } = item
  const symbol = panelSymbol(w, item.pane)
  const observation = quotes.get(symbol)
  const quote = observation?.symbol === symbol ? observation : undefined
  const [search, find] = useState(false)
  const [options, showOptions] = useState(false)
  const [ladder, setLadder] = useState(false)
  const [staged, stage] = useState<StageQuote>()
  const [note, notify] = useState('')
  const [edit, configure] = useState(false)
  const [chosen, save, failed] = useStored('gadget.detail', readMetrics)
  const [paused, pause] = useState(document.hidden)
  const [dates, setDates] = useState<Record<string, string>>({})
  useLayoutEffect(() => {
    if (inline) return
    page.documentElement.dataset.skin = w.classic ? 'classic' : 'current'
    page.title = symbol + ' · Paper order gadget · Orbit'
  }, [inline, page, symbol, w.classic])
  useEffect(() => {
    const check = () => pause(document.hidden)
    document.addEventListener('visibilitychange', check)
    return () => document.removeEventListener('visibilitychange', check)
  }, [])
  useEffect(() => {
    if (!note) return
    const clear = setTimeout(() => notify(''), 6500)
    return () => clearTimeout(clear)
  }, [note])
  function desk(action: () => void) {
    if (inline) close()
    window.focus()
    action()
  }
  const position = controls.book.positions.find((p) => p.symbol === symbol)
  const working = controls.book.orders.filter((o) => o.symbol === symbol && o.status === 'working')
  const queued = controls.book.orders.filter((o) => o.symbol === symbol && o.status === 'queued')
  const values: Record<Metric, string> = {
    'Change %': signed(percent(quote), '%'),
    Previous: unitPrice(quote?.previousClose),
    Open: unitPrice(quote?.open),
    High: unitPrice(quote?.high),
    Low: unitPrice(quote?.low),
    Volume: compact(quote?.volume),
    'Bid size': compact(quote?.bidSize),
    'Ask size': compact(quote?.askSize),
    'Last trade': quote?.closeDate ? 'Close · ' + quote.closeDate : timestamp(quote?.lastTime),
  }
  return (
    <div className="order-gadget" data-source={source} data-inline={inline || undefined}>
      <header className="gadget-bar">
        <button type="button" aria-label="Find gadget symbol" onClick={() => find(true)}>
          <Search size={14} /> <strong>{symbol}</strong>
        </button>
        <WindowLink item={item} w={w} change={(data) => change(item, data)} label="Order gadget link" />
        <span>{source === 'demo' ? 'Demo' : marketName(source)} · Paper only</span>
        {!inline && (
          <button type="button" onClick={() => window.focus()}>
            Show desk
          </button>
        )}
        {!inline && (
          <button type="button" onClick={close}>
            Close gadget
          </button>
        )}
      </header>
      <Underlying
        symbol={symbol}
        q={paused ? undefined : quote}
        source={source}
        asOf={asOf}
        stage={(intent) => {
          showOptions(false)
          setLadder(false)
          stage(intent)
        }}
      />
      <div className="gadget-tabs">
        <button type="button" aria-pressed={!options} onClick={() => showOptions(false)}>
          Underlying
        </button>
        <button type="button" aria-pressed={options} onClick={() => showOptions(true)}>
          Options
        </button>
        <button type="button" title="Open paper orders on the desk" onClick={() => desk(onMonitor)}>
          Orders ({working.length + queued.length})
        </button>
        <button type="button" onClick={() => desk(() => onSelect(symbol))}>
          Chart
        </button>
      </div>
      {paused && <div role="status">Show the main desk to resume updates and paper orders.</div>}
      {note && <div role="status">{note}</div>}
      {!quote && !paused && (
        <div role="status">
          No current quote for {symbol}. Select a different symbol or check your feed.
        </div>
      )}
      <div className="gadget-equity" hidden={options}>
        <div className="gadget-details">
          <header>
            <strong>{names[symbol] ?? symbol}</strong>
            <IconButton label="Configure quote details" onClick={() => configure(true)}>
              <Settings2 size={15} />
            </IconButton>
          </header>
          <dl>
            {chosen.map((f) => (
              <div key={f}>
                <dt>{f}</dt>
                <dd className={f === 'Change %' ? tone(percent(quote)) : ''}>{values[f]}</dd>
              </div>
            ))}
          </dl>
          {failed && <div role="status">Quote layout could not be saved.</div>}
          <header>Paper position</header>
          <dl>
            <div>
              <dt>Shares</dt>
              <dd>{position?.quantity ?? 0}</dd>
            </div>
            <div>
              <dt>Available</dt>
              <dd>{(position?.quantity ?? 0) - (position?.reserved ?? 0)}</dd>
            </div>
          </dl>
          <header>
            Working orders · {working.length}
            {queued.length > 0 && ' · ' + queued.length + ' queued'}
          </header>
          {!working.length && !queued.length ? (
            <p>No working paper orders for {symbol}.</p>
          ) : (
            <dl>
              {[...working, ...queued].map((o) => (
                <div key={o.id}>
                  <dt>
                    {o.status === 'queued' && 'Queued · '}
                    {o.side.toUpperCase()} {o.quantity} · {orderNames[o.type]}
                  </dt>
                  <dd>{o.type === 'market' ? 'MKT' : unitPrice(o.limitPrice ?? o.stopPrice)}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <div className="ticket-wrap gadget-ticket">
          <Ticket
            source={source}
            quotes={quotes}
            controls={controls}
            onSelect={onSelect}
            symbol={symbol}
            asOf={asOf}
            available={available && !!quote && !paused}
            staged={staged}
            onConsumed={() => stage(undefined)}
            floating={false}
            ladder={ladder}
            ladderStreamSymbol={options ? null : w.symbol}
            onMode={setLadder}
            shortcutsEnabled={!options}
            onHide={close}
            onMonitor={() => desk(onMonitor)}
            notify={notify}
          />
        </div>
      </div>
      {options && (
        <div className="gadget-chain">
          <Suspense fallback={<div role="status">Opening option chain…</div>}>
            <OptionDesk
              key={symbol}
              symbol={symbol}
              quote={quote ?? null}
              source={source}
              asOf={asOf}
              expiration={dates[symbol]}
              onExpiration={(date) => setDates((old) => ({ ...old, [symbol]: date }))}
            />
          </Suspense>
        </div>
      )}
      {search && (
        <SymbolSearch
          quotes={quotes}
          onSelect={(pinned) => change(item, { pinned })}
          close={() => find(false)}
        />
      )}
      {edit && <QuoteFields chosen={chosen} save={save} close={() => configure(false)} />}
    </div>
  )
}

export default function OrderGadget(props: Props) {
  const { item } = props
  const content = (
    <ViewDocument.Provider value={item.page}>
      <OrderGadgetScope.Provider value={true}>
        <Gadget {...props} />
      </OrderGadgetScope.Provider>
    </ViewDocument.Provider>
  )
  return item.inline ? (
    <Dialog title="Paper order gadget" wide close={item.close}>
      {content}
    </Dialog>
  ) : (
    createPortal(content, item.page.body)
  )
}
