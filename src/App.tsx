import { siteName } from './lib/edition.ts'
import { useDrawerFocus } from './desktop/useDrawerFocus.ts'
import { readHeader, reorderHeader } from './desktop/headerModel.ts'
import { InboxContext, useDeskInbox, type MessagePanel } from './messages/useDeskInbox.ts'
import { ChartTrading } from './broker/ChartTrading.tsx'
import { useStudyAlerts } from './strategy/useStudyAlerts.ts'
import { useChartWindows, WindowManager } from './components/ChartWindows.tsx'
import { viewEnded } from './components/detached.ts'
import {
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from 'react'
import {
  Wrench,
  ArrowLeftRight,
  ChartSpline,
  Search,
  Settings2,
  RefreshCw,
  Bell,
  Mail,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  List,
  PanelLeftOpen,
  PanelRightOpen,
  ChartCandlestick,
  ScanSearch,
  Layers,
  ChartNoAxesCombined,
  LayoutDashboard,
  Lock,
  Plug,
  Activity,
  Check,
  AlertCircle,
  NotebookPen,
} from 'lucide-react'
import type { Capabilities, Source } from '../shared/model.ts'
import { completedSession } from '../shared/sessions.ts'
import { names, isSymbol } from '../shared/symbols.ts'
import { useConfig, client, logo } from './lib/data.ts'
import { marketName } from '../shared/model.ts'
import { disconnect, lastSource, localEnabled, selected, subscribe } from './lib/localMarkets.ts'
import { MarketConnection } from './components/MarketConnection.tsx'
import {
  change,
  now,
  unitPrice,
  percent,
  signed,
  time,
  timestamp,
  tone,
  sessionLabel,
  valid,
} from './lib/format.ts'
import {
  parseWorkspace,
  panelSymbol,
  read,
  switchGroup,
  tabs,
  useStored,
  write,
  type Tab,
  type Pane,
  type Workspace,
} from './lib/store.ts'
import { nextSymbol, sortedSymbols, validateList } from './lib/watchlists.ts'
import { useUniverse } from './lib/useUniverse.ts'
import { usePaper } from './broker/index.ts'
import { createTicketDraft } from './broker/ticketDraft.ts'
import { useJournal } from './journal/useJournal.ts'
import { Panel } from './components/Panel.tsx'
import {
  Dialog,
  dialogButton,
  IconButton,
  Item,
  Menu,
  SymbolSearch,
  useViewport,
} from './components/Core.tsx'
import { Presets } from './components/WorkspaceMenu.tsx'
import { Benchmark, ChartDesk, LayoutMenu, OptionDesk } from './components/Desk.tsx'
import { Monitor, Ticket, type StageQuote } from './components/Paper.tsx'
import { loadPanel } from './components/loadPanel.tsx'
import { GroupPicker } from './components/GroupPicker.tsx'
import { Watchlist } from './components/Watchlist.tsx'
import { linked } from './lib/deviceStorage.ts'
import type { DiscoveryProps } from './discovery/market.ts'
import {
  Sections,
  Underlying,
  tradeViews,
  analyzeViews,
  scanViews,
  watchViews,
  type TradeView,
} from './desktop/Navigation.tsx'
import { DockButton, SideGrip } from './desktop/DockControls.tsx'
import {
  allowed,
  destinations,
  monitorViews,
  primaryTabs,
  toolViews,
  readNavigation,
  shortcutFor,
  type Destination,
  type Shortcut,
} from './desktop/destinations.ts'
import { optionKey, saveDraft } from './options/draft.ts'
import type { ScanTransfer } from './desktop/derivativeScan.ts'
import { ChartAlert, SymbolActions, type AlertSeed } from './desktop/SymbolActions.tsx'
import { Services } from './desktop/Services.tsx'
import { FxScope } from './fx/FxScope.tsx'
import { fitPanels } from './desktop/docks.ts'
const quickPanels = () => import('./desktop/QuickAccess.tsx')
const Finder = lazy(async () => ({ default: (await quickPanels()).Finder }))
const EditNavigation = lazy(async () => ({ default: (await quickPanels()).EditNavigation }))
const Overview = lazy(async () => ({ default: (await quickPanels()).Overview }))
const Arrange = lazy(async () => ({ default: (await import('./desktop/Arrange.tsx')).Arrange }))
const Settings = lazy(async () => ({ default: (await import('./components/Settings.tsx')).Settings }))
const Journal = lazy(async () => ({ default: (await import('./journal/Journal.tsx')).Journal }))
const TermLab = lazy(async () => ({ default: (await import('./options/TermLab.tsx')).TermLab }))
const ProductDepth = lazy(async () => ({
  default: (await import('./options/ProductDepth.tsx')).ProductDepth,
}))
const Scanner = loadPanel('Scan', async () => (await import('./discovery/Scanner.tsx')).Scanner)
const MarketWatch = loadPanel(
  'MarketWatch',
  async () => (await import('./discovery/MarketWatch.tsx')).MarketWatch,
)
const ChartWall = lazy(async () => ({ default: (await import('./desktop/ChartWall.tsx')).ChartWall }))
const PatternScanner = lazy(async () => ({
  default: (await import('./discovery/PatternScanner.tsx')).PatternScanner,
}))
const FlexibleGrid = lazy(async () => ({
  default: (await import('./desktop/FlexibleGrid.tsx')).FlexibleGrid,
}))
const DerivativeScanner = lazy(async () => ({
  default: (await import('./desktop/DerivativeScanner.tsx')).DerivativeScanner,
}))
const EconomicData = lazy(async () => ({
  default: (await import('./desktop/EconomicData.tsx')).EconomicData,
}))
const CompareDesk = lazy(async () => ({
  default: (await import('./compare/CompareDesk.tsx')).CompareDesk,
}))
const Company = lazy(async () => ({ default: (await import('./desktop/Company.tsx')).Company }))
const Statement = lazy(async () => ({ default: (await import('./desktop/Statement.tsx')).Statement }))
const OptionHistory = lazy(async () => ({
  default: (await import('./desktop/OptionHistory.tsx')).OptionHistory,
}))
const PairDesk = lazy(async () => ({ default: (await import('./desktop/PairDesk.tsx')).PairDesk }))
const MarketList = lazy(async () => ({
  default: (await import('./strategy/FormulaQuotes.tsx')).FormulaQuotes,
}))
const StudyAlerts = lazy(async () => ({
  default: (await import('./strategy/StudyAlerts.tsx')).StudyAlerts,
}))
const OptionsActivity = lazy(async () => ({
  default: (await import('./activity/OptionsActivity.tsx')).OptionsActivity,
}))
const ToolDesk = loadPanel('tools', async () => (await import('./tools/ToolDesk.tsx')).ToolDesk)
const OrderGadget = lazy(() => import('./components/OrderGadget.tsx'))
const FxDesk = lazy(() => import('./fx/FxDesk.tsx'))
const Guide = lazy(() => import('./guide/Guide.tsx'))
const HeaderEditor = lazy(() => import('./desktop/HeaderEditor.tsx'))
const StrategyRoller = lazy(() => import('./roller/StrategyRoller.tsx'))
const AdvancedOrders = lazy(() => import('./broker/sets/AdvancedOrders.tsx'))
const CompositeChart = lazy(() => import('./composite/CompositeChart.tsx'))
const MessageCenter = lazy(() => import('./messages/MessageCenter.tsx'))
const PortfolioDigest = lazy(async () => ({
  default: (await import('./research/PortfolioDigest.tsx')).PortfolioDigest,
}))
const tabIcons = [
  ChartCandlestick,
  Layers,
  ScanSearch,
  LayoutDashboard,
  ChartNoAxesCombined,
  Wrench,
  ArrowLeftRight,
  ChartSpline,
]
const readQuoteSize = (v: unknown): 'small' | 'standard' | 'large' =>
  v === 'small' || v === 'large' ? v : 'standard'
type Popup =
  | 'header'
  | 'messages'
  | 'windows'
  | 'overview'
  | 'finder'
  | 'guide'
  | 'navigation'
  | 'chart'
  | 'arrange'
  | 'search'
  | 'public'
  | 'aries'
  | 'settings'
  | 'alerts'
  | 'notes'
  | null
function onFeedChange(update: () => void) {
  return subscribe(() => {
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'status' })
    update()
  })
}
export function App() {
  const source = useSyncExternalStore(onFeedChange, selected)
  const status = useConfig()
  if (!status.data)
    return (
      <main className="fatal">
        <img src={logo} alt={siteName} />
        <h1>{status.error ? 'Market service unavailable' : 'Opening ' + siteName + '…'}</h1>
        {status.error && (
          <>
            <p>{status.error.message}</p>
            <button className="action" onClick={() => void status.refetch()}>
              Retry
            </button>
          </>
        )}
      </main>
    )
  if (source === 'ended')
    return <MarketConnection provider={lastSource()!} reconnect close={disconnect} />
  return (
    <FxScope key={source} demo={source === 'demo'}>
      <Workstation source={source} caps={status.data} />
    </FxScope>
  )
}
function Clock() {
  const [ts, update] = useState(now)
  useEffect(() => {
    const id = window.setInterval(() => update(now()), 1000)
    return () => clearInterval(id)
  }, [])
  return <time>{time(ts)} ET</time>
}
// Restore only a known demo destination name in the same browser tab.
// Private sessions and detailed ticket or review state stay out of storage.
function useSection<T extends string>(
  source: Source,
  group: Destination['group'],
  choices: readonly [T, ...T[]],
) {
  const remember = source === 'demo' && !linked
  const key = 'section.' + group
  const [value, setValue] = useState<T>(() => {
    if (!remember) return choices[0]
    return read(
      key,
      (raw) => {
        const selected = choices.find((item) => item === raw)
        const match = selected && destinations.find((d) => d.group === group && d.label === selected)
        return selected && match && allowed(match, false) ? selected : choices[0]
      },
      true,
    )
  })
  useEffect(() => {
    if (remember) write(key, value, true)
  }, [key, remember, value])
  return [value, setValue] as const
}
function Workstation({ caps, source }: { caps: Capabilities; source: Source }) {
  const [w, set, saveFailed] = useStored('desk', parseWorkspace)
  const [displayEpoch, redraw] = useState(0)
  const [quoteText, setQuoteText] = useStored('quote-text', readQuoteSize)
  const [popup, open] = useState<Popup>(null)
  const [guideSearch, setGuideSearch] = useState('')
  function guide(text = '') {
    setGuideSearch(text)
    open('guide')
  }
  const [header, setHeader, headerFailed] = useStored('header-quotes.v1.' + source, readHeader)
  const [headerEdit, editQuote] = useState<string>()
  const movingQuote = useRef('')
  function editHeader(symbol?: string) {
    editQuote(symbol)
    open('header')
  }
  function dropHeader(target: string) {
    const from = movingQuote.current
    movingQuote.current = ''
    if (!from || from === target) return
    setHeader((h) => ({ ...h, symbols: reorderHeader(h.symbols, from, target) }))
  }
  const [drawer, slide] = useState<'watch' | 'ticket' | null>(null)
  const [ordersVisible, setOrdersVisible] = useState(false)
  const [digestOpen, setDigestOpen] = useState(false)
  const [previewPane, previewFirst] = useState<{ original: Pane; symbol: string; pane: Pane } | null>(
    null,
  )
  const [monitor, setMonitor] = useSection<(typeof monitorViews)[number]>(
    source,
    'Monitor',
    monitorViews,
  )
  const [trade, setTrade] = useSection(source, 'Trade', tradeViews)
  const [analysis, setAnalysis] = useSection(source, 'Analyze', analyzeViews)
  const [scan, setScan] = useSection(source, 'Scan', scanViews)
  const [watch, setWatch] = useSection(source, 'MarketWatch', watchViews)
  const [flex, changeFlex] = useStored('flex-view', (v) => v === true)
  const [wall, showWall] = useStored('wall-view.' + source, (v) => v === true)
  function setFlex(value: boolean) {
    showWall(false)
    changeFlex(value)
  }
  function openWall() {
    changeFlex(false)
    showWall(true)
    slide(null)
  }
  const [specific, showSpecific] = useState<string>()
  const [alertDraft, draftAlert] = useState<{ seed: AlertSeed; owner: Document }>()
  const openChartAlert = useCallback((seed: AlertSeed, owner: Document) => {
    draftAlert({ seed, owner })
    open('alerts')
  }, [])
  useEffect(() => {
    const owner = alertDraft?.owner
    if (!owner || owner === document || popup !== 'alerts') return
    const view = owner.defaultView
    function close() {
      draftAlert(undefined)
      open((v) => (v === 'alerts' ? null : v))
    }
    view?.addEventListener('pagehide', close)
    owner.addEventListener('orbit:detached', close)
    function check() {
      if (owner && viewEnded(owner)) close()
    }
    window.addEventListener('focus', check)
    return () => {
      view?.removeEventListener('pagehide', close)
      owner.removeEventListener('orbit:detached', close)
      window.removeEventListener('focus', check)
    }
  }, [alertDraft, popup])
  const [menu, saveMenu, menuFailed] = useStored('navigation', readNavigation)
  const [tool, setTool] = useSection(source, 'Tools', toolViews)
  const [staged, stage] = useState<StageQuote>()
  const [tradeMode, configureTrade] = useState({ ticket: true, ladder: trade === 'Active Trader' })
  const [transfer, reviewContracts] = useState<ScanTransfer | null>(null)
  const [expiries, storeDates] = useState<Record<string, string>>({})
  const [message, notify] = useState('')
  const [clock, tick] = useState(now)
  const [manualRefresh, setRefresh] = useState(false)
  const [focus, toggleFocus] = useState(false)
  const { width, height, short } = useViewport()
  const phone = width < 680 || short
  const bottomTabs = phone && (!short || width < 510)
  const patch = (p: Partial<Workspace>) => set((old) => ({ ...old, ...p }))
  const { tab, symbol } = w
  const showDigest = tab === 'Monitor' && monitor === 'Portfolio Digest'
  const missingFeed =
    source !== 'demo' &&
    (showDigest ||
      (tab === 'Trade' && trade === 'Depth Map') ||
      (tab === 'Analyze' &&
        ['Fundamentals', 'Earnings', 'Compare companies', 'Economic Data', 'thinkBack'].includes(
          analysis,
        )) ||
      (tab === 'MarketWatch' && ['Calendar', 'Options activity'].includes(watch)))
  useLayoutEffect(() => {
    document.documentElement.dataset.skin = w.classic ? 'classic' : 'current'
    return () => {
      delete document.documentElement.dataset.skin
    }
  }, [w.classic])
  const state = source === 'demo' ? 'Offline · Simulated session' : sessionLabel(clock)
  const [preferLast, selectLast] = useState(true)
  const closed = state === 'Market closed' && !preferLast
  const windows = useChartWindows(w, source, notify)
  const { list, main, other, quotes, universe, active, loading } = useUniverse(
    w,
    source,
    closed,
    clock,
    header.symbols,
    windows.symbols,
  )
  const rows = useMemo(() => sortedSymbols(list.symbols, w.sort, quotes), [list.symbols, w.sort, quotes])
  const asOf = source === 'demo' ? caps.demoTime : now()
  const available = !!main.data && !main.error
  const ticketDraft = useMemo(() => createTicketDraft(source, symbol), [source, symbol])
  const account = usePaper(source, quotes, asOf, available)
  const paper = {
    ...account,
    reset: () => {
      const changed = account.reset()
      if (changed) ticketDraft.clear()
      return changed
    },
  }
  const studyAlerts = useStudyAlerts(source, notify)
  const journal = useJournal(source, quotes, asOf, available && !closed, notify)
  const quote = quotes.get(symbol)
  const pct = percent(quote)
  const stale = source !== 'demo' && !closed && (!quote?.lastTime || clock - quote.lastTime > 90)
  const showSummary = tab === 'Charts' || tab === 'Options' || tab === 'Analyze' || tab === 'Trade'
  const grid = tab === 'Charts' && wall
  const flexible = tab === 'Charts' && flex && !grid
  const activeTrader = tab === 'Trade' && trade === 'Active Trader'
  const canTicket = tab === 'Charts' || (tab === 'Trade' && (activeTrader || trade === 'All Products'))
  const {
    railOverlay,
    railWidth,
    railMax,
    ticketMax,
    ticketWidth,
    overlayTicket: needsDrawer,
    ribbon,
    density,
  } = fitPanels({
    width,
    height,
    watchWidth: w.sideWidth,
    showWatch: w.sidebar,
    wideContent:
      tab === 'Options' ||
      tab === 'Scan' ||
      tab === 'MarketWatch' ||
      tab === 'Analyze' ||
      tab === 'Trade' ||
      flexible ||
      grid,
    flex: flexible || grid,
    focus,
    docks: w.docks,
  })
  const sideVisible = railOverlay ? drawer === 'watch' : w.sidebar
  const dockRequested = tab === 'Trade' ? tradeMode.ticket : w.ticket
  // A temporary drawer may outlive a resize. Keep its draft visible without
  // overriding a hidden desktop ticket or changing the saved layout.
  const overlayTicket = needsDrawer || (drawer === 'ticket' && !dockRequested)
  const ticketVisible = canTicket && (overlayTicket ? drawer === 'ticket' : dockRequested)
  const plotWidth =
    width -
    (sideVisible && !railOverlay ? railWidth : 0) -
    (ticketVisible && !overlayTicket ? ticketWidth : 0)
  const ready = active.data && !active.error && valid(quote?.last)
  const instructions =
    siteName +
    ' · ' +
    symbol +
    ' · ' +
    tab +
    (source !== 'demo' ? ' · ' + marketName(source) + ' · Paper only' : ' · Simulation')
  useEffect(() => {
    document.title = instructions
  }, [instructions])
  useEffect(() => {
    if (source === 'demo') return
    const id = setInterval(() => tick(now()), 3000)
    return () => clearInterval(id)
  }, [source])
  useEffect(() => {
    if (message) {
      const h = setTimeout(() => notify(''), 3600)
      return () => clearTimeout(h)
    }
  }, [message])
  useEffect(() => {
    // Keep an open ticket and its draft through a phone rotation.
    if ((drawer === 'watch' && !railOverlay) || (drawer === 'ticket' && !overlayTicket)) slide(null)
  }, [drawer, railOverlay, overlayTicket])
  function select(s: string, next?: Tab) {
    if (!isSymbol(s)) return
    previewFirst(null)
    patch({ symbol: s, ...(next ? { tab: next } : {}) })
    slide(null)
  }
  const temporary =
    tab === 'Charts' && previewPane?.symbol === symbol && previewPane.original === w.panes[0]
      ? previewPane
      : null
  const deskWorkspace = temporary ? { ...w, panes: [temporary.pane, ...w.panes.slice(1)] } : w
  function patchChart(change: Partial<Workspace>) {
    if (!temporary || !change.panes) return patch(change)
    const pane = change.panes[0]
    if (pane.pinned || pane.group !== w.group) {
      previewFirst(null)
      return patch(change)
    }
    previewFirst({ ...temporary, pane })
    patch({ ...change, panes: [temporary.original, ...change.panes.slice(1)] })
  }
  function inspectChart(s: string, settings?: Pick<Pane, 'interval' | 'session'>) {
    if (!isSymbol(s)) return
    setFlex(false)
    const first = w.panes[0]
    const pane = { ...first, ...settings, group: w.group, pinned: null }
    // An explicit symbol link should never land behind unrelated pinned charts.
    // Preview over a pin without changing the user's saved layout.
    if (first.pinned || first.group !== w.group) {
      previewFirst({ original: first, symbol: s, pane })
      patch({ symbol: s, tab: 'Charts' })
    } else {
      previewFirst(null)
      patch({ symbol: s, tab: 'Charts', panes: [pane, ...w.panes.slice(1)] })
    }
    slide(null)
  }
  function openChain(s: string, date: string) {
    if (!isSymbol(s)) return
    storeDates((old) => ({ ...old, [s]: date }))
    select(s, 'Options')
  }
  function openTicker(s: string, next?: Tab) {
    if (next === 'Charts') inspectChart(s)
    else select(s, next)
  }
  function closeJournal() {
    open(null)
    draftAlert(undefined)
  }
  function go(t: Tab, orders = false) {
    setOrdersVisible(orders)
    previewFirst(null)
    if (orders) setMonitor('Activity and Positions')
    if (t === 'Charts' && tab === 'Charts') setFlex(false)
    patch({ tab: t })
    slide(null)
  }
  function orderEntry(intent?: StageQuote) {
    if (intent) stage(intent)
    if (tab === 'Trade')
      configureTrade((old) => ({
        ticket: overlayTicket ? old.ticket : true,
        ladder: intent ? false : old.ladder,
      }))
    else if (!overlayTicket) patch({ ticket: true })
    if (overlayTicket) slide('ticket')
  }
  function stageChartIntent(intent: StageQuote) {
    if (!isSymbol(intent.symbol)) return
    select(intent.symbol, activeTrader ? 'Trade' : 'Charts')
    if (activeTrader) configureTrade({ ticket: true, ladder: false })
    else patch({ ticket: true, ladder: false })
    stage(intent)
    slide('ticket')
  }
  function revealTicket() {
    setFlex(false)
    patch({ tab: 'Charts', ...(overlayTicket ? {} : { ticket: true }) })
    slide('ticket')
  }
  function showJournal(type: 'alerts' | 'notes') {
    draftAlert(undefined)
    if (type === 'alerts') journal.markRead()
    open(type)
  }
  function changeTrade(v: TradeView) {
    setTrade(v)
    configureTrade({ ticket: true, ladder: v === 'Active Trader' })
    slide(v === 'Active Trader' ? 'ticket' : null)
  }
  function jump(d: Destination, ticker?: string) {
    if (!allowed(d, linked)) return
    open(null)
    if (d.group === 'Workspace') {
      switch (d.label) {
        case 'Window manager':
          slide(null)
          open('windows')
          return
        case 'Message Center':
          open('messages')
          return
        case 'Header quotes':
          editHeader()
          return
        case 'Order gadget':
          windows.order()
          return
        case 'Chart grid':
          go('Charts')
          openWall()
          return
        case 'Flexible Grid':
          go('Charts')
          setFlex(true)
          return
        case 'Chart setup':
          go('Charts')
          setFlex(false)
          open('chart')
          return
        case 'Arrange panels':
          slide(null)
          open('arrange')
          return
        case 'Toggle side panels':
          slide(null)
          toggleFocus((v) => !v)
          return
        case 'Find a symbol':
          open('search')
          return
        case 'Ticker notes':
          showJournal('notes')
          return
        case 'Workspace settings':
          open('settings')
          return
        case 'Navigation & hot keys':
          open('navigation')
          return
        case 'Find a tool':
          open('finder')
          return
        case 'Workstation guide':
          guide()
          return
      }
    }
    if (d.group === 'Go to') {
      switch (d.label) {
        case 'Overview':
          open('overview')
          return
        case 'Watchlist':
          if (railOverlay) slide('watch')
          else patch({ sidebar: true })
          return
        case 'Quick Trade':
          setFlex(false)
          patch({ tab: 'Charts', ladder: false, ...(overlayTicket ? {} : { ticket: true }) })
          slide('ticket')
          return
        case 'Paper orders':
          go('Monitor', true)
          return
        case 'Positions':
          go('Monitor')
          setMonitor('Activity and Positions')
          return
        default:
          if (ticker) openTicker(ticker, d.label)
          else go(d.label)
          return
      }
    }
    go(d.group)
    switch (d.group) {
      case 'Monitor':
        setMonitor(d.label)
        break
      case 'Trade':
        changeTrade(d.label)
        break
      case 'Scan':
        setScan(d.label)
        break
      case 'Analyze':
        setAnalysis(d.label)
        break
      case 'MarketWatch':
        if (d.label === 'Alerts') journal.markRead()
        setWatch(d.label)
        break
      case 'Tools':
        setTool(d.label)
        break
    }
  }
  const handleShortcut = useEffectEvent((e: KeyboardEvent) => {
    const d = shortcutFor(e, menu)
    if (!d || !allowed(d, linked)) return false
    e.preventDefault()
    jump(d)
    return true
  })
  async function refresh() {
    if (manualRefresh) return
    setRefresh(true)
    try {
      await client.invalidateQueries({ queryKey: ['market', source], refetchType: 'active' })
    } finally {
      setRefresh(false)
    }
  }
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      const orphan =
        popup === 'alerts' && alertDraft && alertDraft.owner !== document && viewEnded(alertDraft.owner)
      if (orphan) {
        draftAlert(undefined)
        open(null)
      }
      if (
        e.defaultPrevented ||
        (popup && !orphan) ||
        document.querySelector('dialog[open],.flyout,.ct-chart-pop') ||
        e.metaKey ||
        e.ctrlKey
      )
        return
      if (e.key === 'Escape') {
        if (!drawer) toggleFocus(false)
        slide(null)
        return
      }
      const target = e.target as HTMLElement
      if (target.closest('input,textarea,select,[contenteditable=true],[role=separator]')) return
      if (handleShortcut(e)) return
      if (e.key === '/' && !e.altKey) {
        e.preventDefault()
        open('search')
        return
      }
      if (
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        !e.altKey &&
        !e.shiftKey &&
        (target.closest('.watch-pane') || tab === 'Charts' || tab === 'Options') &&
        !target.closest('.ct-chart,.op-workspace,.ticket')
      ) {
        e.preventDefault()
        const step = e.key === 'ArrowDown' ? 1 : -1
        set((old) => ({ ...old, symbol: nextSymbol(old.symbol, rows, step) }))
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  }, [popup, alertDraft, rows, set, tab, drawer])
  function refreshDisplay() {
    set(read('desk', parseWorkspace))
    setQuoteText(read('quote-text', readQuoteSize))
    setFlex(read('flex-view', (v) => v === true))
    redraw((v) => v + 1)
    toggleFocus(false)
    slide(null)
    open(null)
    notify('Display settings applied.')
  }
  const discovery: DiscoveryProps = {
    phone,
    source,
    universe,
    quotes,
    selected: symbol,
    lists: w.watchlists,
    onSelect: select,
    onOpen: openTicker,
    asOf: main.data?.at ?? (source === 'demo' ? asOf : 0),
    closeDate: closed ? completedSession(clock) : undefined,
    error: main.error?.message ?? other.error?.message ?? null,
    loading,
    onSaveList: (name, symbols) => {
      if (validateList(name, w.watchlists, symbols)) return false
      patch({
        watchlists: [...w.watchlists, { name: name.trim(), symbols }],
        activeList: name.trim(),
        sort: { key: 'manual', direction: 1 },
      })
      notify('Saved ' + symbols.length + ' symbols to ' + name)
      return true
    },
  }
  const paperProps = { source, controls: paper, quotes, onSelect: (s: string) => inspectChart(s) }
  const fail =
    main.error?.message ??
    active.error?.message ??
    (showSummary && !active.isLoading && !ready
      ? 'Quote unavailable for ' + symbol + '. Try another symbol.'
      : null)
  const inbox: MessagePanel = {
    ...useDeskInbox(paper.book, journal.entries, studyAlerts.events, message, !!main.error),
    expand: () => open('messages'),
    inspect: (item) => {
      open(null)
      slide(null)
      if (!item.symbol) return
      if (item.category === 'Alerts' || item.category === 'Studies') {
        select(item.symbol, 'MarketWatch')
        if (item.category === 'Alerts') journal.markRead()
        setWatch(item.category === 'Alerts' ? 'Alerts' : 'Study alerts')
      } else {
        select(item.symbol)
        go('Monitor', item.category === 'Orders')
        setMonitor('Activity and Positions')
      }
    },
  }
  const floating =
    (drawer === 'watch' && railOverlay) || (drawer === 'ticket' && overlayTicket && canTicket)
  useDrawerFocus(floating ? drawer : null)
  const compactDock = bottomTabs && menu.compact
  const dock: readonly Shortcut[] = compactDock ? menu.dock : primaryTabs
  const editDock = bottomTabs ? () => open('navigation') : undefined
  const dockActive: Shortcut =
    compactDock && drawer === 'watch' && dock.includes('Watchlist')
      ? 'Watchlist'
      : compactDock && drawer === 'ticket' && dock.includes('Quick Trade')
        ? 'Quick Trade'
        : compactDock &&
            tab === 'Monitor' &&
            monitor === 'Activity and Positions' &&
            !ordersVisible &&
            dock.includes('Positions') &&
            !dock.includes(tab)
          ? 'Positions'
          : tab
  const navigation = (
    <nav
      aria-label="Workstation"
      className={bottomTabs ? 'phone-nav' : undefined}
      data-quick={compactDock || undefined}
    >
      {dock.map((t) => (
        <DockButton
          key={t}
          label={t}
          Icon={tabIcons[tabs.indexOf(t as Tab)]}
          current={t === dockActive}
          run={() => jump({ group: 'Go to', label: t })}
          edit={editDock}
          shortKey={menu.enabled ? menu.bindings['Go to/' + t] : undefined}
        />
      ))}
      {compactDock && (
        <DockButton
          label="More"
          current={!dock.includes(dockActive)}
          run={() => open('finder')}
          edit={editDock}
        />
      )}
    </nav>
  )
  const quick = { jump, settings: menu, close: () => open(null) }
  return (
    <ChartAlert.Provider value={openChartAlert}>
      <ChartTrading.Provider value={{ paper, alerts: journal.alerts, stage: stageChartIntent }}>
        <div
          className={'terminal' + (w.dense ? ' dense' : '')}
          data-source={source}
          data-text={quoteText}
          data-phone={phone || undefined}
          data-watch-side={w.docks.watchSide}
          data-density={density}
          style={{ '--rail': railWidth + 'px', '--ticket': ticketWidth + 'px' } as CSSProperties}
        >
          {windows.charts(quotes)}
          {windows.gadget && (
            <Suspense fallback={<span role="status">Opening order gadget…</span>}>
              <OrderGadget
                {...paperProps}
                item={windows.gadget}
                change={windows.change}
                w={w}
                available={available}
                asOf={asOf}
                onMonitor={() => go('Monitor', true)}
              />
            </Suspense>
          )}
          <header className="topbar">
            <button
              className="wordmark"
              type="button"
              aria-label="Open overview"
              title="Open overview"
              {...dialogButton(() => open('overview'))}
            >
              <img src={logo} alt="" />
              <span>Orbit</span>
            </button>
            {!bottomTabs && navigation}
            <div className="top-actions">
              <Presets
                editHeader={editHeader}
                showMessages={inbox.expand}
                manager={() => {
                  slide(null)
                  open('windows')
                }}
                orderGadget={windows.order}
                findTool={() => open('finder')}
                showGuide={() => guide()}
                overview={() => open('overview')}
                customize={() => open('navigation')}
                w={w}
                focus={focus}
                onFocus={() => {
                  slide(null)
                  toggleFocus((v) => !v)
                }}
                arrange={() => {
                  slide(null)
                  open('arrange')
                }}
                patch={(v, reveal) => {
                  if (v.layout) {
                    setFlex(false)
                    toggleFocus(false)
                    slide(reveal ?? null)
                  }
                  patch(v)
                }}
              />
              {localEnabled && source === 'demo' && width >= 1360 && (
                <button className="tool-chip local-connect" {...dialogButton(() => open('public'))}>
                  <Plug size={14} />
                  Connect data
                </button>
              )}
              <Menu
                className={'feed ' + source}
                label="Data source"
                width={220}
                button={
                  <>
                    <span className={'status-dot ' + (main.error ? 'broken' : '')} />
                    {marketName(source)}
                    <ChevronDown size={13} />
                  </>
                }
              >
                {(close) => (
                  <>
                    <span className="menu-label">
                      {source === 'demo' ? 'Simulated market data' : 'Market data · Paper only'}
                    </span>
                    <Item current onClick={close}>
                      <Activity size={14} />{' '}
                      {source === 'demo' ? 'Demo session' : marketName(source) + ' connected'}
                    </Item>
                    {localEnabled &&
                      (source === 'demo' ? (
                        <>
                          <hr />
                          <span className="menu-label">Connect market data</span>
                          {(['public', 'aries'] as const).map((feed) => (
                            <Item
                              key={feed}
                              onClick={() => {
                                close()
                                open(feed)
                              }}
                            >
                              {marketName(feed)}{' '}
                              <small>{feed === 'public' ? 'API key' : 'ID + secret'}</small>
                            </Item>
                          ))}
                        </>
                      ) : (
                        <Item
                          onClick={() => {
                            close()
                            disconnect()
                          }}
                        >
                          Disconnect {marketName(source)}
                        </Item>
                      ))}
                    {state === 'Market closed' && (
                      <>
                        <hr />
                        <span className="menu-label">Closed-market prices</span>
                        <Item
                          current={closed}
                          onClick={() => {
                            selectLast(false)
                            close()
                          }}
                        >
                          Regular session close
                        </Item>
                        <Item
                          current={!closed}
                          onClick={() => {
                            selectLast(true)
                            close()
                          }}
                        >
                          Last reported trade
                        </Item>
                      </>
                    )}
                    <hr />
                    <Item
                      onClick={() => {
                        close()
                        open('settings')
                      }}
                    >
                      <Settings2 size={14} />
                      Connection details
                    </Item>
                  </>
                )}
              </Menu>
              {width >= 1320 && (
                <IconButton
                  label="Open Message Center"
                  className="notifications"
                  {...dialogButton(inbox.expand)}
                >
                  <Mail size={16} />
                  {inbox.unread > 0 && <span>{inbox.unread > 99 ? '99+' : inbox.unread}</span>}
                </IconButton>
              )}
              <IconButton
                label="Alerts and notes"
                className="notifications"
                {...dialogButton(() => showJournal('alerts'))}
              >
                <Bell size={17} />
                {journal.unread > 0 && <span>{journal.unread}</span>}
              </IconButton>
              <IconButton label="Workspace settings" {...dialogButton(() => open('settings'))}>
                <Settings2 size={17} />
              </IconButton>
            </div>
          </header>
          {ribbon && (
            <div
              className="ribbon"
              data-force={w.docks.ribbon === 'on'}
              aria-label="Market benchmarks"
              role="group"
              style={{ '--quote-count': header.symbols.length } as CSSProperties}
            >
              {header.symbols.map((s, i) => (
                <Benchmark
                  key={s}
                  mode={header.change}
                  edit={() => editHeader(s)}
                  drag={(v) => {
                    movingQuote.current = v
                  }}
                  drop={dropHeader}
                  symbol={s}
                  source={source}
                  quote={quotes.get(s)}
                  select={() =>
                    select(s, showSummary || tab === 'Tools' || tab === 'MarketWatch' ? tab : 'Charts')
                  }
                  delay={1100 + i * 600}
                  visible={header.sparks && width > 1110 && i < 6}
                />
              ))}
              <IconButton
                label="Edit header quotes"
                className="header-quote-cog"
                onClick={() => editHeader()}
              >
                <Settings2 size={14} />
              </IconButton>
            </div>
          )}
          {(saveFailed || menuFailed || headerFailed) && (
            <div className="notice warn">
              Local storage unavailable. Your workspace changes may not persist.
            </div>
          )}
          {fail && (
            <div className="notice warn" role="status">
              <AlertCircle size={14} />
              {fail}
              <button onClick={refresh}>Retry</button>
              <button {...dialogButton(() => open('search'))}>Find symbol</button>
            </div>
          )}
          <div className="workarea">
            {floating && (
              <button
                className="scrim"
                tabIndex={-1}
                aria-label="Dismiss side panel"
                onClick={() => slide(null)}
              />
            )}
            {sideVisible && (
              <InboxContext.Provider value={inbox}>
                <Watchlist
                  desk={{
                    book: paper.book,
                    asOf,
                    available,
                    account: linked && caps.portfolio,
                    stage: stageChartIntent,
                    monitor: () => go('Monitor', true),
                    orderWindow: windows.order,
                    chart: inspectChart,
                    trade: (s) => {
                      select(s, 'Trade')
                      changeTrade('All Products')
                    },
                    actions: showSpecific,
                  }}
                  onInspect={(s) => inspectChart(s, { interval: '1d', session: 'regular' })}
                  actions={showSpecific}
                  w={w}
                  list={list}
                  rows={rows}
                  onPatch={patch}
                  source={source}
                  onSelect={(s) =>
                    select(s, showSummary || tab === 'Tools' || tab === 'MarketWatch' ? tab : 'Charts')
                  }
                  quotes={quotes}
                  mobile={railOverlay}
                  loading={loading}
                  onHide={() => (railOverlay ? slide(null) : patch({ sidebar: false }))}
                />
              </InboxContext.Provider>
            )}
            {sideVisible && !railOverlay && (
              <SideGrip
                name="Watchlist width"
                current={railWidth}
                min={228}
                max={railMax}
                side={w.docks.watchSide}
                style="rail"
                resize={(sideWidth) => patch({ sideWidth })}
                reset={() => patch({ sideWidth: 268 })}
              />
            )}
            <main className="main-view">
              <div className={'symbol-bar ' + (!showSummary ? 'compact-title' : '')}>
                {!sideVisible && (
                  <IconButton
                    label="Show watchlist"
                    onClick={() => (railOverlay ? slide('watch') : patch({ sidebar: true }))}
                  >
                    {phone ? <List size={19} /> : <PanelLeftOpen size={17} />}
                  </IconButton>
                )}
                <button
                  className="symbol-lookup"
                  aria-label="Find a symbol"
                  title="Find a symbol (/)"
                  {...dialogButton(() => open('search'))}
                >
                  <Search size={15} />
                  <strong>{symbol}</strong>
                  <ChevronDown size={13} />
                </button>
                <GroupPicker w={w} onChange={(g) => patch(switchGroup(w, g))} />
                <span className="company">{names[symbol] ?? 'US market'}</span>
                <div
                  className="headline"
                  title={
                    quote?.closeDate
                      ? 'Session close · ' + quote.closeDate
                      : 'Last trade · ' + timestamp(quote?.lastTime)
                  }
                >
                  <b>{unitPrice(quote?.last)}</b>
                  <span className={tone(pct)}>
                    <span className="abs-change">{signed(change(quote))} </span>
                    {signed(pct, '%')}
                  </span>
                </div>
                <div className="flex-space" />
                {phone && showSummary && (
                  <div className="symbol-step" role="group" aria-label={'Move through ' + list.name}>
                    {([-1, 1] as const).map((step) => {
                      const target = nextSymbol(symbol, rows, step)
                      const Arrow = step === 1 ? ChevronRight : ChevronLeft
                      return (
                        <IconButton
                          key={step}
                          label={(step === 1 ? 'Next' : 'Previous') + ' watchlist symbol'}
                          aria-description={target === symbol ? undefined : target}
                          disabled={target === symbol}
                          onClick={() => select(target)}
                        >
                          <Arrow size={18} />
                        </IconButton>
                      )
                    })}
                  </div>
                )}
                {closed && quote?.closeDate && (
                  <button
                    className="close-basis"
                    title="Displaying the completed regular session close. Click to inspect the last reported trade."
                    onClick={() => selectLast(true)}
                  >
                    Close · {quote.closeDate.slice(5).replace('-', '/')}
                  </button>
                )}
                {stale && ready && (
                  <small className="age-warning" title="Last trade is more than 90 seconds old">
                    Older trade
                  </small>
                )}
                <div className="symbol-tools">
                  <IconButton label="Open ticker notes" onClick={() => showJournal('notes')}>
                    <NotebookPen size={16} />
                  </IconButton>
                  {tab === 'Charts' ? (
                    <LayoutMenu
                      analyze={(label) => jump({ group: 'Analyze', label })}
                      detach={phone ? undefined : windows.open}
                      layout={w.layout}
                      setup={() => open('chart')}
                      onChange={(layout) => {
                        setFlex(false)
                        patch({ layout })
                      }}
                      wall={grid}
                      onWall={openWall}
                      flexible={flexible}
                      onFlexible={() => {
                        setFlex(true)
                        slide(null)
                      }}
                    />
                  ) : (
                    <button
                      className="tool-chip"
                      aria-label="Chart"
                      title={'View ' + symbol + ' chart'}
                      onClick={() => inspectChart(symbol)}
                    >
                      <ChartCandlestick size={15} />
                      <span>Chart</span>
                    </button>
                  )}
                  {canTicket && !ticketVisible && (
                    <button
                      className="tool-chip"
                      aria-label="Show order entry"
                      onClick={() => orderEntry()}
                    >
                      <PanelRightOpen size={15} />
                      <span>Order entry</span>
                    </button>
                  )}
                </div>
              </div>
              {temporary && !grid && !flexible && (
                <div className="qa-chart-preview">
                  <span>{symbol} in chart 1 · Your saved link is unchanged</span>
                  <button onClick={() => previewFirst(null)}>
                    Restore {panelSymbol(w, temporary.original)}
                  </button>
                </div>
              )}
              {tab === 'Monitor' && (
                <Sections items={monitorViews} name="Monitor" value={monitor} choose={setMonitor} />
              )}
              {tab === 'Trade' && (
                <Sections items={tradeViews} name="Trade" value={trade} choose={changeTrade} />
              )}
              {tab === 'Analyze' && (
                <Sections items={analyzeViews} name="Analyze" value={analysis} choose={setAnalysis} />
              )}
              {tab === 'Scan' && (
                <Sections items={scanViews} name="Scan" value={scan} choose={setScan} />
              )}
              {tab === 'MarketWatch' && (
                <Sections
                  items={watchViews}
                  name="MarketWatch"
                  value={watch}
                  choose={(v) => {
                    if (v === 'Alerts') journal.markRead()
                    setWatch(v)
                  }}
                />
              )}
              <div className="view-body">
                <Panel
                  name={tab}
                  scope={[source, tab, trade, analysis, scan, monitor, watch, tool, grid, flexible].join(
                    '/',
                  )}
                  loading={
                    <div className="ws-progress" role="status">
                      Opening {tab}…
                    </div>
                  }
                >
                  {missingFeed ? (
                    <section className="public-missing">
                      <strong>This view needs a separate data feed.</strong>
                      <p>
                        {marketName(source)} supplies quotes, price history and option chains here. You
                        can open this view with simulated data.
                      </p>
                      <div>
                        <button className="action" onClick={() => go('Charts')}>
                          Back to charts
                        </button>
                        <a href="/demo" target="_blank" rel="noopener noreferrer">
                          Open demo ↗
                        </a>
                      </div>
                    </section>
                  ) : (
                    <>
                      {grid && (
                        <ChartWall
                          source={source}
                          w={w}
                          quotes={quotes}
                          rows={rows}
                          inspect={inspectChart}
                          close={() => showWall(false)}
                        />
                      )}
                      {flexible && (
                        <FlexibleGrid
                          key={displayEpoch}
                          {...discovery}
                          w={w}
                          patch={patch}
                          controls={paper}
                        />
                      )}
                      {((tab === 'Charts' && !flexible && !grid) || activeTrader) && (
                        <ChartDesk
                          key={w.layout + ':' + displayEpoch}
                          config={popup === 'chart'}
                          dialog={(v) => open(v ? 'chart' : null)}
                          {...paperProps}
                          w={deskWorkspace}
                          patch={patchChart}
                          openJournal={showJournal}
                          width={plotWidth}
                        />
                      )}
                      {tab === 'Trade' && trade === 'All Products' && (
                        <Underlying
                          symbol={symbol}
                          q={quote}
                          source={source}
                          asOf={asOf}
                          stage={orderEntry}
                        />
                      )}
                      {(tab === 'Options' ||
                        (tab === 'Trade' && trade === 'All Products') ||
                        (tab === 'Analyze' &&
                          (analysis === 'Add Simulated Trades' ||
                            analysis === 'Risk Profile' ||
                            analysis === 'Probability Analysis' ||
                            analysis === 'IV & skew'))) && (
                        <OptionDesk
                          onOpenChain={openChain}
                          symbol={symbol}
                          source={source}
                          quote={quote ?? null}
                          asOf={asOf}
                          expiration={expiries[symbol]}
                          onExpiration={(d) => storeDates((old) => ({ ...old, [symbol]: d }))}
                          analysisView={
                            tab === 'Analyze' &&
                            (analysis === 'Risk Profile' ||
                              analysis === 'Probability Analysis' ||
                              analysis === 'IV & skew')
                              ? analysis
                              : undefined
                          }
                        />
                      )}
                      {tab === 'Trade' && trade === 'Pairs Trader' && (
                        <PairDesk {...discovery} clock={asOf} />
                      )}
                      {tab === 'Trade' && trade === 'Advanced Orders' && (
                        <AdvancedOrders
                          {...paperProps}
                          selected={symbol}
                          universe={universe}
                          openOrders={() => go('Monitor', true)}
                        />
                      )}
                      {tab === 'Analyze' && analysis === 'Economic Data' && (
                        <EconomicData source={source} />
                      )}
                      {tab === 'Analyze' && analysis === 'thinkBack' && <OptionHistory {...discovery} />}
                      {tab === 'Analyze' && analysis === 'Product Depth' && (
                        <ProductDepth
                          key={source + ':' + symbol}
                          source={source}
                          symbol={symbol}
                          quote={quote ?? null}
                          asOf={asOf}
                          onOpenChain={openChain}
                        />
                      )}
                      {tab === 'Analyze' && (analysis === 'Fundamentals' || analysis === 'Earnings') && (
                        <Company source={source} symbol={symbol} view={analysis} quote={quote} />
                      )}
                      {((tab === 'Trade' &&
                        (trade === 'Depth Map' ||
                          trade === 'Futures Trader' ||
                          trade === 'Forex Trader')) ||
                        (tab === 'Analyze' && analysis === 'Portfolio Risk') ||
                        (tab === 'Scan' && scan === 'Study scan') ||
                        (tab === 'MarketWatch' && watch === 'Calendar')) && (
                        <Services
                          portfolio={caps.portfolio}
                          view={
                            tab === 'Trade'
                              ? trade
                              : tab === 'Analyze'
                                ? analysis
                                : tab === 'Scan'
                                  ? scan
                                  : watch
                          }
                          discovery={discovery}
                          book={paper.book}
                        />
                      )}
                      {tab === 'Tools' && (
                        <Suspense fallback={<div role="status">Opening tools…</div>}>
                          <ToolDesk
                            view={tool}
                            choose={setTool}
                            workspace={w}
                            onImport={patch}
                            onDisplay={refreshDisplay}
                            {...discovery}
                            book={paper.book}
                            portfolio={caps.portfolio}
                          />
                        </Suspense>
                      )}
                      {tab === 'Analyze' && analysis === 'Compare companies' && (
                        <CompareDesk {...discovery} />
                      )}
                      {tab === 'Analyze' && analysis === 'Composite Symbols' && (
                        <CompositeChart
                          source={source}
                          symbol={symbol}
                          key={source}
                          classic={w.classic}
                        />
                      )}
                      {tab === 'Scan' && scan === 'Patterns' && (
                        <PatternScanner
                          {...discovery}
                          onInspect={(s, interval) => inspectChart(s, { interval, session: 'regular' })}
                        />
                      )}
                      {tab === 'Scan' && scan === 'Stock Hacker' && <Scanner {...discovery} />}
                      {tab === 'Scan' && (scan === 'Option Hacker' || scan === 'Spread Hacker') && (
                        <DerivativeScanner
                          key={scan}
                          {...discovery}
                          mode={scan}
                          onOpenChain={openChain}
                          onOpenContracts={reviewContracts}
                        />
                      )}
                      {tab === 'MarketWatch' && watch === 'Visualize' && <MarketWatch {...discovery} />}
                      {tab === 'MarketWatch' &&
                        (watch === 'FX Currency Map' || watch === 'Financing Rates') && (
                          <FxDesk key={watch} financing={watch === 'Financing Rates'} />
                        )}
                      {tab === 'MarketWatch' && (watch === 'Quotes' || watch === 'Index Watch') && (
                        <MarketList
                          key={source + watch}
                          {...discovery}
                          activeList={list.name}
                          view={watch}
                        />
                      )}
                      {tab === 'MarketWatch' && watch === 'Options activity' && (
                        <OptionsActivity
                          {...discovery}
                          onOpenContracts={reviewContracts}
                          onOpenChain={openChain}
                        />
                      )}
                      {tab === 'MarketWatch' && watch === 'Study alerts' && (
                        <StudyAlerts
                          controls={studyAlerts}
                          source={source}
                          symbol={symbol}
                          onChart={(s, interval) => inspectChart(s, { interval, session: 'regular' })}
                        />
                      )}
                      {tab === 'MarketWatch' && watch === 'Alerts' && (
                        <div className="ws-inline-alerts">
                          <Journal
                            controls={journal}
                            symbol={symbol}
                            quote={quote}
                            source={source}
                            initialView="alerts"
                            onOpen={(s) => inspectChart(s)}
                          />
                        </div>
                      )}
                      {(showDigest || digestOpen) && (
                        <PortfolioDigest
                          {...discovery}
                          book={paper.book}
                          clock={asOf}
                          shown={showDigest}
                          onDetached={setDigestOpen}
                        />
                      )}
                      {tab === 'Monitor' && monitor === 'Account Statement' && (
                        <Statement
                          book={paper.book}
                          quotes={quotes}
                          clock={asOf}
                          chart={(s) => inspectChart(s)}
                          chain={(s, d) => {
                            storeDates((old) => ({ ...old, [s]: d }))
                            select(s, 'Options')
                          }}
                        />
                      )}
                      {tab === 'Monitor' && monitor === 'Strategy Roller' && (
                        <StrategyRoller
                          {...paperProps}
                          onOpenChain={openChain}
                          onOptions={(s) => openTicker(s, 'Options')}
                          selected={symbol}
                        />
                      )}
                      {tab === 'Monitor' && monitor === 'Activity and Positions' && (
                        <Monitor
                          {...paperProps}
                          section={ordersVisible ? 'Orders' : 'Positions'}
                          onSection={(value) => setOrdersVisible(value === 'Orders')}
                          onTicket={revealTicket}
                        />
                      )}
                    </>
                  )}
                </Panel>
              </div>
            </main>
            {ticketVisible && !overlayTicket && (
              <SideGrip
                name="Order entry width"
                current={ticketWidth}
                min={252}
                max={ticketMax}
                side={w.docks.watchSide === 'left' ? 'right' : 'left'}
                style="ticket"
                resize={(value) => patch({ docks: { ...w.docks, ticketWidth: value } })}
                reset={() => patch({ docks: { ...w.docks, ticketWidth: 0 } })}
              />
            )}
            {ticketVisible && (
              <div className={'ticket-wrap' + (overlayTicket ? ' floating' : '')}>
                <Ticket
                  onAdvanced={() => {
                    go('Trade')
                    changeTrade('Advanced Orders')
                  }}
                  floating={overlayTicket}
                  memory={ticketDraft}
                  staged={staged}
                  onConsumed={() => stage(undefined)}
                  ladder={tab === 'Trade' ? tradeMode.ladder : w.ladder}
                  onMode={(ladder) =>
                    tab === 'Trade' ? configureTrade((old) => ({ ...old, ladder })) : patch({ ladder })
                  }
                  {...paperProps}
                  symbol={symbol}
                  asOf={asOf}
                  available={available && !!quote}
                  onHide={() =>
                    overlayTicket
                      ? slide(null)
                      : tab === 'Trade'
                        ? configureTrade((old) => ({ ...old, ticket: false }))
                        : patch({ ticket: false })
                  }
                  onMonitor={() => go('Monitor', true)}
                  notify={notify}
                />
              </div>
            )}
          </div>
          <footer className="statusbar">
            <span className={'session-label ' + source}>
              <span className={'status-dot ' + (main.error ? 'broken' : '')} />
              {state}
            </span>
            <span className="clock">
              {source === 'demo' ? width < 366 ? time(asOf) + ' ET' : timestamp(asOf) : <Clock />}
            </span>
            <span className="last-print">
              {closed
                ? symbol + ' close · ' + (quote?.closeDate ?? 'pending')
                : symbol + ' last · ' + timestamp(quote?.lastTime)}
            </span>
            <div className="flex-space" />
            <span
              className={'coverage' + (loading ? ' loading' : '')}
              title={'Quotes retrieved · ' + timestamp(main.data?.at)}
            >
              {loading && (
                <span className="coverage-progress" aria-hidden="true">
                  <i style={{ width: (100 * quotes.size) / universe.length + '%' }} />
                </span>
              )}
              {loading && 'Loading '}
              {quotes.size}/{universe.length} {closed ? 'closes' : 'quotes'}
            </span>
            {focus && (
              <button
                className="ws-link"
                onClick={() => {
                  slide(null)
                  toggleFocus(false)
                }}
              >
                Restore panels
              </button>
            )}
            <span className="lock-hint">
              <Lock size={12} /> Read-only
            </span>
            <IconButton label="Refresh market data" disabled={manualRefresh} onClick={refresh}>
              <RefreshCw size={13} className={manualRefresh ? 'spin' : ''} />
            </IconButton>
          </footer>
          {bottomTabs && navigation}
          {specific && (
            <SymbolActions
              symbol={specific}
              quote={quotes.get(specific)}
              close={() => showSpecific(undefined)}
              pick={(d) => {
                showSpecific(undefined)
                if (d.group === 'Go to' && d.label === 'Charts') inspectChart(specific)
                else {
                  select(specific)
                  jump(d)
                }
              }}
              note={(mode) => {
                showSpecific(undefined)
                select(specific)
                showJournal(mode)
              }}
            />
          )}
          {transfer && transfer.source === source && (
            <Suspense
              fallback={
                <div role="status" className="notice">
                  Loading spread analysis…
                </div>
              }
            >
              <TermLab
                source={source}
                symbol={transfer.symbol}
                spot={quotes.get(transfer.symbol)?.last ?? null}
                asOf={asOf}
                transfer={transfer}
                close={() => reviewContracts(null)}
                onApply={(date, next) => {
                  saveDraft(optionKey(source, transfer.symbol, date), next)
                  storeDates((old) => ({ ...old, [transfer.symbol]: date }))
                  setAnalysis('Risk Profile')
                  select(transfer.symbol, 'Analyze')
                  reviewContracts(null)
                }}
              />
            </Suspense>
          )}

          {popup === 'windows' && <WindowManager desk={windows} w={w} close={() => open(null)} />}
          {popup === 'messages' && (
            <InboxContext.Provider value={inbox}>
              <Suspense fallback={<span role="status">Opening messages…</span>}>
                <MessageCenter close={() => open(null)} />
              </Suspense>
            </InboxContext.Provider>
          )}
          {popup === 'finder' && (
            <Panel name="Find a tool" close={() => open(null)}>
              <Finder {...quick} aries={linked} mobile={bottomTabs} guide={guide} />
            </Panel>
          )}
          {popup === 'guide' && (
            <Panel name="Workstation guide" close={() => open(null)}>
              <Guide
                source={source}
                initial={guideSearch}
                jump={(destination) =>
                  destination.group === 'Go to' && destination.label === 'Positions'
                    ? jump({ group: 'Monitor', label: 'Activity and Positions' })
                    : jump(destination)
                }
                connected={linked}
                portfolio={caps.portfolio}
                close={() => open(null)}
              />
            </Panel>
          )}
          {popup === 'navigation' && (
            <Panel name="Navigation and hot keys" close={() => open(null)}>
              <EditNavigation
                {...quick}
                aries={linked}
                save={(v) => {
                  saveMenu(v)
                  open(null)
                }}
              />
            </Panel>
          )}
          {popup === 'overview' && (
            <Panel name="Overview" close={() => open(null)}>
              <Overview
                {...quick}
                benchmarks={header.symbols}
                session={state + (closed ? ' · Session close' : '')}
                quotes={quotes}
                rows={rows}
                listName={list.name}
                book={paper.book}
                unread={journal.unread}
                alertCount={journal.alerts.filter((a) => a.enabled).length}
              />
            </Panel>
          )}
          {popup === 'arrange' && (
            <Panel name="Arrange panels" close={() => open(null)}>
              <Arrange
                width={width}
                height={height}
                w={w}
                close={() => open(null)}
                apply={(v) => {
                  toggleFocus(false)
                  slide(null)
                  patch(v)
                }}
              />
            </Panel>
          )}
          {popup === 'header' && (
            <Suspense fallback={<div role="status">Opening header quotes…</div>}>
              <HeaderEditor
                current={header}
                initial={headerEdit}
                choices={list.symbols}
                quotes={quotes}
                close={() => open(null)}
                apply={(next) => {
                  setHeader(next)
                  open(null)
                }}
              />
            </Suspense>
          )}
          {localEnabled && source === 'demo' && (popup === 'public' || popup === 'aries') && (
            <MarketConnection key={popup} provider={popup} choose={open} close={() => open(null)} />
          )}
          {popup === 'settings' && (
            <Panel name="Workspace settings" close={() => open(null)}>
              <Settings
                onConnect={open}
                customize={() => open('navigation')}
                quoteText={quoteText}
                onQuoteText={setQuoteText}
                onImport={patch}
                onDisplay={refreshDisplay}
                close={() => open(null)}
                caps={caps}
                source={source}
                dense={w.dense}
                w={w}
                onGroup={(g) => patch(switchGroup(w, g))}
                classic={w.classic}
                onClassic={() => patch({ classic: !w.classic })}
                onDense={() => patch({ dense: !w.dense })}
              />
            </Panel>
          )}
          {popup === 'search' && (
            <SymbolSearch
              close={() => open(null)}
              quotes={quotes}
              choices={list.symbols}
              onSelect={(s) =>
                select(s, showSummary || tab === 'Tools' || tab === 'MarketWatch' ? tab : 'Charts')
              }
            />
          )}
          {(popup === 'alerts' || popup === 'notes') && (
            <Panel name="Alerts & notes" owner={alertDraft?.owner} close={closeJournal}>
              <Dialog title="Alerts & notes" owner={alertDraft?.owner} close={closeJournal} wide>
                <Journal
                  controls={journal}
                  symbol={alertDraft?.seed.symbol ?? symbol}
                  quote={alertDraft ? quotes.get(alertDraft.seed.symbol) : quote}
                  initialPrice={alertDraft?.seed}
                  source={source}
                  initialView={popup}
                  onOpen={(s) => {
                    open(null)
                    draftAlert(undefined)
                    inspectChart(s)
                  }}
                />
              </Dialog>
            </Panel>
          )}
          {message && (
            <div className="toast" role="status">
              <Check size={15} />
              {message}
            </div>
          )}
        </div>
      </ChartTrading.Provider>
    </ChartAlert.Provider>
  )
}
