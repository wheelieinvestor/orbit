import { createContext } from 'react'
import { Dialog } from '../components/Core.tsx'
import type { Destination } from './destinations.ts'
import { names } from '../../shared/symbols.ts'
import type { Quote } from '../../shared/model.ts'
import { unitPrice, signed, percent, tone, timestamp } from '../lib/format.ts'
export type AlertSeed = { symbol: string; price: number; direction: 'above' | 'below' }
export const ChartAlert = createContext<((input: AlertSeed, owner: Document) => void) | undefined>(
  undefined,
)
const actions: Destination[] = [
  { group: 'Go to', label: 'Charts' },
  { group: 'Go to', label: 'Options' },
  { group: 'Trade', label: 'Active Trader' },
  { group: 'Go to', label: 'Quick Trade' },
  { group: 'Analyze', label: 'Risk Profile' },
  { group: 'Analyze', label: 'IV & skew' },
  { group: 'Trade', label: 'All Products' },
  { group: 'Scan', label: 'Option Hacker' },
  { group: 'Analyze', label: 'Fundamentals' },
  { group: 'Analyze', label: 'Earnings' },
  { group: 'Tools', label: 'News & Calendar' },
  { group: 'Tools', label: 'Strategy Lab' },
]
export function SymbolActions({
  symbol,
  quote,
  close,
  pick,
  note,
}: {
  symbol: string
  quote?: Quote
  close: () => void
  pick: (d: Destination) => void
  note: (mode: 'alerts' | 'notes') => void
}) {
  const q = quote?.symbol === symbol ? quote : undefined
  const move = percent(q)
  return (
    <Dialog title={symbol + ' · Symbol actions'} close={close}>
      <div className="qa-symbol">
        <strong>{names[symbol] ?? symbol}</strong>
        <div>
          {unitPrice(q?.last)} <b className={tone(move)}>{signed(move, '%')}</b> ·{' '}
          {q?.closeDate ? 'Close ' + q.closeDate : timestamp(q?.lastTime)}
        </div>
        <div className="qa-symbol-menu">
          {actions.map((d) => (
            <button key={d.label} onClick={() => pick(d)}>
              <small>
                {['Quick Trade', 'Active Trader', 'All Products'].includes(d.label)
                  ? 'Paper trading'
                  : d.group}
              </small>
              {d.label}
            </button>
          ))}
          <button onClick={() => note('alerts')}>
            <small>MarketWatch</small>Price alert
          </button>
          <button onClick={() => note('notes')}>
            <small>Journal</small>Ticker notes
          </button>
        </div>
      </div>
    </Dialog>
  )
}
