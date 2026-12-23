import {
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { CircleDollarSign, X } from 'lucide-react'
import type { Quote, Source } from '../../shared/model.ts'
import { isSymbol } from '../../shared/symbols.ts'
import { ChartAlert, type AlertSeed } from '../desktop/SymbolActions.tsx'
import type { StageQuote } from '../components/Paper.tsx'
import type { AlertRule } from '../journal/state.ts'
import { unitPrice } from '../lib/format.ts'
import type { PaperBook } from './engine.ts'
import { Panel } from '../components/Panel.tsx'
import type { PanePositions } from './chartPositions.ts'
import {
  canStageSymbol,
  chartLevels,
  chartPrice,
  defaults,
  MAX_CHART_LEVELS,
  typedPrice,
  type ChartLayers,
  type PaperChartLine,
} from './chartLevels.ts'
import '../components/paperChart.css'

const PaperPositions = lazy(() => import('./PaperPositions.tsx'))

// Read only the simulated book. The chart can request a draft or alert review.
// Submission, replacement and account connections stay outside this interface.
type ChartDesk = {
  paper: { book: PaperBook; asOf: number }
  alerts: readonly AlertRule[]
  stage: (draft: StageQuote) => void
}
export const ChartTrading = createContext<ChartDesk | undefined>(undefined)
export type { PaperChartLine } from './chartLevels.ts'
interface Anchor {
  symbol: string
  source: Source
  document: Document
  x?: number
  y?: number
  price: number | null
}
const layers = [
  ['basis', 'Position basis'],
  ['limits', 'Working limits'],
  ['stops', 'Stop triggers'],
  ['alerts', 'Price alerts'],
] as const

function PriceMenu({
  anchor,
  close,
  visible,
  change,
  lines,
  stage,
  alert,
  free,
  positions,
  setPositions,
}: {
  quote: Quote | null
  anchor: Anchor
  close: () => void
  visible: ChartLayers
  change: (v: ChartLayers) => void
  lines: PaperChartLine[]
  stage: (v: StageQuote) => void
  alert?: (v: AlertSeed, owner: Document) => void
  free: number
  positions: PanePositions
  setPositions: (mode: PanePositions) => void
}) {
  const { symbol, document: owner } = anchor
  const input = useRef<HTMLInputElement>(null)
  const popup = useRef<HTMLDialogElement>(null)
  const restore = useRef(true)
  const title = useId()
  const [text, edit] = useState(anchor.price === null ? '' : String(anchor.price))
  const price = typedPrice(text)
  const stock = canStageSymbol(symbol)
  useLayoutEffect(() => {
    const view = owner.defaultView
    const node = popup.current
    if (!view || !node) return
    const origin = owner.activeElement
    const area = view.visualViewport
    function place() {
      if (!view || !node) return
      const height = area?.height ?? view.innerHeight
      const width = area?.width ?? view.innerWidth
      const dx = area?.offsetLeft ?? 0,
        dy = area?.offsetTop ?? 0
      node.style.maxHeight = Math.max(84, height - 16) + 'px'
      node.style.maxWidth = Math.max(140, width - 16) + 'px'
      const left = anchor.x ?? dx + width / 2 - node.offsetWidth / 2
      const top = anchor.y ?? dy + height / 2 - node.offsetHeight / 2
      node.style.left = Math.max(dx + 8, Math.min(left, dx + width - node.offsetWidth - 8)) + 'px'
      node.style.top = Math.max(dy + 8, Math.min(top, dy + height - node.offsetHeight - 8)) + 'px'
    }
    node.showModal()
    place()
    if (anchor.price === null) {
      input.current?.focus({ preventScroll: true })
      input.current?.select()
    }
    const observer = new view.ResizeObserver(place)
    observer.observe(node)
    view.addEventListener('resize', place)
    view.addEventListener('pagehide', close)
    area?.addEventListener('resize', place)
    area?.addEventListener('scroll', place)
    return () => {
      observer.disconnect()
      view.removeEventListener('resize', place)
      view.removeEventListener('pagehide', close)
      area?.removeEventListener('resize', place)
      area?.removeEventListener('scroll', place)
      node.close()
      if (
        restore.current &&
        origin?.isConnected &&
        'focus' in origin &&
        typeof origin.focus === 'function'
      )
        origin.focus({ preventScroll: true })
    }
  }, [anchor, owner, close])

  function order(side: StageQuote['side']) {
    if (!price || !stock || owner.hidden) return
    restore.current = false
    close()
    stage({ side, price, symbol })
  }
  function seed(direction: AlertSeed['direction']) {
    if (!price || !alert || owner.hidden) return
    close()
    alert({ price, direction, symbol }, owner)
  }

  return createPortal(
    <dialog
      ref={popup}
      className="modal paper-chart-menu"
      aria-labelledby={title}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        close()
      }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) close()
      }}
    >
      <div>
        <div className="dialog-title">
          <h2 id={title}>{symbol} · Paper levels</h2>
          <button className="icon-btn" aria-label="Close paper levels" onClick={close}>
            <X size={15} />
          </button>
        </div>
        <div className="paper-chart-body">
          <label className="paper-chart-price">
            Chart price
            <input
              ref={input}
              value={text}
              inputMode="decimal"
              autoComplete="off"
              placeholder="Enter price"
              maxLength={16}
              aria-invalid={!!text && !price}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          {text && !price && <p role="alert">Use a positive price with up to four decimals.</p>}
          {stock ? (
            <>
              <div className="paper-chart-choices">
                <button className="paper-chart-buy" disabled={!price} onClick={() => order('buy')}>
                  Stage buy limit
                </button>
                <button className="paper-chart-sell" disabled={!price} onClick={() => order('sell')}>
                  Stage sell limit
                </button>
              </div>
              <p>{free} sh available to sell · Review and confirm in the paper ticket.</p>
            </>
          ) : (
            <p>Paper orders require a stock or ETF.</p>
          )}
          {alert && (
            <div className="paper-chart-choices">
              <button disabled={!price} onClick={() => seed('above')}>
                Alert above
              </button>
              <button disabled={!price} onClick={() => seed('below')}>
                Alert below
              </button>
            </div>
          )}
          <fieldset>
            <legend>On this chart</legend>
            <div className="paper-chart-choices">
              {layers.map(([key, label]) => (
                <label key={key}>
                  <input
                    type="checkbox"
                    checked={visible[key]}
                    onChange={(e) => change({ ...visible, [key]: e.target.checked })}
                  />
                  {label}
                </label>
              ))}
            </div>
            <label className="paper-positions-mode">
              Position pills
              <select
                aria-label="Position pills"
                value={positions}
                onChange={(e) => setPositions(e.target.value as PanePositions)}
              >
                <option value="off">Off</option>
                <option value="shares">Paper shares</option>
                <option value="options">Paper options</option>
                <option value="all">Shares and options</option>
              </select>
            </label>
          </fieldset>
          {!!lines.length && (
            <div className="paper-chart-list" aria-label="Visible paper levels">
              {lines.slice(0, MAX_CHART_LEVELS).map((line) => (
                <button
                  key={line.price}
                  onClick={() => edit(String(line.price))}
                  aria-label={'Use ' + unitPrice(line.price) + ' · ' + line.title}
                >
                  <span style={{ color: line.color }}>{line.title}</span>
                  <strong>{unitPrice(line.price)}</strong>
                </button>
              ))}
            </div>
          )}
          {lines.length > MAX_CHART_LEVELS && (
            <p>
              Showing {MAX_CHART_LEVELS} of {lines.length} levels. Hide a layer to see more.
            </p>
          )}
        </div>
      </div>
    </dialog>,
    owner.body,
  )
}

