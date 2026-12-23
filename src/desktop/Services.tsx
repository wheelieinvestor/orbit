import { lazy } from 'react'
import type { DiscoveryProps } from '../discovery/market.ts'
import type { PaperBook } from '../broker/index.ts'
import '../tools/tools.css'
const ReplayDesk = lazy(async () => ({ default: (await import('../tools/ReplayDesk.tsx')).ReplayDesk }))
const StrategyLab = lazy(async () => ({
  default: (await import('../strategy/StrategyLab.tsx')).StrategyLab,
}))
const RiskDesk = lazy(async () => ({ default: (await import('../tools/RiskDesk.tsx')).RiskDesk }))
const DepthMap = lazy(async () => ({ default: (await import('./DepthMap.tsx')).DepthMap }))
const MarketCalendar = lazy(async () => ({
  default: (await import('../research/MarketCalendar.tsx')).MarketCalendar,
}))
export function Services({
  view,
  discovery,
  book,
  portfolio,
}: {
  view: string
  portfolio: boolean
  discovery: DiscoveryProps
  book: PaperBook
}) {
  const { source, selected, universe, lists, quotes, onSelect } = discovery
  return (
    <div className="tw">
      {view === 'Depth Map' && <DepthMap {...discovery} />}
      {view === 'Calendar' && <MarketCalendar {...discovery} book={book} />}
      {view === 'Portfolio Risk' && <RiskDesk {...discovery} portfolio={portfolio} book={book} />}
      {view === 'Study scan' && (
        <StrategyLab
          source={source}
          symbol={selected}
          startOnScan
          onSelect={onSelect}
          universe={universe}
          lists={lists}
        />
      )}
      {(view === 'Futures Trader' || view === 'Forex Trader') && (
        <ReplayDesk
          key={view + selected}
          symbol={selected}
          quote={quotes.get(selected)}
          source={source}
          initialMarket={view === 'Futures Trader' ? 1 : 2}
        />
      )}
    </div>
  )
}
