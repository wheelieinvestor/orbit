import { useEffect, useRef, useState } from 'react'
import type { Quote } from '../../shared/model.ts'
import { IconButton } from '../components/Core.tsx'
import { OneChart } from '../components/Desk.tsx'
import { ExternalLink } from 'lucide-react'
import { useStored, type Workspace } from '../lib/store.ts'
import { money, percent, signed, tone, unitPrice } from '../lib/format.ts'
import { dashboardOrder, quickPane, type SidebarDesk } from './sidebarDesk.ts'
import { AccountInfo } from './AccountInfo.tsx'
import './tradingGadget.css'

interface Props {
  desk: SidebarDesk
  w: Workspace
  quotes: Map<string, Quote>
}

function QuickChart({ desk, w, quotes }: Props) {
  const { source } = desk.book
  const [settings, save, failed] = useStored('quick-chart.' + source, (input) =>
    quickPane(input, w.group),
  )
  const pane = { ...settings, group: w.group }
  const symbol = pane.pinned ?? w.symbol
  const ref = useRef<HTMLDivElement>(null)
  const [viewing, visible] = useState(source === 'demo')
  const [ready, activate] = useState('')
  useEffect(() => {
    if (!ref.current || source === 'demo') return
    if (typeof IntersectionObserver === 'undefined') {
      visible(true)
      return
    }
    const observer = new IntersectionObserver((entries) =>
      visible(entries.some((entry) => entry.isIntersecting)),
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [source])
  const request = [symbol, pane.interval, pane.session].join('/')
  useEffect(() => {
    if (!viewing || source === 'demo') return
    const timer = setTimeout(() => activate(request), 550)
    return () => clearTimeout(timer)
  }, [viewing, request, source])
  return (
    <div ref={ref}>
      <div className="sg-mini-tools">
        <strong>{symbol}</strong>
        <span>{pane.pinned ? 'Pinned' : 'Group ' + (pane.group + 1)}</span>
        <button
          type="button"
          onClick={() => desk.chart(symbol, { interval: pane.interval, session: pane.session })}
        >
          Open Charts
        </button>
      </div>
      <div className="sg-mini-chart">
        <OneChart
          enabled={source === 'demo' || (viewing && ready === request)}
          symbol={symbol}
          pane={pane}
          source={source}
          quotes={quotes}
          index="sidebar"
          linkControl={null}
          classic={w.classic}
          compact
          expanded={false}
          change={(delta) => save((old) => ({ ...old, ...delta }))}
        />
      </div>
      {failed && <span className="sg-error">Quick chart preferences could not be saved.</span>}
    </div>
  )
}

function Dashboard({ desk, w, quotes }: Props) {
  const { book, asOf, available } = desk
  const [size, resize] = useState('1')
  const symbol = w.symbol
  const q = quotes.get(symbol)
  const move = percent(q)
  const stock = book.positions.find((p) => p.symbol === symbol)
  const working = book.orders.filter(
    (o) => o.symbol === symbol && (o.status === 'working' || o.status === 'queued'),
  )
  const buy = dashboardOrder(book, q, symbol, 'buy', size, asOf, available)
  const sell = dashboardOrder(book, q, symbol, 'sell', size, asOf, available)
  const error = buy.error && sell.error ? buy.error : null
  return (
    <div className="sg-dashboard">
      <div className="sg-mini-tools">
        <strong>{symbol}</strong>
        <b>{unitPrice(q?.last)}</b>
        <span className={tone(move)}>{signed(move, '%')}</span>
        <IconButton label="Open paper order gadget" onClick={desk.orderWindow}>
          <ExternalLink size={14} />
        </IconButton>
      </div>
      <label>
        Paper shares
        <input
          autoComplete="off"
          aria-label="Dashboard quantity"
          inputMode="numeric"
          maxLength={8}
          value={size}
          onChange={(e) => resize(e.target.value)}
        />
      </label>
      <div className="sg-sides">
        {(['sell', 'buy'] as const).map((side) => {
          const result = side === 'sell' ? sell : buy
          const key = side === 'sell' ? 'bid' : 'ask'
          return (
            <button
              key={side}
              type="button"
              disabled={!result.intent}
              title={result.error ?? 'Stage a paper limit in the ticket'}
              aria-label={'Stage Dashboard ' + side + ' at ' + key}
              onClick={() => {
                if (result.intent) desk.stage(result.intent)
              }}
            >
              {side === 'sell' ? 'Sell · Bid' : 'Buy · Ask'}
              <b>{unitPrice(q?.[key])}</b>
            </button>
          )
        })}
      </div>
      <div className="sg-pair">
        <span>
          Held {stock?.quantity ?? 0} · Free {(stock?.quantity ?? 0) - (stock?.reserved ?? 0)}
        </span>
        <span>Avg {money(stock?.averageCost)}</span>
      </div>
      <button type="button" onClick={desk.monitor}>
        Review orders · {working.length} pending
      </button>
      <div className="sg-meta">{error ?? 'Stages a paper limit for review.'}</div>
    </div>
  )
}

export default function TradingGadget({
  kind,
  ...props
}: Props & { kind: 'account' | 'chart' | 'dashboard' }) {
  if (kind === 'account') return <AccountInfo desk={props.desk} quotes={props.quotes} />
  if (kind === 'chart') return <QuickChart {...props} />
  return <Dashboard key={props.w.symbol} {...props} />
}
