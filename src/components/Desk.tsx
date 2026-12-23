import { ChartAlert } from '../desktop/SymbolActions.tsx'
import { loadPanel } from './loadPanel.tsx'
import { lazy, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ChartSpline,
  ExternalLink,
  History,
  SlidersHorizontal,
  Square,
  Columns2,
  Rows2,
  Rows3,
  PanelsRightBottom,
  Grid2x2,
  ChevronDown,
  ChevronUp,
  NotepadText,
  PinOff,
  BellPlus,
} from 'lucide-react'
import type { Bar, Quote, Source } from '../../shared/model.ts'
import { ChartPane } from '../charts/ChartPane.tsx'
import { useBars } from '../lib/data.ts'
import { type Layout, type Pane, type Workspace, layouts, panelSymbol, useStored } from '../lib/store.ts'
import { barDay, compact, percent, unitPrice, signed, tone, valid, change } from '../lib/format.ts'
import type { HeaderConfig } from '../desktop/headerModel.ts'
import { Menu, Item, IconButton, Sparkline, dataDay, lastSession } from './Core.tsx'
import { GroupPicker } from './GroupPicker.tsx'
import { PaperTable, type PaperProps } from './Paper.tsx'

import { chartCounts, planCharts, readPaneSetup, resizeBand, type Seam } from '../desktop/chartLayout.ts'
import { Grip, useBox } from '../desktop/ChartSizing.tsx'

import { Panel } from './Panel.tsx'

