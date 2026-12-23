import { siteName } from '../lib/edition.ts'
import { lazy, Suspense } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { marketName } from '../../shared/model.ts'
import { disconnect, localEnabled, type LocalSource } from '../lib/localMarkets.ts'
import type { Capabilities, Source } from '../../shared/model.ts'
import { type Link, type Workspace, groupSymbol, groups } from '../lib/store.ts'
import { Dialog } from './Core.tsx'
import { timestamp } from '../lib/format.ts'

const FileSettings = lazy(() => import('./FileSettings.tsx'))

export function Settings({
  onConnect,
  customize,
  quoteText,
  onQuoteText,
  close,
  caps,
  source,
  dense,
  onDense,
  classic,
  onClassic,
  w,
  onGroup,
  onImport,
  onDisplay,
}: {
  close: () => void
  onConnect: (source: LocalSource) => void
  customize: () => void
  quoteText: string
  onQuoteText: (size: 'small' | 'standard' | 'large') => void
  caps: Capabilities
  source: Source
  dense: boolean
  onDense: () => void
  classic: boolean
  onClassic: () => void
  w: Workspace
  onGroup: (group: Link) => void
  onImport: (patch: Partial<Workspace>) => void
  onDisplay: () => void
}) {
  return (
    <Dialog title="Workspace settings" close={close}>
      <div className="modal-body settings">
        <h3>Market data</h3>
        <button
          className="source-row"
          aria-pressed={true}
          onClick={() => {
            close()
          }}
        >
          <span>
            <b>{source === 'demo' ? 'Demo session' : marketName(source) + ' connected'}</b>
            <small>
              {source === 'demo'
                ? 'Simulated prices · ' + timestamp(caps.demoTime)
                : 'Market data · Paper orders only'}
            </small>
          </span>
          <Check size={17} />
        </button>
        {localEnabled &&
          (source === 'demo' ? (
            (['public', 'aries'] as const).map((feed) => (
              <button key={feed} className="source-row" onClick={() => onConnect(feed)}>
                <span>
                  <b>Connect {marketName(feed)}</b>
                  <small>
                    {feed === 'public' ? 'Personal API key' : 'Personal client ID and secret'}
                  </small>
                </span>
                <ChevronRight size={16} />
              </button>
            ))
          ) : (
            <button className="source-row" onClick={disconnect}>
              Disconnect {marketName(source)} and return to demo
            </button>
          ))}
        <p>
          All orders are simulated. Your layouts, notes and paper trading history can stay in this
          browser. Use a separate browser profile on a shared computer.
        </p>
        <h3>Appearance</h3>
        <label className="check-line">
          <input type="checkbox" checked={classic} onChange={onClassic} />
          Classic desktop colors
        </label>
        <label className="check-line">
          <input type="checkbox" checked={dense} onChange={onDense} />
          Compact watchlist rows
        </label>
        <label className="check-line">
          Quote and table text
          <select
            value={quoteText}
            onChange={(e) => onQuoteText(e.target.value as 'small' | 'standard' | 'large')}
          >
            <option value="small">Small</option>
            <option value="standard">Standard</option>
            <option value="large">Large</option>
          </select>
        </label>
        <Suspense fallback={<p role="status">Opening transfer options…</p>}>
          <FileSettings source={source} onDisplay={onDisplay} w={w} onImport={onImport} />
        </Suspense>
        <h3>Symbol links</h3>
        <p>Choose the active group. Watchlist and search selections change charts with its number.</p>
        <div className="link-settings" role="group" aria-label="Active symbol group">
          {groups.map((g) => (
            <button key={g} className="subtle" aria-pressed={w.group === g} onClick={() => onGroup(g)}>
              <span className={'group-link link-color-' + g}>{g + 1}</span>
              {groupSymbol(w, g)}
            </button>
          ))}
        </div>
        <h3>Default keyboard shortcuts</h3>
        <button className="subtle" onClick={customize}>
          Navigation &amp; hot keys
        </button>
        <div className="key-map">
          {[
            ['Find a symbol', '/'],
            ['Find a tool / Overview', 'Alt K / 0'],
            ['Move through watchlist', '↑ ↓'],
            ['Charts, Options, Scan, MarketWatch, Monitor, Tools', 'Alt 1–6'],
            ['Trade, Analyze', 'Alt 7–8'],
            ['Arrange panels', 'Alt Shift L'],
            ['Hide or restore side panels', 'Alt Shift F'],
            ['Stage buy / sell limit in visible paper ticket', 'Alt B / S'],
            ['Close a menu or dialog', 'Esc'],
          ].map(([l, k]) => (
            <div key={l}>
              {l}
              <kbd>{k}</kbd>
            </div>
          ))}
        </div>
        <p>
          <a href="https://github.com/wheelieinvestor/orbit" target="_blank" rel="noopener noreferrer">
            {siteName} by Wheelie Investor
          </a>{' '}
          ·{' '}
          <a href="/licenses/orbit-notice.txt" target="_blank" rel="noopener noreferrer">
            Project credits
          </a>{' '}
          ·{' '}
          <a href="/licenses/orbit-license.txt" target="_blank" rel="noopener noreferrer">
            Apache 2.0 license
          </a>
        </p>
        <p>
          Markets follow the scheduled{' '}
          <a href="https://www.nyse.com/markets/hours-calendars" target="_blank" rel="noreferrer">
            NYSE calendar
          </a>
          . Check instrument-specific hours and halts separately.
        </p>
        <p>
          <a href="/licenses/NOTICE.txt" target="_blank" rel="noreferrer">
            Chart credits
          </a>{' '}
          ·{' '}
          <a href="https://www.tradingview.com/" rel="noopener noreferrer" target="_blank">
            TradingView Lightweight Charts™
          </a>
        </p>
      </div>
    </Dialog>
  )
}
