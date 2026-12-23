import { lazy, useLayoutEffect, useRef } from 'react'
import type { ToolView } from '../desktop/destinations.ts'
import { DepthMap } from '../desktop/DepthMap.tsx'
import {
  Activity,
  ChartCandlestick,
  ChartNoAxesCombined,
  Gauge,
  History,
  Newspaper,
  Files,
  PanelsTopLeft,
} from 'lucide-react'
import type { PaperBook } from '../broker/index.ts'
import type { Workspace } from '../lib/store.ts'
import type { DiscoveryProps } from '../discovery/market.ts'
import { StrategyLab } from '../strategy/StrategyLab.tsx'
import { ReplayDesk } from './ReplayDesk.tsx'
import { RiskDesk } from './RiskDesk.tsx'
import { ResearchDesk } from './ResearchDesk.tsx'
import './tools.css'

const MarketReplayDesk = lazy(async () => ({
  default: (await import('../replay/ReplayDesk.tsx')).ReplayDesk,
}))

const PrintDemo = lazy(async () => ({ default: (await import('../prints/PrintDemo.tsx')).PrintDemo }))
const SharedItems = lazy(() => import('../transfers/SharedItems.tsx'))

const tools = [
  ['Strategy Lab', ChartNoAxesCombined],
  ['Depth & Replay', PanelsTopLeft],
  ['Market replay', History],
  ['Print charts', ChartCandlestick],
  ['Depth Map', Activity],
  ['Portfolio Risk', Gauge],
  ['News & Calendar', Newspaper],
  ['Shared Items', Files],
] as const

export function ToolDesk(
  props: DiscoveryProps & {
    book: PaperBook
    portfolio: boolean
    view: ToolView
    choose: (v: ToolView) => void
    workspace: Workspace
    onImport: (p: Partial<Workspace>) => void
    onDisplay: () => void
  },
) {
  const { view, choose } = props
  const bar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const row = bar.current
    if (!row) return
    const current = row.querySelector<HTMLElement>('[aria-pressed="true"]')
    const reveal = () => {
      if (!current || row.scrollWidth <= row.clientWidth) return
      const bounds = row.getBoundingClientRect(),
        cell = current.getBoundingClientRect()
      if (cell.left < bounds.left) row.scrollLeft += cell.left - bounds.left
      else if (cell.right > bounds.right) row.scrollLeft += cell.right - bounds.right
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(row)
    return () => observer.disconnect()
  }, [view, props.source])
  const { selected, source, onSelect, quotes } = props
  const choices = tools
  return (
    <section className="tw" aria-label="Trading tools">
      <div role="group" ref={bar} className="tw-nav" aria-label="Choose tool">
        {choices.map(([name, Icon]) => (
          <button key={name} aria-pressed={view === name} onClick={() => choose(name)}>
            <Icon size={14} />
            {name}
          </button>
        ))}
      </div>
      {source === 'public' &&
      [
        'Print charts',
        'Depth & Replay',
        'Depth Map',
        'News & Calendar',
        'Market Pulse',
        'Live Tape',
      ].includes(view) ? (
        <div className="public-missing">
          <strong>{view} needs a feed outside this Public connection.</strong>
          <p>Use your Public price history to review a session or test a strategy.</p>
          <div>
            <button className="action" onClick={() => choose('Market replay')}>
              Market replay
            </button>
            <button onClick={() => choose('Strategy Lab')}>Strategy Lab</button>
          </div>
        </div>
      ) : (
        <>
          {source === 'demo' && view === 'Print charts' && <PrintDemo {...props} />}
          {view === 'Strategy Lab' && (
            <StrategyLab
              source={source}
              symbol={selected}
              onSelect={onSelect}
              universe={props.universe}
              lists={props.lists}
            />
          )}
          {view === 'Depth & Replay' && (
            <ReplayDesk key={selected} symbol={selected} source={source} quote={quotes.get(selected)} />
          )}
          {view === 'Market replay' && (
            <MarketReplayDesk source={source} symbol={selected} lists={props.lists} />
          )}
          {view === 'Depth Map' && <DepthMap {...props} />}
          {view === 'Portfolio Risk' && <RiskDesk {...props} />}
          {view === 'News & Calendar' && <ResearchDesk {...props} />}
          {view === 'Shared Items' && <SharedItems key={source} {...props} />}
        </>
      )}
    </section>
  )
}