const ChartSetup = lazy(async () => ({
  default: (await import('../desktop/ChartSetup.tsx')).ChartSetup,
}))
const empty: Bar[] = []
const icons = [Square, Columns2, Rows2, PanelsRightBottom, Grid2x2, Rows3]
export function LayoutMenu({
  layout,
  analyze,
  onFlexible,
  onWall,
  wall,
  setup,
  flexible,
  onChange,
  detach,
}: {
  analyze: (label: 'Product Depth' | 'thinkBack') => void
  detach?: () => void
  onFlexible?: () => void
  onWall?: () => void
  wall?: boolean
  setup: () => void
  flexible?: boolean
  layout: Layout
  onChange: (value: Layout) => void
}) {
  const Icon = icons[layouts.indexOf(layout)]
  return (
    <Menu
      label="Chart layout"
      className="tool-chip"
      button={
        <>
          <Icon size={15} />
          <span>{wall ? 'Chart grid' : flexible ? 'Flexible Grid' : layout}</span>
          <ChevronDown size={13} />
        </>
      }
    >
      {(close) => (
        <>
          <span className="menu-label">Chart layout</span>
          {layouts.map((l, i) => {
            const Shape = icons[i]
            return (
              <Item
                key={l}
                current={!flexible && !wall && layout === l}
                onClick={() => {
                  onChange(l)
                  close()
                }}
              >
                <Shape size={15} />
                {l}
              </Item>
            )
          })}
          {onWall && (
            <Item
              current={wall}
              onClick={() => {
                close()
                onWall()
              }}
            >
              <Grid2x2 size={15} />
              Chart grid · up to 32
            </Item>
          )}
          {onFlexible && (
            <Item
              current={flexible}
              onClick={() => {
                close()
                onFlexible()
              }}
            >
              <Grid2x2 size={15} /> Flexible Grid
            </Item>
          )}
          {!flexible && !wall && (
            <Item
              onClick={() => {
                close()
                setup()
              }}
            >
              <SlidersHorizontal size={15} /> Chart setup…
            </Item>
          )}
          <hr />
          <Item
            onClick={() => {
              close()
              analyze('Product Depth')
            }}
          >
            <ChartSpline size={15} /> Product Depth
          </Item>
          <Item
            onClick={() => {
              close()
              analyze('thinkBack')
            }}
          >
            <History size={15} /> Option history · thinkBack
          </Item>
          {detach && (
            <>
              <hr />
              <Item
                onClick={() => {
                  close()
                  detach()
                }}
              >
                <ExternalLink size={15} /> Open linked chart
              </Item>
            </>
          )}
        </>
      )}
    </Menu>
  )
}
interface DeskProps extends PaperProps {
  w: Workspace
  patch: (change: Partial<Workspace>) => void
  openJournal: (type: 'alerts' | 'notes') => void
  width: number
  config: boolean
  dialog: (show: boolean) => void
}
export function ChartDesk(props: DeskProps) {
  const { w, patch, source, quotes, width } = props
  const [expanded, expand] = useState<number | null>(null)
  const [view, setView] = useState<'Overview' | 'Positions' | 'Orders'>('Overview')
  const count = chartCounts[w.layout]
  const [setup, save, failed] = useStored(
    'chart-setup.v1.' + source + '.' + layouts.indexOf(w.layout),
    (raw) => readPaneSetup(raw, count),
  )
  const { config, dialog } = props
  const [draft, preview] = useState<{ divider: Seam; value: number } | null>(null)
  const [bottom, resizeBottom] = useState<number | null>(null)
  const stack = useRef<HTMLDivElement>(null)
  const footer = useRef<HTMLDivElement>(null)
  const desk = useRef<HTMLDivElement>(null)
  const canvas = useBox(stack)
  const deskBox = useBox(desk)
  const footerBox = useBox(footer)
  const visible = expanded !== null && expanded < count ? expanded : null
  const sizes = { ...w.sizes }
  const activeSetup = { ...setup, bands: { ...setup.bands } }
  if (draft) {
    const { divider, value } = draft
    const band = divider.band
    if (band === 'x' || band === 'y') sizes[band] = value
    else activeSetup.bands[band] = resizeBand(divider, value)
  }
  const plan = planCharts(
    w.layout,
    activeSetup,
    sizes,
    { width: canvas.width || width, height: canvas.height },
    visible !== null,
  )
  const slim = canvas.width < 680
  const [destination, aim] = useState<number | null>(null)
  useLayoutEffect(() => {
    preview(null)
  }, [canvas.width, plan.shape])
  const remembered = useRef({ top: 0, left: 0 })
  const changedView = useRef(false)
  function focus(index: number | null) {
    const grid = stack.current
    if (index !== null && visible === null && grid)
      remembered.current = { top: grid.scrollTop, left: grid.scrollLeft }
    changedView.current = true
    expand(index)
  }
  useLayoutEffect(() => {
    const grid = stack.current
    if (!grid) return
    if (changedView.current) {
      changedView.current = false
      grid.scrollTo(visible === null ? remembered.current : { top: 0, left: 0 })
    }
    const measure = () => {
      if (
        visible !== null ||
        count < 2 ||
        (grid.scrollHeight <= grid.clientHeight + 3 && grid.scrollWidth <= grid.clientWidth + 3)
      ) {
        aim(null)
        return
      }
      const areas = Array.from(grid.querySelectorAll<HTMLElement>(':scope > .plot-slot'))
      const next = areas.findIndex(
        (a) =>
          (a.offsetLeft > grid.scrollLeft + 3 &&
            a.offsetLeft + a.offsetWidth > grid.scrollLeft + grid.clientWidth + 3) ||
          (a.offsetTop > grid.scrollTop + 3 &&
            a.offsetTop + a.offsetHeight > grid.scrollTop + grid.clientHeight + 3),
      )
      aim(next < 0 ? 0 : next)
    }
    measure()
    grid.addEventListener('scroll', measure, { passive: true })
    return () => grid.removeEventListener('scroll', measure)
  }, [visible, count, canvas.width, canvas.height, plan.shape, setup, w.sizes])
  function change(i: number, data: Partial<Pane>) {
    patch({ panes: w.panes.map((p, k) => (k === i ? { ...p, ...data } : p)) })
  }
  function commit(divider: Seam, value: number) {
    const band = divider.band
    if (band === 'x' || band === 'y') patch({ sizes: { ...w.sizes, [band]: value } })
    else save((old) => ({ ...old, bands: { ...old.bands, [band]: resizeBand(divider, value) } }))
  }
  const summarySpan = deskBox.height
  const minSummary = Math.max(12, Math.min(50, Math.ceil((104 / Math.max(1, summarySpan)) * 100)))
  const maxSummary = Math.max(
    minSummary,
    Math.min(62, Math.floor(((summarySpan - 164) / Math.max(1, summarySpan)) * 100)),
  )
  const percentage = bottom ?? setup.summary
  const panelStyle =
    w.bottom && percentage !== undefined
      ? {
          height: Math.max(
            104,
            (summarySpan * Math.max(minSummary, Math.min(maxSummary, percentage))) / 100,
          ),
        }
      : undefined
  return (
    <div ref={desk} className="chart-desk cs-desk">
      {w.panes
        .slice(0, count)
        .every((p, i) => (visible !== null && visible !== i) || p.pinned || p.group !== w.group) && (
        <div className="pin-warning">
          No visible chart follows group {w.group + 1}.
          <button
            className="text-action"
            onClick={() => change(visible ?? 0, { pinned: null, group: w.group })}
          >
            <PinOff size={13} /> Link chart to {w.symbol}
          </button>
        </div>
      )}
      <div
        ref={stack}
        className="plot-grid cs-grid"
        data-arrangement={plan.shape}
        onKeyDown={(e) => {
          if (
            e.key === 'Escape' &&
            visible !== null &&
            !document.querySelector('.ct-chart-pop,.flyout')
          ) {
            e.stopPropagation()
            focus(null)
          }
        }}
      >
        {w.panes.slice(0, count).map((p, i) =>
          visible !== null && visible !== i ? null : (
            <div
              className="plot-slot"
              key={i}
              style={plan.panes[visible === null ? i : 0]}
              data-pane={i + 1}
            >
              <OneChart
                pane={p}
                classic={w.classic}
                symbol={panelSymbol(w, p)}
                linkControl={
                  <GroupPicker
                    w={w}
                    chart={i}
                    onChange={(group) => change(i, { group, pinned: null })}
                  />
                }
                quotes={quotes}
                index={i}
                source={source}
                compact={(count > 1 && visible === null) || slim}
                toggleExpand={count > 1 ? () => focus(visible === i ? null : i) : undefined}
                expanded={visible === i}
                change={(data) => change(i, data)}
              />
            </div>
          ),
        )}
        {plan.dividers.map((seam) => (
          <Grip
            key={seam.band + ':' + seam.index}
            axis={seam.axis}
            label={seam.label}
            value={seam.value}
            min={seam.min}
            max={seam.max}
            range={seam.range}
            style={{
              position: 'absolute',
              left: seam.left,
              top: seam.top,
              width: seam.width,
              height: seam.height,
            }}
            preview={(v) => preview(v === null ? null : { divider: seam, value: v })}
            commit={(v) => commit(seam, v)}
          />
        ))}
      </div>
      <div ref={footer} style={panelStyle} className={'lower-panel ' + (w.bottom ? 'show' : '')}>
        {w.bottom && summarySpan > 290 && footerBox.height > 80 && (
          <Grip
            label="Summary height"
            axis="y"
            className="cs-summary"
            reverse
            value={Math.max(
              minSummary,
              Math.min(maxSummary, percentage ?? (footerBox.height * 100) / summarySpan),
            )}
            min={minSummary}
            max={maxSummary}
            range={summarySpan}
            reset={20}
            preview={resizeBottom}
            commit={(v) => save((old) => ({ ...old, summary: v }))}
          />
        )}
        <div className="ledger-tabs">
          {(['Overview', 'Positions', 'Orders'] as const).map((k) => (
            <button
              key={k}
              aria-pressed={w.bottom && view === k}
              onClick={() => {
                patch({ bottom: !w.bottom || k !== view })
                setView(k)
              }}
            >
              {k}
              {k !== 'Overview' && (
                <span>
                  {k === 'Orders'
                    ? props.controls.book.orders.length
                    : props.controls.book.positions.filter((p) => p.quantity).length}
                </span>
              )}
            </button>
          ))}
          <div className="flex-space" />
          {destination !== null && (
            <button
              type="button"
              className="ws-next-chart"
              aria-label={'Scroll to chart ' + (destination + 1) + ' of ' + count}
              onClick={() => {
                const el = stack.current
                const next = el?.querySelectorAll<HTMLElement>(':scope > .plot-slot')[destination]
                if (el && next)
                  el.scrollTo({
                    top: next.offsetTop,
                    left: next.offsetLeft,
                    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
                      ? 'instant'
                      : 'smooth',
                  })
              }}
            >
              {destination === 0 ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {destination + 1}
              /{count}
            </button>
          )}
          <IconButton className="cs-setup" label="Chart setup" onClick={() => dialog(true)}>
            <SlidersHorizontal size={15} />
            <span>Chart setup</span>
          </IconButton>
          <IconButton label="Price alerts" onClick={() => props.openJournal('alerts')}>
            <BellPlus size={15} />
          </IconButton>
          <IconButton label="Symbol notes" onClick={() => props.openJournal('notes')}>
            <NotepadText size={15} />
          </IconButton>
          <IconButton
            label={w.bottom ? 'Collapse summary' : 'Show summary'}
            onClick={() => patch({ bottom: !w.bottom })}
          >
            {w.bottom ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </IconButton>
        </div>
        {w.bottom &&
          (view === 'Overview' ? (
            <Overview symbol={w.symbol} source={source} q={quotes.get(w.symbol)} />
          ) : (
            <PaperTable section={view} {...props} />
          ))}
      </div>
      {failed && (
        <div className="cs-store-error" role="status">
          Chart setup could not be saved.
        </div>
      )}
      {config && (
        <Panel name="Chart setup" close={() => dialog(false)}>
          <ChartSetup
            w={w}
            expanded={visible}
            choice={setup.orientation}
            close={() => dialog(false)}
            apply={(panes, orientation, reset, index) => {
              dialog(false)
              save((old) => (reset ? { orientation, bands: {} } : { ...old, orientation }))
              patch(reset ? { panes, sizes: { x: 50, y: 50 } } : { panes })
              focus(index)
            }}
          />
        </Panel>
      )}
    </div>
  )
}
export function OneChart({
  owner = document,
  enabled = true,
  snapshot,
  pane,
  classic,
  linkControl,
  symbol,
  quotes,
  index,
  source,
  change,
  compact,
  toggleExpand,
  expanded,
}: {
  owner?: Document
  enabled?: boolean
  snapshot?: { bars: Bar[]; at?: number; error?: string; loading?: boolean }
  pane: Pane
  classic: boolean
  linkControl: React.ReactNode
  symbol: string
  quotes: Map<string, Quote>
  index: number | 'sidebar'
  source: Source
  change: (p: Partial<Pane>) => void
  compact: boolean
  toggleExpand?: () => void
  expanded: boolean
}) {
  const { data, isLoading, isFetching, error, refetch } = useBars(
    source,
    symbol,
    pane.interval,
    pane.session,
    enabled && !snapshot,
  )
  const bars = snapshot?.bars ?? data?.data ?? empty
  const alert = useContext(ChartAlert)
  return (
    <ChartPane
      owner={owner}
      onDrawingAlert={alert ? (seed) => alert(seed, owner) : undefined}
      source={source}
      paneId={source + '-' + index}
      symbol={symbol}
      linkControl={linkControl}
      classic={classic}
      snapshot={!!snapshot}
      bars={error && !snapshot ? empty : bars}
      barsAsOf={snapshot ? snapshot.at : data?.at}
      quote={quotes.get(symbol) ?? null}
      interval={pane.interval}
      session={pane.session}
      onIntervalChange={(interval) => change({ interval })}
      onSessionChange={(session) => change({ session })}
      compact={compact}
      loading={snapshot ? !!snapshot.loading : isLoading || (!enabled && !data)}
      onRetry={enabled && !snapshot && error ? () => void refetch({ cancelRefetch: false }) : undefined}
      retrying={isFetching}
      error={
        snapshot
          ? snapshot.error
          : (error?.message ??
            (enabled && !isLoading && !bars.length ? 'No chart data for ' + symbol : null))
      }
      syncGroup={pane.pinned ? undefined : source + '-' + pane.group}
      pinned={!!pane.pinned}
      onTogglePin={() => change({ pinned: pane.pinned ? null : symbol })}
      onToggleExpand={toggleExpand}
      expanded={expanded}
    />
  )
}
function Overview({ symbol, source, q }: { symbol: string; source: Source; q: Quote | undefined }) {
  const daily = useBars(source, symbol, '1d', 'regular')
  const bars = daily.error ? [] : (daily.data?.data ?? empty)
  const recent = bars.at(-1)
  const high = bars.length ? Math.max(...bars.map((b) => b.high)) : null
  const low = bars.length ? Math.min(...bars.map((b) => b.low)) : null
  const metric = (title: string, value: string) => (
    <div className="metric">
      <span>{title}</span>
      <b>{value}</b>
    </div>
  )
  const position =
    valid(high) && valid(low) && valid(q?.last) && high !== low
      ? Math.max(0, Math.min(100, (100 * (q.last - low)) / (high - low)))
      : null
  return (
    <div className="summary-cells">
      <div className="summary-metrics">
        {metric('Open', unitPrice(recent?.open))}
        {metric('Prev close', unitPrice(q?.previousClose))}
        {metric('Volume', compact(q?.volume))}
        {metric('Day low', unitPrice(recent?.low))}
        {metric('Day high', unitPrice(recent?.high))}
        {q?.closeDate
          ? metric('Day range', recent ? unitPrice(recent.high - recent.low) : '—')
          : metric(
              'Spread',
              q && valid(q.ask) && valid(q.bid) && q.bid > 0 && q.ask >= q.bid
                ? unitPrice(q.ask - q.bid)
                : '—',
            )}
      </div>
      <div className="ranges">
        <div className="metric">
          <span>
            {symbol} · {daily.error ? 'No daily bars' : barDay(recent?.time)}
          </span>
          <b className={tone(percent(q))}>{signed(percent(q), '%')}</b>
        </div>
        <div className="range-track">{position !== null && <i style={{ left: position + '%' }} />}</div>
        <div className="metric range-pair">
          <b>{unitPrice(low)}</b>
          <span>1Y range</span>
          <b>{unitPrice(high)}</b>
        </div>
      </div>
    </div>
  )
}
export const OptionDesk = loadPanel(
  'options',
  async () => (await import('../options/OptionsWorkspace.tsx')).OptionDesk,
)

export function Benchmark({
  mode,
  edit,
  drag,
  drop,
  symbol,
  source,
  quote,
  select,
  delay,
  visible,
}: {
  mode: HeaderConfig['change']
  edit: () => void
  drag: (symbol: string) => void
  drop: (symbol: string) => void
  visible: boolean
  symbol: string
  source: Source
  quote?: Quote
  select: () => void
  delay: number
}) {
  const [show, set] = useState(source === 'demo')
  useEffect(() => {
    const timer = setTimeout(() => set(true), delay)
    return () => clearTimeout(timer)
  }, [delay])
  const bars = useBars(source, symbol, '5m', 'regular', show && visible, 60000)
  const data = useMemo(() => lastSession(bars.data?.data), [bars.data])
  const pct = percent(quote)
  return (
    <button
      className="benchmark"
      draggable
      onDragStart={(e) => {
        drag(symbol)
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', symbol)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        e.dataTransfer.dropEffect = 'move'
      }}
      onDragEnd={() => drag('')}
      onDrop={(e) => {
        e.preventDefault()
        drop(symbol)
      }}
      onContextMenu={(e) => {
        e.preventDefault()
        edit()
      }}
      onClick={select}
      title={[
        symbol,
        unitPrice(quote?.last),
        signed(change(quote)),
        signed(pct, '%'),
        visible && !bars.error && data.length ? '5 min · ' + dataDay(data) : null,
        'Right-click to edit',
      ]
        .filter(Boolean)
        .join(' · ')}
    >
      <strong>{symbol}</strong>
      <b>{unitPrice(quote?.last)}</b>
      {mode !== 'percent' && (
        <span className={tone(change(quote)) + (mode === 'both' ? ' net-dual' : '')}>
          {signed(change(quote))}
        </span>
      )}
      {mode !== 'net' && <span className={tone(pct)}>{signed(pct, '%')}</span>}
      {visible && (
        <Sparkline bars={bars.error ? empty : data} width={65} height={20} positive={(pct ?? 0) >= 0} />
      )}
    </button>
  )
}