export function useChartTrading(
  symbol: string,
  quote: Quote | null,
  owner?: Document | null,
  replaying = false,
  beforeStage?: () => void,
) {
  const desk = useContext(ChartTrading)
  const alert = useContext(ChartAlert)
  const book = desk?.paper.book
  const source = book?.source
  const enabled = !!desk && !replaying && isSymbol(symbol)
  const [visible, setVisible] = useState<ChartLayers>(defaults)
  const [positionMode, choosePositions] = useState<PanePositions>('off')
  const [anchor, setAnchor] = useState<Anchor | null>(null)
  const close = useCallback(() => setAnchor(null), [])
  const scope = enabled && anchor && anchor.source === source && anchor.symbol === symbol ? anchor : null
  useEffect(() => {
    if (anchor && !scope) close()
  }, [scope, anchor, close])
  const alerts = desk?.alerts
  const all = useMemo(
    () => (enabled && book ? chartLevels(book, alerts ?? [], symbol, visible) : []),
    [enabled, book, alerts, symbol, visible],
  )
  const lines = useMemo(() => all.slice(0, MAX_CHART_LEVELS), [all])
  const open = useCallback(
    (price: number, x?: number, y?: number, target?: Document) => {
      const value = chartPrice(price)
      if (!enabled || !source || !value) return false
      const document = target ?? owner ?? window.document
      if (document.hidden || !document.defaultView || document.defaultView.closed) return false
      setAnchor({
        document,
        symbol,
        source,
        x: Number.isFinite(x) ? x : undefined,
        y: Number.isFinite(y) ? y : undefined,
        price: value,
      })
      return true
    },
    [owner, enabled, symbol, source],
  )
  const held = book?.positions.find((p) => p.symbol === symbol)
  const free = held ? held.quantity - held.reserved : 0
  const settingsControl =
    enabled && source ? (
      <button
        type="button"
        className="paper-chart-button"
        title={'Paper levels and orders · ' + symbol}
        aria-label="Paper levels and orders"
        aria-haspopup="dialog"
        aria-expanded={!!scope}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect()
          setAnchor({
            symbol,
            source,
            document: e.currentTarget.ownerDocument,
            x: rect.left,
            y: rect.bottom + 5,
            price: null,
          })
        }}
      >
        <CircleDollarSign size={14} />
      </button>
    ) : null
  const menu =
    scope && desk ? (
      <PriceMenu
        quote={quote}
        anchor={scope}
        close={close}
        visible={visible}
        positions={positionMode}
        setPositions={choosePositions}
        change={setVisible}
        lines={all}
        free={free}
        alert={alert}
        stage={(draft) => {
          beforeStage?.()
          desk.stage(draft)
          if (scope.document !== window.document) window.focus()
        }}
      />
    ) : null
  const positions =
    enabled && desk && book && positionMode !== 'off' ? (
      <Panel
        name="Paper positions"
        scope={symbol}
        owner={owner ?? undefined}
        close={() => choosePositions('off')}
      >
        <PaperPositions
          key={symbol + '/' + book.source + '/' + positionMode}
          mode={positionMode}
          symbol={symbol}
          book={book}
          quote={quote}
          clock={desk.paper.asOf}
          hide={() => choosePositions('off')}
        />
      </Panel>
    ) : null
  return { enabled, open, settingsControl, menu, lines, positions }
}
